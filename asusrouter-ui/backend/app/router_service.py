from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import ipaddress
import logging
import re
import socket
from typing import Any, Optional

import aiohttp
import httpx

from .adguard_service import AdGuardService
from .config import AppConfig
from .demo_data import DemoRouterSimulator
from .firmware_service import FirmwareService
from .history_service import HistoryService
from .models import (
    ActionResponse,
    AddonsUsbInfo,
    AdGuardSummary,
    AiProtectionInfo,
    ChannelUsageBucket,
    ClientConnectionEntry,
    ClientDestinationHistory,
    ClientDevice,
    ClientEventEntry,
    ClientLiveDetail,
    ClientSamplePoint,
    ConnectionInfo,
    DhcpDnsUpdateRequest,
    DhcpStaticLease,
    FirmwareStatus,
    HistoryOverviewResponse,
    KernelStats,
    MeshNode,
    PortForwardAddRequest,
    PortForwardEditRequest,
    PortForwardRule,
    RadioStatus,
    RouterSettingsBundle,
    RouterSnapshot,
    SecurityOverview,
    SecurityUpdateRequest,
    SpeedTestResult,
    SshStatus,
    SwitchPortInfo,
    SystemConfigUpdateRequest,
    SystemMetrics,
    TelemetryPoint,
    TrafficOverview,
    VlanIptvUpdateRequest,
    VpnConfigUpsertRequest,
    VpnExportResponse,
    VpnItem,
    WanInfo,
    WifiNeighborNetwork,
    WifiScanResponse,
    WifiTechBucket,
    WlanEditRequest,
    WlanNetwork,
)
from .ssh_service import MAC_REGEX, SshService


logger = logging.getLogger(__name__)
MAC_LIKE_RE = re.compile(r"^([0-9A-Fa-f]{2}[:\-]){5}[0-9A-Fa-f]{2}$")


def _to_float(value: Any, default: float | None = 0.0) -> float | None:
    if value is None:
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _to_int(value: Any, default: int | None = None) -> int | None:
    if value is None:
        return default
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def _get(obj: Any, *keys: str, default: Any = None) -> Any:
    if obj is None:
        return default
    for key in keys:
        if isinstance(obj, dict) and key in obj and obj[key] is not None:
            return obj[key]
        if hasattr(obj, key):
            val = getattr(obj, key)
            if val is not None:
                return val
    return default


def _unwrap_first(data: Any, *preferred_keys: Any) -> Any:
    """Unwrap nested dicts such as {0: {...}} or {'main': {...}} or {Enum.MAIN: {...}}."""
    if not isinstance(data, dict) or not data:
        return data
    for k in preferred_keys:
        if k in data:
            return data[k]
    for k, v in data.items():
        k_str = str(k).lower()
        if any(str(pk).lower() in k_str for pk in preferred_keys):
            return v
    # If dict holds sub-dicts/objects keyed by unit/id, return first value
    first_val = next(iter(data.values()))
    if isinstance(first_val, dict) or hasattr(first_val, "__dict__"):
        return first_val
    return data


def _is_valid_ipv4(text: str) -> bool:
    try:
        ip = ipaddress.IPv4Address(text.strip())
        return not ip.is_unspecified
    except Exception:
        return False


def _send_wol_udp(mac: str) -> None:
    if not MAC_REGEX.match(mac):
        raise ValueError(f"Invalid MAC address: {mac}")
    raw_mac = bytes.fromhex(mac.replace(":", ""))
    packet = b"\xff" * 6 + raw_mac * 16
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.sendto(packet, ("255.255.255.255", 9))


class RouterService:
    """Manages connection, polling, actions, and telemetry history for ASUSWRT/Merlin."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self.demo = DemoRouterSimulator()
        self.ssh = SshService(config)
        self.firmware = FirmwareService()
        self.history = HistoryService()
        self.adguard = AdGuardService(config)
        self.force_demo_override: Optional[bool] = None

        self._session: Optional[aiohttp.ClientSession] = None
        self._router: Any = None
        self._identity: Any = None
        self._poll_task: Optional[asyncio.Task] = None
        self._lock = asyncio.Lock()
        self._fetch_sem = asyncio.Semaphore(3)

        self._history: list[TelemetryPoint] = self.history.get_recent_wan_history(180)
        self._latency_samples: list[bool] = []
        self._latest_snapshot: Optional[RouterSnapshot] = None
        self._last_error: Optional[str] = None
        self._subscribers: set[asyncio.Queue[RouterSnapshot]] = set()
        self._client_memory: dict[str, dict[str, Any]] = {}
        self._last_heavy_fetch: float = 0.0
        self._last_conntrack_sample: float = 0.0
        self._last_conntrack_dt: float = 30.0
        self._heavy_cache: dict[str, Any] = {}
        self._last_wifi_scan: Optional[WifiScanResponse] = None

    @property
    def is_demo_mode(self) -> bool:
        if self.force_demo_override is not None:
            return self.force_demo_override
        return self.config.effective_demo_mode

    def _demo_reason(self) -> str:
        if self.force_demo_override is True:
            return "Handmatig overgeschakeld naar Demo-modus"
        if self.config.demo_mode:
            return "Demo-modus ingeschakeld in App-configuratie"
        return "Vul je router-wachtwoord in bij App-configuratie voor live ASUS Merlin data"

    async def start(self) -> None:
        await self.refresh_once()
        self._poll_task = asyncio.create_task(self._poll_loop())

    async def stop(self) -> None:
        if self._poll_task:
            self._poll_task.cancel()
            try:
                await self._poll_task
            except asyncio.CancelledError:
                pass
        await self._disconnect_router()

    def subscribe(self) -> asyncio.Queue[RouterSnapshot]:
        q: asyncio.Queue[RouterSnapshot] = asyncio.Queue(maxsize=4)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[RouterSnapshot]) -> None:
        self._subscribers.discard(q)

    def _broadcast(self, snap: RouterSnapshot) -> None:
        for q in list(self._subscribers):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(snap)
            except asyncio.QueueFull:
                pass

    async def _poll_loop(self) -> None:
        while True:
            interval = (
                min(self.config.poll_interval_seconds, 2)
                if self._subscribers
                else max(self.config.poll_interval_seconds, 5)
            )
            await asyncio.sleep(interval)
            try:
                await self.refresh_once()
            except Exception as exc:
                logger.warning("Poll error: %s", exc)

    async def _ensure_connected(self) -> Any:
        from asusrouter import AsusRouter

        if self._router is not None:
            return self._router

        if self._session is None or self._session.closed:
            connector = aiohttp.TCPConnector(ssl=False)
            self._session = aiohttp.ClientSession(connector=connector)

        self._router = AsusRouter(
            hostname=self.config.router_host,
            username=self.config.router_username,
            password=self.config.router_password,
            port=self.config.effective_port,
            use_ssl=self.config.use_ssl,
            session=self._session,
        )
        connected = await self._router.async_connect()
        if connected is False:
            await self._disconnect_router()
            raise RuntimeError(
                f"Inloggen op {self.config.router_host}:{self.config.effective_port} mislukt. Controleer IP, poort, SSL en wachtwoord."
            )
        try:
            self._identity = await self._router.async_get_identity()
        except Exception:
            self._identity = None
        return self._router

    async def _disconnect_router(self) -> None:
        if self._router is not None:
            try:
                await self._router.async_disconnect()
            except Exception:
                pass
            self._router = None
            self._identity = None
        if self._session is not None and not self._session.closed:
            await self._session.close()
            self._session = None

    async def _fetch_domain(self, router: Any, *domain_names: str) -> Any:
        from asusrouter import AsusData

        for name in domain_names:
            enum_member = getattr(AsusData, name, None)
            if enum_member is None:
                continue
            async with self._fetch_sem:
                try:
                    return await router.async_get_data(enum_member)
                except Exception as exc:
                    logger.debug("Domain %s fetch failed: %s", name, exc)
                    continue
        return None

    async def refresh_once(self, force_heavy: bool = False) -> RouterSnapshot:
        async with self._lock:
            if self.is_demo_mode:
                snap = self.demo.build_snapshot(
                    router_host=self.config.router_host,
                    web_ui_url=self.config.web_ui_url,
                    poll_interval=self.config.poll_interval_seconds,
                    reason=self._demo_reason(),
                    ssh_enabled=self.config.ssh_enabled,
                )
                self._latest_snapshot = snap
                self._broadcast(snap)
                return snap

            try:
                router = await self._ensure_connected()
                snap = await self._collect_live_snapshot(router, force_heavy=force_heavy)
                self._last_error = None
                self._latest_snapshot = snap
                self._broadcast(snap)
                return snap
            except Exception as exc:
                self._last_error = str(exc)
                logger.warning("Failed to connect/poll ASUS router: %s", exc)
                await self._disconnect_router()
                err_snap = self._build_error_snapshot(str(exc))
                self._broadcast(err_snap)
                return err_snap

    async def _probe_tcp_ms(self, host: str, port: int, timeout: float = 1.2) -> float | None:
        loop = asyncio.get_running_loop()
        t0 = loop.time()
        try:
            _, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=timeout)
            elapsed = (loop.time() - t0) * 1000.0
            writer.close()
            try:
                await writer.wait_closed()
            except Exception:
                pass
            return round(elapsed, 1)
        except Exception:
            return None

    async def _collect_live_snapshot(self, router: Any, force_heavy: bool = False) -> RouterSnapshot:
        now = datetime.now(timezone.utc)
        mono_now = asyncio.get_running_loop().time()

        # Fast live telemetry + multi-provider latency probe on every tick
        cpu_data, ram_data, temp_data, net_data, wan_data, wan_ms, google_ms, ms_ms, gw_ms = await asyncio.gather(
            self._fetch_domain(router, "CPU"),
            self._fetch_domain(router, "RAM"),
            self._fetch_domain(router, "TEMPERATURE"),
            self._fetch_domain(router, "NETWORK", "TRAFFIC"),
            self._fetch_domain(router, "WAN"),
            self._probe_tcp_ms("1.1.1.1", 443),
            self._probe_tcp_ms("8.8.8.8", 443),
            self._probe_tcp_ms("13.107.42.14", 443),
            self._probe_tcp_ms(self.config.router_host, self.config.effective_port or 8443),
        )
        self._latency_samples.append(wan_ms is not None)
        if len(self._latency_samples) > 20:
            self._latency_samples = self._latency_samples[-20:]
        loss_pct = round(
            (sum(1 for ok in self._latency_samples if not ok) / len(self._latency_samples)) * 100.0, 1
        )

        # Heavy metadata (clients, WLAN, VPN, Mesh, Ports, SSH) every 12s or when forced
        if force_heavy or not self._heavy_cache or (mono_now - self._last_heavy_fetch) >= 12.0:
            (
                clients_data,
                wlan_data,
                gwlan_data,
                mesh_data,
                ovpn_c_data,
                ovpn_s_data,
                wg_c_data,
                wg_s_data,
                led_data,
                pf_data,
                ports_data,
                boottime_data,
                fw_data,
                sysinfo_data,
                ssh_result,
                adguard_summary,
            ) = await asyncio.gather(
                self._fetch_domain(router, "CLIENTS"),
                self._fetch_domain(router, "WLAN"),
                self._fetch_domain(router, "GWLAN"),
                self._fetch_domain(router, "AIMESH"),
                self._fetch_domain(router, "OPENVPN_CLIENT", "OPENVPN"),
                self._fetch_domain(router, "OPENVPN_SERVER"),
                self._fetch_domain(router, "WIREGUARD_CLIENT", "WIREGUARD"),
                self._fetch_domain(router, "WIREGUARD_SERVER"),
                self._fetch_domain(router, "LED"),
                self._fetch_domain(router, "PORT_FORWARDING"),
                self._fetch_domain(router, "PORTS"),
                self._fetch_domain(router, "BOOTTIME"),
                self._fetch_domain(router, "FIRMWARE"),
                self._fetch_domain(router, "SYSINFO", "DEVICEMAP"),
                self.ssh.get_extras(),
                self.adguard.get_summary(),
            )
            self._heavy_cache = {
                "clients_data": clients_data if clients_data else self._heavy_cache.get("clients_data"),
                "wlan_data": wlan_data if wlan_data is not None else self._heavy_cache.get("wlan_data"),
                "gwlan_data": gwlan_data if gwlan_data is not None else self._heavy_cache.get("gwlan_data"),
                "mesh_data": mesh_data if mesh_data is not None else self._heavy_cache.get("mesh_data"),
                "ovpn_c_data": ovpn_c_data if ovpn_c_data is not None else self._heavy_cache.get("ovpn_c_data"),
                "ovpn_s_data": ovpn_s_data if ovpn_s_data is not None else self._heavy_cache.get("ovpn_s_data"),
                "wg_c_data": wg_c_data if wg_c_data is not None else self._heavy_cache.get("wg_c_data"),
                "wg_s_data": wg_s_data if wg_s_data is not None else self._heavy_cache.get("wg_s_data"),
                "led_data": led_data if led_data is not None else self._heavy_cache.get("led_data"),
                "pf_data": pf_data if pf_data is not None else self._heavy_cache.get("pf_data"),
                "ports_data": ports_data if ports_data is not None else self._heavy_cache.get("ports_data"),
                "boottime_data": boottime_data if boottime_data is not None else self._heavy_cache.get("boottime_data"),
                "fw_data": fw_data if fw_data is not None else self._heavy_cache.get("fw_data"),
                "sysinfo_data": sysinfo_data if sysinfo_data is not None else self._heavy_cache.get("sysinfo_data"),
                "adguard_summary": adguard_summary,
                "ssh_result": ssh_result,
            }
            self._last_heavy_fetch = mono_now
        else:
            clients_data = self._heavy_cache.get("clients_data")
            wlan_data = self._heavy_cache.get("wlan_data")
            gwlan_data = self._heavy_cache.get("gwlan_data")
            mesh_data = self._heavy_cache.get("mesh_data")
            ovpn_c_data = self._heavy_cache.get("ovpn_c_data")
            ovpn_s_data = self._heavy_cache.get("ovpn_s_data")
            wg_c_data = self._heavy_cache.get("wg_c_data")
            wg_s_data = self._heavy_cache.get("wg_s_data")
            led_data = self._heavy_cache.get("led_data")
            pf_data = self._heavy_cache.get("pf_data")
            ports_data = self._heavy_cache.get("ports_data")
            boottime_data = self._heavy_cache.get("boottime_data")
            fw_data = self._heavy_cache.get("fw_data")
            sysinfo_data = self._heavy_cache.get("sysinfo_data")
            ssh_result = self._heavy_cache.get("ssh_result", (SshStatus(enabled=self.config.ssh_enabled), {}))

        ssh_status, ssh_extras = ssh_result

        # CPU & RAM
        cpu_total = _to_float(_get(cpu_data, "total", "usage", "cpu_total")) or 0.0
        if isinstance(cpu_data, dict) and "total" in cpu_data and isinstance(cpu_data["total"], dict):
            cpu_total = _to_float(_get(cpu_data["total"], "usage", "total")) or 0.0
        cpu_cores: list[float] = []
        if isinstance(cpu_data, dict):
            for key, val in cpu_data.items():
                if str(key).lower().startswith("core") or str(key).isdigit():
                    usage = _get(val, "usage", default=val)
                    cpu_cores.append(round(_to_float(usage) or 0.0, 1))

        ram_percent = _to_float(_get(ram_data, "usage", "percent")) or 0.0
        ram_used = _to_float(_get(ram_data, "used")) or 0.0
        ram_total = _to_float(_get(ram_data, "total"), 1024.0) or 1024.0
        if ram_total > 10_000_000:  # bytes -> MB
            ram_total = round(ram_total / (1024.0 * 1024.0), 1)
            ram_used = round(ram_used / (1024.0 * 1024.0), 1)
        elif ram_total > 10_000:  # KB -> MB
            ram_total = round(ram_total / 1024.0, 1)
            ram_used = round(ram_used / 1024.0, 1)
        if ram_percent == 0 and ram_total > 0 and ram_used > 0:
            ram_percent = round((ram_used / ram_total) * 100.0, 1)

        # Temperatures
        temp_cpu = _to_float(_get(temp_data, "cpu"), None) if _get(temp_data, "cpu") is not None else ssh_extras.get("temp_cpu")
        temp_2g = _to_float(_get(temp_data, "2ghz", "2g"), None) if _get(temp_data, "2ghz", "2g") is not None else ssh_extras.get("temp_2g")
        temp_5g = _to_float(_get(temp_data, "5ghz", "5g"), None) if _get(temp_data, "5ghz", "5g") is not None else ssh_extras.get("temp_5g")

        # WAN & Speeds (merge reliable SSH NVRAM / routing values if HTTP API returns blank)
        wan_info = self._extract_wan_info(wan_data, net_data)
        wan_fb = ssh_extras.get("wan_fallback") or {}
        if wan_info.ip in ("—", "", "0.0.0.0", "None") and wan_fb.get("ip"):
            wan_info.ip = wan_fb["ip"]
        if wan_info.gateway in ("—", "", "0.0.0.0", "None") and wan_fb.get("gateway"):
            wan_info.gateway = wan_fb["gateway"]
        if not wan_info.dns and wan_fb.get("dns"):
            wan_info.dns = wan_fb["dns"]
        if (not wan_info.connection_type or wan_info.connection_type == "DHCP") and wan_fb.get("proto"):
            wan_info.connection_type = wan_fb["proto"]
        if _is_valid_ipv4(wan_info.ip) or _is_valid_ipv4(wan_info.gateway):
            wan_info.connected = True

        wan_info.latency_ms = wan_ms
        wan_info.gateway_ms = gw_ms
        wan_info.google_ms = google_ms
        wan_info.microsoft_ms = ms_ms
        wan_info.packet_loss_pct = loss_pct

        # Identity / Firmware / Uptime
        cfg_model = (self.config.router_model or "").strip()
        detected_model = ssh_extras.get("productid") or _get(self._identity, "product_id", "model", "productid")
        model = str(detected_model or (cfg_model if cfg_model and cfg_model.upper() != "AUTO" else "ASUS Merlin"))
        fw_raw = _get(fw_data, "current", "version", default=_get(self._identity, "firmware", default="—"))
        fw_ver = str(fw_raw) if fw_raw is not None else "—"
        merlin_ext = ssh_extras.get("extendno") or ""
        merlin_build = f"{fw_ver} {merlin_ext}".strip() if merlin_ext else fw_ver

        uptime_sec = 0
        boot_iso: str | None = None
        boot_dt = _get(boottime_data, "datetime", "boottime", default=boottime_data)
        if isinstance(boot_dt, datetime):
            if boot_dt.tzinfo is None:
                boot_dt = boot_dt.replace(tzinfo=timezone.utc)
            boot_iso = boot_dt.isoformat()
            uptime_sec = max(0, int((now - boot_dt).total_seconds()))
        elif isinstance(sysinfo_data, dict):
            uptime_sec = _to_int(_get(sysinfo_data, "uptime"), 0) or 0

        led_enabled = bool(_get(led_data, "state", "led", default=led_data if isinstance(led_data, bool) else True))

        clients = self._extract_clients(
            clients_data,
            ssh_extras.get("mac_names", {}),
            ssh_extras.get("wifi_standards", {}),
            guest_macs=ssh_extras.get("guest_macs"),
            mac_band_map=ssh_extras.get("mac_band_map"),
        )
        self.history.record_clients_snapshot(clients, mono_now)
        if self.config.ssh_enabled and (mono_now - self._last_conntrack_sample) >= 30.0:
            dt = min(120.0, max(10.0, mono_now - self._last_conntrack_sample)) if self._last_conntrack_sample > 0 else 30.0
            self._last_conntrack_sample = mono_now
            self._last_conntrack_dt = dt
            asyncio.create_task(self._sample_conntrack_bg(clients, wan_info.rx_mbps, wan_info.tx_mbps, dt))
        wlans = self._extract_wlans(
            wlan_data,
            gwlan_data,
            clients,
            bss_assoc_counts=ssh_extras.get("bss_assoc_counts"),
        )
        vpns = self._extract_vpns(
            ovpn_c_data,
            ovpn_s_data,
            wg_c_data,
            wg_s_data,
            vpn_meta=ssh_extras.get("vpn_meta"),
        )
        mesh_nodes = self._extract_mesh(mesh_data, model, fw_ver, clients)
        ports = self._extract_ports(ports_data, ssh_extras.get("ssh_ports"))
        radios = self._build_radios(ssh_extras.get("radios"), wlans, clients, temp_2g, temp_5g)
        for w in wlans:
            match_r = next((r for r in radios if r.band == w.band), None)
            if match_r:
                if not w.channel and match_r.channel:
                    w.channel = match_r.channel
                if not w.bandwidth and match_r.bandwidth_mhz:
                    w.bandwidth = f"{match_r.bandwidth_mhz} MHz"
        kernel_stats: KernelStats = ssh_extras.get("kernel") or KernelStats()
        addons_usb: AddonsUsbInfo = ssh_extras.get("addons_usb") or AddonsUsbInfo()
        aiprotection: AiProtectionInfo = ssh_extras.get("aiprotection") or AiProtectionInfo(enabled=False)
        sec_overview: SecurityOverview = (
            ssh_extras.get("security_overview").model_copy(deep=True)
            if ssh_extras.get("security_overview") is not None
            else SecurityOverview()
        )
        ag_summary: AdGuardSummary = self._heavy_cache.get("adguard_summary") or AdGuardSummary()
        if ag_summary.available:
            ip_to_name = {c.ip: c.name for c in clients if c.ip and c.ip != "—" and c.name}
            enriched_clients = [
                c.model_copy(update={"name": ip_to_name.get(c.ip, c.name)})
                for c in ag_summary.top_clients
            ]
            enriched_logs = [
                l.model_copy(update={"client": ip_to_name.get(l.client, l.client)})
                for l in ag_summary.recent_blocked
            ]
            ag_summary = ag_summary.model_copy(update={"top_clients": enriched_clients, "recent_blocked": enriched_logs})
        sec_overview.adguard = ag_summary
        traffic_overview: TrafficOverview = (
            ssh_extras.get("bwdpi_traffic") or self.history.get_conntrack_traffic_overview()
        )
        wifi_tech = self._build_wifi_tech(clients)
        last_speedtest = self.history.get_last_speedtest()

        port_forwards = ssh_extras.get("port_forwards") or self._extract_port_forwards(pf_data)
        settings_bundle: RouterSettingsBundle = ssh_extras.get("settings") or RouterSettingsBundle(
            loaded_via_ssh=False,
            ssh_error=ssh_status.error,
        )
        # Fill any missing static DHCP lease names from discovered clients
        client_names = {c.mac: c.name for c in clients if c.name and not MAC_LIKE_RE.match(c.name)}
        for lease in settings_bundle.dhcp_dns.static_leases:
            if not lease.name and lease.mac in client_names:
                lease.name = client_names[lease.mac]
        if settings_bundle.security.ddns_hostname:
            wan_info.ddns_host = settings_bundle.security.ddns_hostname

        hostname = settings_bundle.system_config.hostname if settings_bundle.loaded_via_ssh else str(
            _get(self._identity, "product_id", "model", default=model)
        )

        point = TelemetryPoint(
            timestamp=now.isoformat(),
            rx_mbps=wan_info.rx_mbps,
            tx_mbps=wan_info.tx_mbps,
            cpu_percent=round(cpu_total, 1),
            ram_percent=round(ram_percent, 1),
            temp_cpu=temp_cpu,
            temp_2g=temp_2g,
            temp_5g=temp_5g,
            clients_online=sum(1 for c in clients if c.online),
            latency_ms=wan_ms,
            gateway_ms=gw_ms,
            google_ms=google_ms,
            microsoft_ms=ms_ms,
            healthy=(wan_info.connected and (wan_ms is not None or google_ms is not None)),
        )
        self.history.record_wan_sample(point, mono_now)
        self._history.append(point)
        if len(self._history) > 180:
            self._history = self._history[-180:]

        return RouterSnapshot(
            connection=ConnectionInfo(
                mode="live",
                connected=True,
                last_updated=now.isoformat(),
                poll_interval_seconds=self.config.poll_interval_seconds,
                router_host=self.config.router_host,
                web_ui_url=self.config.web_ui_url,
            ),
            system=SystemMetrics(
                model=model,
                hostname=hostname,
                firmware=fw_ver,
                merlin_build=merlin_build,
                uptime_seconds=uptime_sec,
                boot_time=boot_iso,
                cpu_percent=round(cpu_total, 1),
                cpu_cores=cpu_cores,
                ram_percent=round(ram_percent, 1),
                ram_used_mb=round(ram_used, 1),
                ram_total_mb=round(ram_total, 1),
                temp_cpu=temp_cpu,
                temp_2g=temp_2g,
                temp_5g=temp_5g,
                led_enabled=led_enabled,
                load_avg=ssh_extras.get("load_avg", []),
            ),
            wan=wan_info,
            telemetry=list(self._history),
            clients=clients,
            wlans=wlans,
            vpns=vpns,
            mesh_nodes=mesh_nodes,
            port_forwards=port_forwards,
            ports=ports,
            radios=radios,
            kernel=kernel_stats,
            addons_usb=addons_usb,
            aiprotection=aiprotection,
            security_overview=sec_overview,
            traffic=traffic_overview,
            wifi_tech=wifi_tech,
            last_speedtest=last_speedtest,
            ssh=ssh_status,
            settings=settings_bundle,
        )

    def _extract_wan_info(self, wan_data: Any, net_data: Any) -> WanInfo:
        # Unwrap nested WAN unit (0 / "0" / "main" / "wan0")
        wan_entry = _unwrap_first(wan_data, 0, "0", "main", "wan0", "wan")
        if hasattr(wan_entry, "main") and getattr(wan_entry, "main") is not None:
            wan_entry = getattr(wan_entry, "main")

        # Network interface totals & live speeds
        net_wan = None
        if isinstance(net_data, dict):
            if "interfaces" in net_data and isinstance(net_data["interfaces"], dict):
                net_wan = _unwrap_first(net_data["interfaces"], "wan", "WAN", "wan0", "internet")
            else:
                net_wan = _unwrap_first(net_data, "wan", "WAN", "wan0", "internet")

        rx_raw = _to_float(_get(net_wan, "rx_speed", "download", default=_get(wan_entry, "rx_speed", "download")), 0.0) or 0.0
        tx_raw = _to_float(_get(net_wan, "tx_speed", "upload", default=_get(wan_entry, "tx_speed", "upload")), 0.0) or 0.0

        # asusrouter reports speeds in bits/s or bytes/s; normalize to Mbps
        rx_mbps = round((rx_raw * 8) / 1_000_000, 2) if rx_raw > 100 else round(rx_raw, 2)
        tx_mbps = round((tx_raw * 8) / 1_000_000, 2) if tx_raw > 100 else round(tx_raw, 2)

        total_rx_bytes = _to_float(_get(net_wan, "rx", "rx_bytes", "total_rx"), 0.0) or 0.0
        total_tx_bytes = _to_float(_get(net_wan, "tx", "tx_bytes", "total_tx"), 0.0) or 0.0
        total_rx_gb = round(total_rx_bytes / (1024 ** 3), 2) if total_rx_bytes > 10000 else round(total_rx_bytes, 2)
        total_tx_gb = round(total_tx_bytes / (1024 ** 3), 2) if total_tx_bytes > 10000 else round(total_tx_bytes, 2)

        wan_ip = str(
            _get(wan_entry, "ip_address", "ip", "wan_ip", "ipaddr", default=_get(net_data, "wan_ip", default="—"))
        )
        wan_gw = str(_get(wan_entry, "gateway", "wan_gateway", default=_get(net_data, "wan_gateway", default="—")))
        dns_raw = _get(wan_entry, "dns", default=_get(net_data, "dns", default=[]))
        if isinstance(dns_raw, str):
            dns_list = [d.strip() for d in dns_raw.replace(",", " ").split() if d.strip()]
        elif isinstance(dns_raw, (list, tuple)):
            dns_list = [str(x) for x in dns_raw if x]
        else:
            dns_list = []

        state_raw = _get(wan_entry, "state", "status", "connected")
        state_str = str(state_raw).lower() if state_raw is not None else ""
        wan_connected = (
            state_raw is True
            or state_raw == 1
            or "connect" in state_str
            or "up" in state_str
            or _is_valid_ipv4(wan_ip)
            or rx_mbps > 0
            or tx_mbps > 0
        )

        proto = str(_get(wan_entry, "ip_method", "proto", "type", default="DHCP"))
        return WanInfo(
            connected=wan_connected,
            ip=wan_ip if wan_ip else "—",
            gateway=wan_gw if wan_gw else "—",
            dns=dns_list,
            connection_type=proto,
            rx_mbps=rx_mbps,
            tx_mbps=tx_mbps,
            total_rx_gb=total_rx_gb,
            total_tx_gb=total_tx_gb,
        )

    def _extract_clients(
        self,
        clients_data: Any,
        mac_names: dict[str, str] | None = None,
        wifi_standards: dict[str, str] | None = None,
        guest_macs: set[str] | None = None,
        mac_band_map: dict[str, str] | None = None,
    ) -> list[ClientDevice]:
        items: list[ClientDevice] = []
        if not isinstance(clients_data, dict):
            return items
        for mac, raw in clients_data.items():
            desc = _get(raw, "description")
            conn_info = _get(raw, "connection")

            # Determine connection type from conn_info.type, class name, or top-level fields
            raw_type = _get(
                conn_info,
                "type",
                "connection_type",
                "interface",
                default=_get(raw, "connection_type", "type", default=""),
            )
            raw_type_val = getattr(raw_type, "value", raw_type)
            raw_type_name = getattr(raw_type, "name", "")
            type_hint = f"{raw_type_val} {raw_type_name} {type(conn_info).__name__ if conn_info else ''}".lower()

            # Check Wi-Fi bands BEFORE wired so "wlan" never matches "lan"!
            if "disconnect" in type_hint or "offline" in type_hint or raw_type_val == -1:
                ctype = "offline"
            elif "6g" in type_hint or "6ghz" in type_hint or "wlan_6g" in type_hint or raw_type_val == 3:
                ctype = "6GHz"
            elif "5g" in type_hint or "5ghz" in type_hint or "wlan_5g" in type_hint or "ac" in type_hint or raw_type_val == 2:
                ctype = "5GHz"
            elif "2g" in type_hint or "2.4" in type_hint or "wlan_2g" in type_hint or raw_type_val == 1:
                ctype = "2.4GHz"
            elif (
                "wired" in type_hint
                or "eth" in type_hint
                or raw_type_val == 0
                or ("lan" in type_hint and "wlan" not in type_hint)
            ):
                ctype = "wired"
            elif "wlan" in type_hint:
                ctype = "2.4GHz"
            else:
                ctype = "unknown"

            rssi = _to_int(_get(conn_info, "rssi", default=_get(raw, "rssi")))
            if ctype in ("unknown", "offline") and rssi is not None:
                ctype = "5GHz" if rssi > -62 else "2.4GHz"
            if ctype == "wired":
                # Wired devices never have a Wi-Fi RSSI
                rssi = None

            tx_rate = _to_float(_get(conn_info, "tx_rate", default=_get(raw, "tx_rate")), None)
            rx_rate = _to_float(_get(conn_info, "rx_rate", default=_get(raw, "rx_rate")), None)

            c_rx_raw = _to_float(_get(conn_info, "rx_speed", default=_get(raw, "rx_speed")), 0.0) or 0.0
            c_tx_raw = _to_float(_get(conn_info, "tx_speed", default=_get(raw, "tx_speed")), 0.0) or 0.0
            c_rx_mbps = round((c_rx_raw * 8) / 1_000_000, 2) if c_rx_raw > 100 else round(c_rx_raw, 2)
            c_tx_mbps = round((c_tx_raw * 8) / 1_000_000, 2) if c_tx_raw > 100 else round(c_tx_raw, 2)

            state_raw = _get(raw, "state", "online")
            online_raw = _get(conn_info, "online", default=state_raw)
            if ctype == "offline":
                online = False
            elif online_raw is None:
                online = True
            elif isinstance(online_raw, bool):
                online = online_raw
            else:
                online = "disconnect" not in str(online_raw).lower() and (
                    "connect" in str(online_raw).lower() or "online" in str(online_raw).lower() or str(online_raw) == "1"
                )

            ip_method_raw = _get(conn_info, "ip_method", default="DHCP")
            ip_method = str(getattr(ip_method_raw, "value", ip_method_raw)).upper()

            online_since_raw = _get(conn_info, "online_since")
            online_since = online_since_raw.isoformat() if isinstance(online_since_raw, datetime) else (
                str(online_since_raw) if online_since_raw else None
            )

            mode_raw = _get(conn_info, "internet_mode", default=_get(raw, "internet_mode", default="allow"))
            internet_mode = str(getattr(mode_raw, "value", mode_raw))
            inet_state = _get(conn_info, "internet_state", default=_get(raw, "internet_state", default=True))

            mac_up = str(mac).upper()
            raw_name = str(
                _get(
                    desc,
                    "name",
                    "nick_name",
                    "nickName",
                    "hostname",
                    default=_get(raw, "name", "nick_name", "nickName", "hostname", default=""),
                )
            ).strip()
            raw_vendor = _get(desc, "vendor", default=_get(raw, "vendor"))
            if raw_vendor is not None:
                raw_vendor = str(raw_vendor).strip() or None

            # Preserve previously learned real name/vendor if ASUS networkmap returns bare MAC
            mem = self._client_memory.get(mac_up, {})
            if raw_name and not MAC_LIKE_RE.match(raw_name):
                mem["name"] = raw_name
            elif mac_names and mac_up in mac_names:
                mem["name"] = mac_names[mac_up]
            final_name = mem.get("name") or raw_name or mac_up

            if raw_vendor:
                mem["vendor"] = raw_vendor
            final_vendor = mem.get("vendor") or raw_vendor

            if ctype not in ("unknown", "offline"):
                mem["connection_type"] = ctype
            elif online and mem.get("connection_type"):
                ctype = mem["connection_type"]

            # Override Wi-Fi band & guest status using live wl assoclist from SSH when available
            if mac_band_map and mac_up in mac_band_map:
                ctype = mac_band_map[mac_up]
                online = True
                mem["connection_type"] = ctype

            is_guest_client = bool(_get(conn_info, "guest", default=False)) or (
                bool(guest_macs) and mac_up in guest_macs
            )

            self._client_memory[mac_up] = mem

            items.append(
                ClientDevice(
                    mac=mac_up,
                    name=final_name,
                    ip=str(_get(conn_info, "ip_address", default=_get(raw, "ip", "ip_address", default="—"))),
                    ip_method=ip_method,
                    connection_type=ctype,  # type: ignore[arg-type]
                    raw_connection_type=str(raw_type_val) if raw_type_val is not None else None,
                    node_mac=_get(conn_info, "node", default=_get(raw, "node")),
                    rssi=rssi,
                    tx_rate_mbps=tx_rate,
                    rx_rate_mbps=rx_rate,
                    rx_mbps=c_rx_mbps,
                    tx_mbps=c_tx_mbps,
                    online=online,
                    online_since=online_since,
                    blocked=(inet_state is False or "block" in internet_mode.lower()),
                    internet_mode=internet_mode,
                    vendor=final_vendor,
                    guest=is_guest_client,
                    wifi_standard=(wifi_standards.get(mac_up) if wifi_standards else None),
                )
            )
        items.sort(key=lambda c: (not c.online, c.name.lower()))
        return items

    @staticmethod
    def _fmt_auth_mode(raw_auth: Any) -> str:
        val = str(raw_auth or "").strip()
        low = val.lower()
        mapping = {
            "open": "Open (Geen wachtwoord)",
            "psk": "WPA-Personal",
            "psk2": "WPA2-Personal",
            "sae": "WPA3-Personal",
            "psk2sae": "WPA2/WPA3-Personal",
            "wpa": "WPA-Enterprise",
            "wpa2": "WPA2-Enterprise",
        }
        return mapping.get(low, val or "WPA2/WPA3-Personal")

    def _extract_wlans(
        self,
        wlan_data: Any,
        gwlan_data: Any,
        clients: list[ClientDevice],
        bss_assoc_counts: dict[str, int] | None = None,
    ) -> list[WlanNetwork]:
        items: list[WlanNetwork] = []
        assoc_map = bss_assoc_counts or {}
        for source, is_guest in ((wlan_data, False), (gwlan_data, True)):
            if not isinstance(source, dict):
                continue
            for key, raw in source.items():
                key_str = str(key).lower()
                if "5" in key_str or "wl1" in key_str or "ac" in key_str:
                    band = "5GHz"
                    wl_idx = 1
                elif "6" in key_str or "wl2" in key_str:
                    band = "6GHz"
                    wl_idx = 2
                else:
                    band = "2.4GHz"
                    wl_idx = 0

                slot = _to_int(_get(raw, "id", "slot"), None)
                if slot is None:
                    m_slot = re.search(r"(\d+)$", key_str)
                    slot = int(m_slot.group(1)) if (is_guest and m_slot) else 0

                ssid = str(_get(raw, "ssid", default=f"ASUS_{band}"))
                unit_key = f"wl{wl_idx}.{slot}" if (is_guest and slot > 0) else f"wl{wl_idx}"

                if f"ssid:{ssid}" in assoc_map:
                    c_count = assoc_map[f"ssid:{ssid}"]
                elif f"unit:{unit_key}" in assoc_map:
                    c_count = assoc_map[f"unit:{unit_key}"]
                else:
                    c_count = sum(
                        1
                        for c in clients
                        if c.online and c.connection_type == band and c.guest == is_guest
                    )

                auth_raw = _get(raw, "auth_mode_x", "auth_mode", default="WPA2/WPA3-Personal")
                items.append(
                    WlanNetwork(
                        id=f"{'g_' if is_guest else ''}{key_str}",
                        band=band,  # type: ignore[arg-type]
                        slot=slot,
                        ssid=ssid,
                        enabled=bool(_get(raw, "enabled", "state", "radio", default=True)),
                        is_guest=is_guest,
                        hidden=bool(_get(raw, "closed", "hidden", default=False)),
                        auth_mode=self._fmt_auth_mode(auth_raw),
                        password=_get(raw, "wpa_psk", "password"),
                        clients_count=c_count,
                        channel=_to_int(_get(raw, "channel")),
                    )
                )
        return items

    @staticmethod
    def _fmt_vpn_field(val: Any) -> str | None:
        if val is None:
            return None
        if isinstance(val, dict):
            host = val.get("ip") or val.get("address") or val.get("host") or ""
            port = val.get("port")
            auth = val.get("auth")
            base = f"{host}:{port}" if host and port else str(host or "")
            if auth and base:
                return f"{base} ({auth})"
            return base or ", ".join(f"{k}={v}" for k, v in val.items() if v is not None) or None
        if hasattr(val, "value"):
            return str(val.value)
        s = str(val).strip()
        return s or None

    def _extract_vpns(
        self,
        ovpn_c: Any,
        ovpn_s: Any,
        wg_c: Any,
        wg_s: Any,
        vpn_meta: dict[str, dict] | None = None,
    ) -> list[VpnItem]:
        items: list[VpnItem] = []
        meta_map = vpn_meta or {}
        inactive_states = {
            "",
            "0",
            "false",
            "disconnected",
            "stopped",
            "error",
            "-999",
            "-1",
            "none",
            "unknown",
        }
        mapping = [
            (ovpn_c, "openvpn_client", "ovpnc", "OpenVPN Client"),
            (ovpn_s, "openvpn_server", "ovpns", "OpenVPN Server"),
            (wg_c, "wireguard_client", "wgc", "WireGuard Client"),
            (wg_s, "wireguard_server", "wgs", "WireGuard Server"),
        ]
        for data, kind, prefix, label in mapping:
            if not isinstance(data, dict):
                continue
            for unit, raw in data.items():
                unit_int = _to_int(unit, 1) or 1
                vid = f"{prefix}_{unit_int}"
                m = meta_map.get(vid, {})
                state_raw = _get(raw, "state", "status", default=False)
                state_val = getattr(state_raw, "value", state_raw)
                state_str = str(state_val).strip()
                state_low = state_str.lower()
                is_neg = False
                try:
                    is_neg = int(state_low) < 0
                except ValueError:
                    pass
                enabled = bool(state_val) and state_low not in inactive_states and not is_neg
                supported = state_low != "-999" and bool(m.get("supported", True) if m else state_low != "-999")

                raw_desc = str(_get(raw, "description", "name", default="")).strip()
                default_name = f"{label} {unit_int}"
                meta_desc = str(m.get("description") or "").strip()
                is_raw_default = raw_desc.lower() in {
                    "",
                    default_name.lower(),
                    f"client {unit_int}",
                    f"server {unit_int}",
                }
                display_name = meta_desc or (default_name if is_raw_default else raw_desc)
                remote_val = self._fmt_vpn_field(_get(raw, "remote", "server_address")) or m.get("remote")
                ip_val = self._fmt_vpn_field(_get(raw, "ip", "local_ip", "address")) or m.get("ip")
                is_server = kind in ("openvpn_server", "wireguard_server")
                if vid in meta_map:
                    configured = bool(m.get("configured")) or enabled
                else:
                    configured = bool(
                        enabled
                        or (remote_val if not is_server else False)
                        or (not is_raw_default)
                        or state_low == "error"
                    )
                items.append(
                    VpnItem(
                        id=vid,
                        unit=unit_int,
                        kind=kind,  # type: ignore[arg-type]
                        name=display_name,
                        enabled=enabled,
                        configured=configured,
                        supported=supported,
                        state=state_str if state_low != "-999" else "unsupported",
                        ip=ip_val,
                        remote=remote_val,
                        protocol=m.get("protocol"),
                        port=m.get("port"),
                        username=m.get("username"),
                        routing_mode=m.get("routing_mode"),
                        subnet=m.get("subnet"),
                        can_export_config=bool(m.get("can_export_config") or (is_server and enabled)),
                        server_users=list(m.get("server_users") or []),
                        description=meta_desc or (raw_desc if raw_desc != display_name else None),
                    )
                )
        return items

    def _extract_mesh(
        self, mesh_data: Any, model: str, fw_ver: str, clients: list[ClientDevice]
    ) -> list[MeshNode]:
        nodes: list[MeshNode] = []
        if isinstance(mesh_data, dict):
            for mac, raw in mesh_data.items():
                mac_up = str(mac).upper()
                is_main = bool(_get(raw, "is_main", "main", default=len(nodes) == 0))
                raw_name = str(_get(raw, "alias", "name", default="")).strip()
                if not raw_name or MAC_LIKE_RE.match(raw_name):
                    display_name = f"{_get(raw, 'model', default=model)} ({'Hoofdrouter' if is_main else 'AiMesh Node'})"
                else:
                    display_name = raw_name

                nodes.append(
                    MeshNode(
                        mac=mac_up,
                        name=display_name,
                        model=str(_get(raw, "model", default=model)),
                        ip=str(_get(raw, "ip", default=self.config.router_host if is_main else "—")),
                        firmware=str(_get(raw, "firmware", default=fw_ver)),
                        is_main=is_main,
                        online=bool(_get(raw, "online", default=True)),
                        backhaul_type=str(_get(raw, "type", "backhaul", default="Root WAN" if is_main else "AiMesh")),
                        rssi=_to_int(_get(raw, "rssi")),
                        clients_count=sum(
                            1
                            for c in clients
                            if c.online and ((c.node_mac or "").upper() == mac_up or (is_main and not c.node_mac))
                        ),
                    )
                )
        if not nodes:
            nodes.append(
                MeshNode(
                    mac="ROUTER-MAIN",
                    name=f"{model} (Hoofdrouter)",
                    model=model,
                    ip=self.config.router_host,
                    firmware=fw_ver,
                    is_main=True,
                    online=True,
                    backhaul_type="Root WAN",
                    clients_count=sum(1 for c in clients if c.online),
                )
            )
        return nodes

    @staticmethod
    def _build_wifi_tech(clients: list[ClientDevice]) -> list[WifiTechBucket]:
        wifi_clients = [c for c in clients if c.online and c.connection_type in ("2.4GHz", "5GHz", "6GHz")]
        if not wifi_clients:
            return []

        groups: dict[tuple[str, str], list[ClientDevice]] = {}
        for c in wifi_clients:
            std = c.wifi_standard
            if not std:
                speed = c.tx_rate_mbps or c.rx_mbps or 0
                if c.connection_type == "5GHz":
                    std = "WiFi 6" if speed > 867 else "WiFi 5"
                else:
                    std = "WiFi 6" if speed > 300 else "WiFi 4"
            groups.setdefault((std, c.connection_type), []).append(c)

        total_wifi = len(wifi_clients)
        buckets: list[WifiTechBucket] = []
        for (std, band), members in groups.items():
            rssis = [m.rssi for m in members if m.rssi is not None]
            avg_rssi = round(sum(rssis) / len(rssis)) if rssis else None
            if avg_rssi is None or avg_rssi >= -58:
                exp = "Excellent"
            elif avg_rssi >= -68:
                exp = "Good"
            elif avg_rssi >= -76:
                exp = "Fair"
            else:
                exp = "Poor"
            buckets.append(
                WifiTechBucket(
                    standard=std,
                    band=band,
                    clients_count=len(members),
                    avg_rssi=avg_rssi,
                    experience=exp,  # type: ignore[arg-type]
                    activity_pct=round((len(members) / total_wifi) * 100.0, 1),
                )
            )
        buckets.sort(key=lambda b: b.clients_count, reverse=True)
        return buckets

    async def run_speedtest(self) -> SpeedTestResult:
        now = datetime.now(timezone.utc)
        if self.is_demo_mode:
            res = SpeedTestResult(
                timestamp=now.isoformat(),
                download_mbps=924.8,
                upload_mbps=891.2,
                latency_ms=7.1,
                server="Cloudflare",
            )
            self.history.record_speedtest(res)
            await self.refresh_once()
            return res

        latency_ms = await self._probe_tcp_ms("speed.cloudflare.com", 443, timeout=3.0)
        loop = asyncio.get_running_loop()
        cf_headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Origin": "https://speed.cloudflare.com",
            "Referer": "https://speed.cloudflare.com/",
            "Accept": "*/*",
        }
        server_name = "Cloudflare"
        dl_mbps = 0.0
        ul_mbps = 0.0

        limits = httpx.Limits(max_connections=16, max_keepalive_connections=16)
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(20.0, connect=6.0),
            headers=cf_headers,
            follow_redirects=True,
            limits=limits,
        ) as client:
            download_candidates = [
                (
                    "Cloudflare",
                    "https://speed.cloudflare.com/__down?bytes=50000000",
                    "https://speed.cloudflare.com/__down?bytes=16384",
                    {},
                ),
                (
                    "OVH Europe",
                    "https://proof.ovh.net/files/100Mb.dat",
                    "https://proof.ovh.net/files/10Mb.dat",
                    {"Range": "bytes=0-16383"},
                ),
            ]
            selected_dl_url: str | None = None
            last_exc: Exception | None = None
            for srv_label, dl_url, probe_url, probe_headers in download_candidates:
                try:
                    probe_resp = await client.get(probe_url, headers=probe_headers)
                    probe_resp.raise_for_status()
                    server_name = f"{srv_label} (6×)"
                    selected_dl_url = dl_url
                    last_exc = None
                    break
                except Exception as exc:
                    last_exc = exc
            if last_exc is not None or not selected_dl_url:
                raise last_exc or RuntimeError("Geen speedtest downloadserver beschikbaar.")

            dl_duration = 5.0
            warmup_s = 0.7
            total_dl = 0
            stop_dl = False
            t_dl_start = loop.time()

            async def dl_worker() -> None:
                nonlocal total_dl
                while not stop_dl and (loop.time() - t_dl_start) < (dl_duration + 0.5):
                    try:
                        async with client.stream("GET", selected_dl_url) as resp:
                            resp.raise_for_status()
                            async for chunk in resp.aiter_bytes(chunk_size=131072):
                                total_dl += len(chunk)
                                if stop_dl or (loop.time() - t_dl_start) >= dl_duration:
                                    return
                    except Exception:
                        return

            dl_workers = [asyncio.create_task(dl_worker()) for _ in range(6)]
            t_warmup_mark: float | None = None
            bytes_warmup_mark = 0
            while True:
                await asyncio.sleep(0.15)
                elapsed = loop.time() - t_dl_start
                if t_warmup_mark is None and elapsed >= warmup_s:
                    t_warmup_mark = loop.time()
                    bytes_warmup_mark = total_dl
                if elapsed >= dl_duration or all(w.done() for w in dl_workers):
                    break
            stop_dl = True
            t_dl_end = loop.time()
            await asyncio.gather(*dl_workers, return_exceptions=True)

            if total_dl <= 0:
                raise RuntimeError("Download-meting gaf geen data terug.")

            sustained_bytes = total_dl - bytes_warmup_mark
            sustained_sec = (t_dl_end - t_warmup_mark) if t_warmup_mark is not None else 0.0
            if t_warmup_mark is not None and sustained_bytes > 0 and sustained_sec > 0.4:
                dl_mbps = round((sustained_bytes * 8) / sustained_sec / 1_000_000, 1)
            else:
                dl_elapsed = max(0.05, t_dl_end - t_dl_start)
                dl_mbps = round((total_dl * 8) / dl_elapsed / 1_000_000, 1)

            try:
                async def ul_warmup() -> None:
                    r = await client.post(
                        "https://speed.cloudflare.com/__up",
                        content=b"0" * 32768,
                        headers={"Content-Type": "application/octet-stream"},
                    )
                    r.raise_for_status()

                await asyncio.gather(*(ul_warmup() for _ in range(4)))

                ul_chunk = b"0" * 2_000_000
                ul_total = 0
                ul_duration = 4.5
                t_ul_start = loop.time()

                async def ul_worker() -> None:
                    nonlocal ul_total
                    while (loop.time() - t_ul_start) < ul_duration:
                        r = await client.post(
                            "https://speed.cloudflare.com/__up",
                            content=ul_chunk,
                            headers={"Content-Type": "application/octet-stream"},
                        )
                        r.raise_for_status()
                        ul_total += len(ul_chunk)

                await asyncio.gather(*(ul_worker() for _ in range(4)), return_exceptions=True)
                ul_elapsed = max(0.1, loop.time() - t_ul_start)
                ul_mbps = round((ul_total * 8) / ul_elapsed / 1_000_000, 1)
            except Exception:
                # If upload fails on secondary ISP proxies, still return measured download & latency
                ul_mbps = 0.0

        res = SpeedTestResult(
            timestamp=now.isoformat(),
            download_mbps=dl_mbps,
            upload_mbps=ul_mbps,
            latency_ms=latency_ms,
            server=server_name,
        )
        self.history.record_speedtest(res)
        await self.refresh_once()
        return res

    def _extract_ports(
        self, ports_data: Any, ssh_ports: list[SwitchPortInfo] | None
    ) -> list[SwitchPortInfo]:
        result: list[SwitchPortInfo] = []
        seen_ids: set[str] = set()
        if isinstance(ports_data, dict):
            # asusrouter AsusData.PORTS returns {PortType.WAN: {...}, PortType.LAN: {...}, PortType.USB: {...}}
            for ptype, group in ports_data.items():
                ptype_str = str(getattr(ptype, "value", ptype)).lower()
                if "usb" in ptype_str:
                    kind = "usb"
                elif "wan" in ptype_str:
                    kind = "wan"
                else:
                    kind = "lan"

                if isinstance(group, dict):
                    for pid, pinfo in group.items():
                        port_key = f"{kind}_{pid}"
                        if port_key in seen_ids:
                            continue
                        seen_ids.add(port_key)
                        link_rate = _to_int(_get(pinfo, "link_rate", "speed", default=0), 0) or 0
                        plugged = bool(_get(pinfo, "plugged", "state", "up", default=link_rate > 0))
                        if kind == "wan":
                            label = "WAN" if len(group) <= 1 else f"WAN {pid}"
                        elif kind == "usb":
                            label = f"USB {pid}"
                        else:
                            label = f"LAN {pid}"
                        result.append(
                            SwitchPortInfo(
                                id=port_key,
                                label=label,
                                kind=kind,  # type: ignore[arg-type]
                                up=plugged or link_rate > 0,
                                speed_mbps=link_rate,
                            )
                        )
        if not result and ssh_ports:
            return ssh_ports
        order_map = {"wan": 0, "lan": 1, "usb": 2}
        result.sort(key=lambda p: (order_map.get(p.kind, 3), _to_int(p.id.split("_")[-1], 99) or 99))
        return result

    def _build_radios(
        self,
        ssh_radios: list[RadioStatus] | None,
        wlans: list[WlanNetwork],
        clients: list[ClientDevice],
        temp_2g: float | None,
        temp_5g: float | None,
    ) -> list[RadioStatus]:
        if ssh_radios:
            for r in ssh_radios:
                r.clients_count = sum(1 for c in clients if c.online and c.connection_type == r.band)
                if not r.ssid:
                    match = next((w for w in wlans if not w.is_guest and w.band == r.band), None)
                    if match:
                        r.ssid = match.ssid
            return ssh_radios

        radios: list[RadioStatus] = []
        for band, iface, temp in (("2.4GHz", "eth6", temp_2g), ("5GHz", "eth7", temp_5g)):
            main_w = next((w for w in wlans if not w.is_guest and w.band == band), None)
            radios.append(
                RadioStatus(
                    band=band,  # type: ignore[arg-type]
                    interface=iface,
                    ssid=main_w.ssid if main_w else "",
                    enabled=main_w.enabled if main_w else True,
                    channel=main_w.channel if main_w else None,
                    temp_c=temp,
                    clients_count=sum(1 for c in clients if c.online and c.connection_type == band),
                )
            )
        return radios

    def _extract_port_forwards(self, pf_data: Any) -> list[PortForwardRule]:
        rules: list[PortForwardRule] = []
        raw_list = _get(pf_data, "rules", default=pf_data)
        if isinstance(raw_list, list):
            for item in raw_list:
                rules.append(
                    PortForwardRule(
                        name=str(_get(item, "name", default="Regel")),
                        protocol=str(_get(item, "protocol", default="TCP")),
                        external_port=str(_get(item, "port_external", "external_port", default="—")),
                        internal_ip=str(_get(item, "ip_address", "internal_ip", default="—")),
                        internal_port=str(_get(item, "port_internal", "internal_port", default="—")),
                        enabled=bool(_get(item, "enabled", default=True)),
                    )
                )
        return rules

    def _build_error_snapshot(self, error_msg: str) -> RouterSnapshot:
        now = datetime.now(timezone.utc)
        cfg_model = (self.config.router_model or "").strip()
        err_model = cfg_model if (cfg_model and cfg_model.upper() != "AUTO") else "ASUS Merlin"
        return RouterSnapshot(
            connection=ConnectionInfo(
                mode="live",
                connected=False,
                last_updated=now.isoformat(),
                poll_interval_seconds=self.config.poll_interval_seconds,
                router_host=self.config.router_host,
                web_ui_url=self.config.web_ui_url,
                last_error=error_msg,
            ),
            system=SystemMetrics(model=err_model),
            wan=WanInfo(),
            telemetry=list(self._history),
            ssh=SshStatus(enabled=self.config.ssh_enabled, connected=False, error=error_msg),
        )

    async def get_snapshot(self) -> RouterSnapshot:
        if self._latest_snapshot is None:
            return await self.refresh_once()
        return self._latest_snapshot

    async def get_firmware_status(self, force: bool = False) -> FirmwareStatus:
        snap = await self.get_snapshot()
        cfg_model = (self.config.router_model or "").strip()
        target_model = snap.system.model if (not cfg_model or cfg_model.upper() == "AUTO") else cfg_model
        return await self.firmware.check(
            model=target_model,
            current_version=snap.system.firmware,
            web_ui_url=self.config.web_ui_url,
            force=force,
        )

    async def get_logs(self, lines: int = 120) -> list[str]:
        if self.is_demo_mode:
            return self.demo.get_demo_logs()
        if not self.config.ssh_enabled:
            raise RuntimeError("Zet LAN-only SSH aan in App-configuratie om Merlin syslog te bekijken.")
        return await self.ssh.get_syslog(lines=lines)

    async def _sample_conntrack_bg(
        self,
        clients: list[ClientDevice],
        wan_rx_mbps: float,
        wan_tx_mbps: float,
        dt_seconds: float,
    ) -> None:
        try:
            online_clients = [c for c in clients if c.online and c.ip and c.ip != "—"]
            ip_to_client = {c.ip: c for c in online_clients}
            ip_to_mac = {c.ip: c.mac for c in online_clients}
            grouped = await self.ssh.sample_lan_conntrack(ip_to_mac)
            if not grouped:
                return

            active_client_count = max(1, len(grouped))
            wan_rx_bytes = max(0, int(wan_rx_mbps * 125_000 * dt_seconds))
            wan_tx_bytes = max(0, int(wan_tx_mbps * 125_000 * dt_seconds))

            for mac, entries in grouped.items():
                has_kernel_bytes = any(((e.bytes_down or 0) + (e.bytes_up or 0)) > 0 for e in entries)
                if has_kernel_bytes:
                    self.history.record_destinations(mac, entries, accumulate_bytes=False)
                    continue

                # Hardware offload (Runner/Flow Cache) often masks kernel conntrack byte counters:
                # distribute measured client/WAN delta traffic proportionally over external active sessions.
                ext_entries = [
                    e
                    for e in entries
                    if e.dst_ip
                    and not e.dst_ip.startswith(("192.168.", "10.", "127.", "224.", "239.", "255."))
                ]
                if not ext_entries:
                    self.history.record_destinations(mac, entries, accumulate_bytes=False)
                    continue

                client_obj = next((c for c in ip_to_client.values() if c.mac == mac), None)
                if client_obj and (client_obj.rx_mbps > 0 or client_obj.tx_mbps > 0):
                    c_down = int(client_obj.rx_mbps * 125_000 * dt_seconds)
                    c_up = int(client_obj.tx_mbps * 125_000 * dt_seconds)
                else:
                    c_down = wan_rx_bytes // active_client_count
                    c_up = wan_tx_bytes // active_client_count

                # Baseline minimum so active sessions reflect ongoing traffic even between WAN rate bursts
                c_down = max(c_down, len(ext_entries) * 4096)
                c_up = max(c_up, len(ext_entries) * 1024)

                weights = [3 if e.state in ("ESTABLISHED", "ASSURED") else 1 for e in ext_entries]
                total_w = max(1, sum(weights))
                for e, w in zip(ext_entries, weights):
                    e.bytes_down = max(512, (c_down * w) // total_w)
                    e.bytes_up = max(256, (c_up * w) // total_w)

                self.history.record_destinations(mac, entries, accumulate_bytes=True)
        except Exception as exc:
            logger.debug("Background conntrack sample skipped: %s", exc)

    async def get_history_overview(self, range_key: str = "1h") -> HistoryOverviewResponse:
        if self.is_demo_mode:
            snap = await self.get_snapshot()
            return self.demo.get_demo_history_overview(range_key, snap.traffic, snap.last_speedtest)
        return self.history.get_history_overview(range_key)

    async def scan_wifi_neighbors(self) -> WifiScanResponse:
        if self.is_demo_mode:
            res = self.demo.get_demo_wifi_scan()
            self._last_wifi_scan = res
            return res
        snap = await self.get_snapshot()
        own_ssids = {w.ssid for w in snap.wlans if w.ssid}
        own_channels = {
            r.band: (r.channel, r.ssid or next((w.ssid for w in snap.wlans if not w.is_guest and w.band == r.band), r.band))
            for r in snap.radios
            if r.channel
        }
        res = await self.ssh.scan_wifi_neighbors(own_ssids=own_ssids, own_channels=own_channels)
        self._last_wifi_scan = res
        return res

    async def auto_fix_wifi_channels(self) -> ActionResponse:
        scan = self._last_wifi_scan
        if scan is None:
            scan = await self.scan_wifi_neighbors()

        snap = await self.get_snapshot()
        cur_2g = next((r.channel for r in snap.radios if r.band == "2.4GHz"), None)
        cur_5g = next((r.channel for r in snap.radios if r.band == "5GHz"), None)
        bw_5g = next((r.bandwidth_mhz for r in snap.radios if r.band == "5GHz"), 80) or 80

        target_2g = scan.recommended_2g
        target_5g = scan.recommended_5g

        if self.is_demo_mode:
            for w in self.demo.wlans:
                if not w.is_guest and w.band == "2.4GHz":
                    w.channel = target_2g
                elif not w.is_guest and w.band == "5GHz":
                    w.channel = target_5g
            self._last_wifi_scan = self.demo.get_demo_wifi_scan()
            await self.refresh_once()
            return ActionResponse(
                ok=True,
                message=f"Kanalen geoptimaliseerd: 2.4 GHz → kanaal {target_2g}, 5 GHz → kanaal {target_5g} (demo)",
            )

        if cur_2g == target_2g and cur_5g == target_5g:
            return ActionResponse(
                ok=True,
                message=f"Je Wi-Fi zit al op de beste kanalen (2.4 GHz: {cur_2g}, 5 GHz: {cur_5g}).",
            )

        await self.ssh.apply_wifi_channels(
            ch_2g=target_2g if cur_2g != target_2g else None,
            ch_5g=target_5g if cur_5g != target_5g else None,
            bw_5g=bw_5g,
        )
        await self.refresh_once(force_heavy=True)
        await self._recompute_cached_scan_channels(
            ch_2g=target_2g if cur_2g != target_2g else None,
            ch_5g=target_5g if cur_5g != target_5g else None,
        )
        return ActionResponse(
            ok=True,
            message=f"Kanalen aangepast: 2.4 GHz → {target_2g}, 5 GHz → {target_5g} (draadloos herstart)",
        )

    async def _recompute_cached_scan_channels(
        self,
        ch_2g: int | None = None,
        ch_5g: int | None = None,
    ) -> None:
        scan = self._last_wifi_scan
        if scan is None:
            return
        snap = await self.get_snapshot()
        own_channels: dict[str, tuple[int, str]] = {
            r.band: (r.channel, r.ssid or next((w.ssid for w in snap.wlans if not w.is_guest and w.band == r.band), r.band))
            for r in snap.radios
            if r.channel
        }
        if ch_2g:
            ssid_2g = own_channels.get("2.4GHz", (ch_2g, next((w.ssid for w in snap.wlans if not w.is_guest and w.band == "2.4GHz"), "2.4GHz")))[1]
            own_channels["2.4GHz"] = (ch_2g, ssid_2g)
        if ch_5g:
            ssid_5g = own_channels.get("5GHz", (ch_5g, next((w.ssid for w in snap.wlans if not w.is_guest and w.band == "5GHz"), "5GHz")))[1]
            own_channels["5GHz"] = (ch_5g, ssid_5g)

        usage, rec_2g, rec_5g, reason_2g, reason_5g = self.ssh._compute_wifi_channel_usage(
            scan.neighbors, own_channels=own_channels
        )
        self._last_wifi_scan = scan.model_copy(
            update={
                "channel_usage": usage,
                "recommended_2g": rec_2g,
                "recommended_5g": rec_5g,
                "reason_2g": reason_2g,
                "reason_5g": reason_5g,
            }
        )

    def get_last_wifi_scan(self) -> WifiScanResponse | None:
        if self.is_demo_mode and self._last_wifi_scan is None:
            self._last_wifi_scan = self.demo.get_demo_wifi_scan()
        return self._last_wifi_scan

    async def get_client_live_details(self, mac: str, range_key: str = "24h") -> ClientLiveDetail:
        snap = await self.get_snapshot()
        target = next((c for c in snap.clients if c.mac.upper() == mac.upper()), None)
        ip = target.ip if target else "—"

        if self.is_demo_mode:
            now_iso = datetime.now(timezone.utc).isoformat()
            demo_conns = [
                ClientConnectionEntry(
                    protocol="TCP",
                    dst_ip="142.250.179.142",
                    dst_port="443",
                    src_port="54122",
                    state="ESTABLISHED",
                    hostname="ams15s41-in-f14.1e100.net",
                    service_label="HTTPS",
                    org_hint="Google / YouTube",
                    bytes_up=18420,
                    bytes_down=412890,
                ),
                ClientConnectionEntry(
                    protocol="UDP",
                    dst_ip="172.64.155.12",
                    dst_port="443",
                    src_port="61042",
                    state="ASSURED",
                    hostname="cloudflare-edge.net",
                    service_label="QUIC / HTTP3",
                    org_hint="Cloudflare",
                    bytes_up=6400,
                    bytes_down=92400,
                ),
            ]
            return ClientLiveDetail(
                mac=mac.upper(),
                ip=ip,
                wifi_interface="eth7 (5 GHz)" if target and target.connection_type == "5GHz" else None,
                wifi_standard="Wi-Fi 6 (802.11ax)" if target and target.connection_type != "wired" else None,
                noise_dbm=-92 if target and target.connection_type != "wired" else None,
                idle_seconds=2,
                rx_total_mb=1428.5,
                tx_total_mb=246.1,
                active_connections=demo_conns,
                events=[
                    ClientEventEntry(timestamp=now_iso, event_type="online", summary="Verbonden op 5GHz"),
                    ClientEventEntry(timestamp=now_iso, event_type="band", summary="Band gewisseld: 2.4GHz → 5GHz"),
                ],
                samples=[
                    ClientSamplePoint(timestamp=now_iso, rssi=-54, link_mbps=866, rx_mbps=12.4, tx_mbps=1.8),
                ],
                destination_history=[
                    ClientDestinationHistory(
                        dst_ip="142.250.179.142",
                        hostname="ams15s41-in-f14.1e100.net",
                        service_label="HTTPS",
                        org_hint="Google / YouTube",
                        protocol="TCP",
                        dst_port="443",
                        first_seen=now_iso,
                        last_seen=now_iso,
                        hit_count=14,
                        bytes_down=412890,
                        bytes_up=18420,
                    )
                ],
                ssh_used=True,
            )

        events, samples, dest_hist = self.history.get_client_history(mac, range_key=range_key)
        if not self.config.ssh_enabled:
            return ClientLiveDetail(
                mac=mac.upper(),
                ip=ip,
                events=events,
                samples=samples,
                destination_history=dest_hist,
                ssh_used=False,
                note="Schakel LAN-only SSH in voor extra Wi-Fi radio-stats, TX/RX bytes, DHCP-lease en actieve sessies.",
            )

        try:
            detail = await self.ssh.get_client_live_details(mac, ip)
            if detail.active_connections:
                has_bytes = any(((e.bytes_down or 0) + (e.bytes_up or 0)) > 0 for e in detail.active_connections)
                self.history.record_destinations(mac, detail.active_connections, accumulate_bytes=not has_bytes)
                events, samples, dest_hist = self.history.get_client_history(mac, range_key=range_key)
            detail.events = events
            detail.samples = samples
            detail.destination_history = dest_hist
            return detail
        except Exception as exc:
            return ClientLiveDetail(
                mac=mac.upper(),
                ip=ip,
                events=events,
                samples=samples,
                destination_history=dest_hist,
                ssh_used=False,
                note=f"SSH-fout ({self.config.router_host}:{self.config.ssh_port}): {exc}",
            )

    async def get_diagnostics(self) -> dict:
        if self.is_demo_mode:
            return {"mode": "demo", "message": "Demo-modus actief"}
        router = await self._ensure_connected()
        wan_raw = await self._fetch_domain(router, "WAN")
        net_raw = await self._fetch_domain(router, "NETWORK")
        clients_raw = await self._fetch_domain(router, "CLIENTS")
        sample_client = None
        if isinstance(clients_raw, dict) and clients_raw:
            k, v = next(iter(clients_raw.items()))
            sample_client = {
                "mac": str(k),
                "type": type(v).__name__,
                "attrs": {a: str(getattr(v, a)) for a in dir(v) if not a.startswith("_") and not callable(getattr(v, a))},
                "connection_attrs": (
                    {
                        a: str(getattr(v.connection, a))
                        for a in dir(v.connection)
                        if not a.startswith("_") and not callable(getattr(v.connection, a))
                    }
                    if hasattr(v, "connection") and v.connection is not None
                    else None
                ),
            }
        return {
            "wan_raw": repr(wan_raw)[:1000],
            "net_raw": repr(net_raw)[:1000],
            "sample_client": sample_client,
        }

    # --- Actions (note: NO duplicate identity=... passed to router.async_set_state!) ---

    async def set_led(self, enabled: bool) -> ActionResponse:
        if self.is_demo_mode:
            self.demo.led_enabled = enabled
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"LEDs {'ingeschakeld' if enabled else 'uitgeschakeld'} (demo)")

        from asusrouter.modules.led import AsusLED

        router = await self._ensure_connected()
        state = AsusLED.ON if enabled else AsusLED.OFF
        await router.async_set_state(state)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"Router LEDs {'aan' if enabled else 'uit'}")

    async def set_wlan(self, wlan_id: str, enabled: bool) -> ActionResponse:
        if self.is_demo_mode:
            for item in self.demo.wlans:
                if item.id == wlan_id:
                    item.enabled = enabled
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"Wi-Fi {wlan_id} {'aan' if enabled else 'uit'} (demo)")

        router = await self._ensure_connected()
        from asusrouter.modules.wlan import AsusWLAN

        # Handle AsusWLAN enum or string ids cleanly
        clean_id = wlan_id.replace("g_", "")
        target = None
        for member in AsusWLAN:
            if str(member.value).lower() == clean_id.lower() or member.name.lower() == clean_id.lower():
                target = member
                break
        await router.async_set_state(AsusWLAN.ON if enabled else AsusWLAN.OFF, id=target) if target is not None else await router.async_set_state(AsusWLAN.ON if enabled else AsusWLAN.OFF, id=clean_id)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"Wi-Fi {wlan_id} bijgewerkt")

    async def set_vpn(self, vpn_id: str, enabled: bool) -> ActionResponse:
        if self.is_demo_mode:
            for item in self.demo.vpns:
                if item.id == vpn_id:
                    item.enabled = enabled
                    item.state = "connected" if enabled else "disconnected"
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"VPN {vpn_id} {'gestart' if enabled else 'gestopt'} (demo)")

        router = await self._ensure_connected()
        prefix, _, unit_str = vpn_id.partition("_")
        unit = int(unit_str or 1)

        if prefix == "ovpnc":
            from asusrouter.modules.openvpn import AsusOVPNClient

            state = AsusOVPNClient.ON if enabled else AsusOVPNClient.OFF
        elif prefix == "ovpns":
            from asusrouter.modules.openvpn import AsusOVPNServer

            state = AsusOVPNServer.ON if enabled else AsusOVPNServer.OFF
        elif prefix == "wgc":
            from asusrouter.modules.wireguard import AsusWireGuardClient

            state = AsusWireGuardClient.ON if enabled else AsusWireGuardClient.OFF
        elif prefix == "wgs":
            from asusrouter.modules.wireguard import AsusWireGuardServer

            state = AsusWireGuardServer.ON if enabled else AsusWireGuardServer.OFF
        else:
            raise ValueError(f"Onbekend VPN-type: {vpn_id}")

        await router.async_set_state(state, id=unit)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"VPN {vpn_id} {'ingeschakeld' if enabled else 'uitgeschakeld'}")

    async def upsert_vpn(self, req: VpnConfigUpsertRequest) -> ActionResponse:
        if self.is_demo_mode:
            vid = req.id or f"{ {'openvpn_client':'ovpnc','openvpn_server':'ovpns','wireguard_client':'wgc','wireguard_server':'wgs'}[req.kind] }_{req.unit or 1}"
            existing = next((v for v in self.demo.vpns if v.id == vid), None)
            if existing:
                existing.enabled = req.enabled
                existing.configured = True
                existing.name = req.description or existing.name
                existing.remote = f"{req.remote}:{req.port or 1194}" if req.remote else existing.remote
                existing.routing_mode = req.routing_mode
                existing.description = req.description or existing.description
            else:
                self.demo.vpns.append(
                    VpnItem(
                        id=vid,
                        unit=req.unit or 2,
                        kind=req.kind,
                        name=req.description or f"{req.kind} {req.unit or 2}",
                        enabled=req.enabled,
                        configured=True,
                        supported=True,
                        state="connected" if req.enabled else "disconnected",
                        remote=f"{req.remote}:{req.port or 1194}" if req.remote else None,
                        protocol=req.protocol,
                        port=req.port,
                        routing_mode=req.routing_mode,
                        can_export_config=req.kind in ("openvpn_server", "wireguard_server"),
                    )
                )
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"VPN {vid} opgeslagen (demo)")

        vid = await self.ssh.upsert_vpn_config(req)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"VPN-configuratie opgeslagen ({vid})")

    async def delete_vpn(self, vpn_id: str) -> ActionResponse:
        if self.is_demo_mode:
            self.demo.vpns = [v for v in self.demo.vpns if v.id != vpn_id]
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"VPN {vpn_id} verwijderd (demo)")

        await self.ssh.delete_vpn_config(vpn_id)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"VPN {vpn_id} gereset en uitgeschakeld")

    async def export_vpn(self, vpn_id: str) -> VpnExportResponse:
        if self.is_demo_mode:
            if vpn_id.startswith("wgs"):
                return VpnExportResponse(
                    id=vpn_id,
                    filename="asus_wireguard_demo.conf",
                    format="conf",
                    content="[Interface]\nPrivateKey = DEMO_PRIVATE_KEY\nAddress = 10.6.0.2/32\nDNS = 192.168.50.189\n\n[Peer]\nPublicKey = DEMO_SERVER_PUB\nAllowedIPs = 0.0.0.0/0, ::/0\nEndpoint = example.asuscomm.com:51820\nPersistentKeepalive = 25\n",
                )
            return VpnExportResponse(
                id=vpn_id,
                filename=f"asus_{vpn_id}_demo.ovpn",
                format="ovpn",
                content="client\ndev tun\nproto udp\nremote example.asuscomm.com 1194\nresolv-retry infinite\nnobind\nauth-user-pass\n",
            )

        snap = self._latest_snapshot
        wan_ip = snap.wan.ddns_host or (snap.wan.wan_ip if snap.wan.wan_ip not in ("—", "") else None) if snap else None
        filename, content, fmt = await self.ssh.export_vpn_config(vpn_id, fallback_wan_ip=wan_ip)
        return VpnExportResponse(id=vpn_id, filename=filename, content=content, format=fmt)  # type: ignore[arg-type]

    async def add_vpn_server_user(self, vpn_id: str, username: str, password: str) -> ActionResponse:
        clean_u = username.strip()
        if not clean_u or not password.strip():
            raise ValueError("Gebruikersnaam en wachtwoord zijn verplicht.")
        if self.is_demo_mode:
            for item in self.demo.vpns:
                if item.id == vpn_id and clean_u not in item.server_users:
                    item.server_users.append(clean_u)
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"VPN-gebruiker '{clean_u}' toegevoegd (demo)")

        await self.ssh.add_vpn_server_user(vpn_id, clean_u, password)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"VPN-gebruiker '{clean_u}' toegevoegd en opgeslagen")

    async def remove_vpn_server_user(self, vpn_id: str, username: str) -> ActionResponse:
        clean_u = username.strip()
        if self.is_demo_mode:
            for item in self.demo.vpns:
                if item.id == vpn_id:
                    item.server_users = [u for u in item.server_users if u != clean_u]
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"VPN-gebruiker '{clean_u}' verwijderd (demo)")

        await self.ssh.remove_vpn_server_user(vpn_id, clean_u)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"VPN-gebruiker '{clean_u}' verwijderd")

    async def set_client_block(self, mac: str, blocked: bool) -> ActionResponse:
        if not MAC_REGEX.match(mac):
            raise ValueError("Ongeldig MAC-adres")

        if self.is_demo_mode:
            for c in self.demo.clients:
                if c.mac.upper() == mac.upper():
                    c.blocked = blocked
            await self.refresh_once()
            return ActionResponse(
                ok=True,
                message=f"Apparaat {mac} {'geblokkeerd' if blocked else 'gedeblokkeerd'} (demo)",
            )

        router = await self._ensure_connected()
        from asusrouter.modules.parental_control import AsusParentalControl, ParentalControlRule, RuleType

        rule = ParentalControlRule(
            mac=mac.upper(),
            name=mac.upper(),
            type=RuleType.BLOCK if blocked else RuleType.DISABLE,
        )
        await router.async_set_state(
            AsusParentalControl.SET if hasattr(AsusParentalControl, "SET") else AsusParentalControl.ADD,
            rule=rule,
        )
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"Internet voor {mac} {'gepauzeerd' if blocked else 'hervat'}")

    async def wake_on_lan(self, mac: str) -> ActionResponse:
        if not MAC_REGEX.match(mac):
            raise ValueError("Ongeldig MAC-adres")
        if self.is_demo_mode:
            return ActionResponse(ok=True, message=f"Magic packet verstuurd naar {mac} (demo)")

        if self.config.ssh_enabled:
            try:
                await self.ssh.wake_on_lan(mac)
                return ActionResponse(ok=True, message=f"Wake-on-LAN verstuurd via router ({mac})")
            except Exception:
                pass

        _send_wol_udp(mac)
        return ActionResponse(ok=True, message=f"Wake-on-LAN magic packet verstuurd naar {mac}")

    async def restart_service(self, service: str) -> ActionResponse:
        if self.is_demo_mode:
            return ActionResponse(ok=True, message=f"Service '{service}' herstart (demo)")

        if self.config.ssh_enabled:
            await self.ssh.restart_service(service)
            return ActionResponse(ok=True, message=f"Merlin service '{service}' herstart via SSH")

        from asusrouter.modules.system import AsusSystem

        router = await self._ensure_connected()
        enum_map = {
            "wireless": getattr(AsusSystem, "RESTART_WIRELESS", None),
            "firewall": getattr(AsusSystem, "RESTART_FIREWALL", None),
            "httpd": getattr(AsusSystem, "RESTART_HTTPD", None),
            "dnsmasq": getattr(AsusSystem, "RESTART_DNSMASQ", None),
            "wan": getattr(AsusSystem, "RESTART_WAN", None),
        }
        target = enum_map.get(service)
        if target is None:
            raise RuntimeError(f"Service '{service}' herstarten vereist SSH.")
        await router.async_set_state(target)
        return ActionResponse(ok=True, message=f"Service '{service}' herstart")

    async def reboot_router(self) -> ActionResponse:
        if self.is_demo_mode:
            return ActionResponse(ok=True, message="Herstart-commando gesimuleerd (demo)")

        from asusrouter.modules.system import AsusSystem

        router = await self._ensure_connected()
        await router.async_set_state(AsusSystem.REBOOT)
        model_label = self._latest_snapshot.system.model if self._latest_snapshot else "Router"
        return ActionResponse(ok=True, message=f"{model_label} wordt nu opnieuw opgestart...")

    # --- Full Router Settings (via LAN-only SSH NVRAM or Demo) ---

    async def update_dhcp_dns(self, req: DhcpDnsUpdateRequest) -> ActionResponse:
        if self.is_demo_mode:
            d = self.demo.settings.dhcp_dns
            d.dhcp_enabled = req.dhcp_enabled
            d.dhcp_start = req.dhcp_start
            d.dhcp_end = req.dhcp_end
            d.dhcp_lease = req.dhcp_lease
            d.lan_domain = req.lan_domain
            d.lan_dns1 = req.lan_dns1
            d.lan_dns2 = req.lan_dns2
            d.wan_dns_auto = req.wan_dns_auto
            d.wan_dns1 = req.wan_dns1
            d.wan_dns2 = req.wan_dns2
            d.dot_enabled = req.dot_enabled
            await self.refresh_once()
            return ActionResponse(ok=True, message="DHCP & DNS instellingen opgeslagen (demo)")

        await self.ssh.update_dhcp_dns(req)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message="DHCP & DNS opgeslagen en dnsmasq herstart")

    async def add_static_lease(self, mac: str, ip: str, name: str) -> ActionResponse:
        if self.is_demo_mode:
            leases = [l for l in self.demo.settings.dhcp_dns.static_leases if l.mac != mac.upper()]
            leases.append(DhcpStaticLease(mac=mac.upper(), ip=ip, name=name))
            self.demo.settings.dhcp_dns.static_leases = leases
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"Statisch IP {ip} gereserveerd (demo)")

        await self.ssh.add_static_lease(mac, ip, name)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"Statisch DHCP IP {ip} opgeslagen")

    async def delete_static_lease(self, mac: str) -> ActionResponse:
        if self.is_demo_mode:
            self.demo.settings.dhcp_dns.static_leases = [
                l for l in self.demo.settings.dhcp_dns.static_leases if l.mac != mac.upper()
            ]
            await self.refresh_once()
            return ActionResponse(ok=True, message="Statische reservering verwijderd (demo)")

        await self.ssh.delete_static_lease(mac)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message="Statische reservering verwijderd")

    async def add_port_forward(self, req: PortForwardAddRequest) -> ActionResponse:
        if self.is_demo_mode:
            self.demo.port_forwards.append(
                PortForwardRule(
                    name=req.name,
                    protocol=req.protocol,
                    external_port=req.external_port,
                    internal_ip=req.internal_ip,
                    internal_port=req.internal_port,
                    enabled=True,
                )
            )
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"Port forward '{req.name}' toegevoegd (demo)")

        await self.ssh.add_port_forward(req)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"Port forward '{req.name}' opgeslagen en firewall herstart")

    async def delete_port_forward(self, index: int) -> ActionResponse:
        if self.is_demo_mode:
            if 0 <= index < len(self.demo.port_forwards):
                self.demo.port_forwards.pop(index)
            await self.refresh_once()
            return ActionResponse(ok=True, message="Port forward verwijderd (demo)")

        await self.ssh.delete_port_forward(index)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message="Port forward verwijderd")

    async def edit_port_forward(self, req: PortForwardEditRequest) -> ActionResponse:
        if self.is_demo_mode:
            if 0 <= req.index < len(self.demo.port_forwards):
                self.demo.port_forwards[req.index] = PortForwardRule(
                    name=req.name,
                    protocol=req.protocol,
                    external_port=req.external_port,
                    internal_ip=req.internal_ip,
                    internal_port=req.internal_port,
                    enabled=True,
                )
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"Port forward '{req.name}' bijgewerkt (demo)")

        await self.ssh.edit_port_forward(req)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"Port forward '{req.name}' bijgewerkt en firewall herstart")

    async def update_security(self, req: SecurityUpdateRequest) -> ActionResponse:
        if self.is_demo_mode:
            s = self.demo.settings.security
            s.firewall_enabled = req.firewall_enabled
            s.dos_protection = req.dos_protection
            s.wan_ping_respond = req.wan_ping_respond
            s.upnp_enabled = req.upnp_enabled
            s.wan_web_access = req.wan_web_access
            s.port_forwarding_enabled = req.port_forwarding_enabled
            await self.refresh_once()
            return ActionResponse(ok=True, message="Firewall & beveiliging bijgewerkt (demo)")

        await self.ssh.update_security(req)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message="Firewall & beveiliging opgeslagen")

    async def set_firewall_logging(self, enabled: bool) -> ActionResponse:
        if self.is_demo_mode:
            self.demo.fw_log_drops = enabled
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"Firewall drop-logging {'ingeschakeld' if enabled else 'uitgeschakeld'} (demo)")

        await self.ssh.set_firewall_logging(enabled)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(
            ok=True,
            message=f"Firewall drop-logging {'ingeschakeld' if enabled else 'uitgeschakeld'}",
        )

    async def set_adguard_protection(self, enabled: bool) -> ActionResponse:
        if self.is_demo_mode:
            self.demo.adguard_protection = enabled
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"AdGuard bescherming {'ingeschakeld' if enabled else 'gepauzeerd'} (demo)")

        summary = await self.adguard.set_protection(enabled)
        self._heavy_cache["adguard_summary"] = summary
        await self.refresh_once(force_heavy=False)
        return ActionResponse(
            ok=True,
            message=f"AdGuard Home ad-blocking {'ingeschakeld' if enabled else 'gepauzeerd'}",
        )

    async def reset_ssh_host_key(self) -> ActionResponse:
        if self.is_demo_mode:
            await self.refresh_once()
            return ActionResponse(ok=True, message="SSH host key vernieuwd (demo)")

        fp = await self.ssh.reset_host_key()
        await self.refresh_once(force_heavy=True)
        return ActionResponse(
            ok=True,
            message=f"Nieuwe router SSH host key geaccepteerd ({fp})",
        )

    async def update_wlan_config(self, req: WlanEditRequest) -> ActionResponse:
        if self.is_demo_mode:
            for w in self.demo.wlans:
                if w.id == req.id:
                    w.ssid = req.ssid
                    if req.password:
                        w.password = req.password
                    w.hidden = req.hidden
                    if req.channel is not None:
                        w.channel = req.channel
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"Wi-Fi '{req.ssid}' bijgewerkt (demo)")

        await self.ssh.update_wlan_config(req.id, req.ssid, req.password, req.hidden, req.channel)
        await self.refresh_once(force_heavy=True)
        if req.channel is not None and req.channel > 0:
            is_5g = "5" in req.id.lower() or "wl1" in req.id.lower() or req.channel >= 36
            await self._recompute_cached_scan_channels(
                ch_2g=None if is_5g else req.channel,
                ch_5g=req.channel if is_5g else None,
            )
        return ActionResponse(ok=True, message=f"Wi-Fi '{req.ssid}' opgeslagen (draadloos herstart)")

    async def update_system_config(self, req: SystemConfigUpdateRequest) -> ActionResponse:
        if self.is_demo_mode:
            self.demo.settings.system_config.hostname = req.hostname
            self.demo.settings.system_config.ntp_server = req.ntp_server
            self.demo.settings.system_config.reboot_schedule_enabled = req.reboot_schedule_enabled
            self.demo.settings.system_config.smart_connect = req.smart_connect
            await self.refresh_once()
            return ActionResponse(ok=True, message="Systeeminstellingen opgeslagen (demo)")

        await self.ssh.update_system_config(req)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message="Systeeminstellingen opgeslagen")

    async def rename_client(self, mac: str, name: str) -> ActionResponse:
        if self.is_demo_mode:
            for c in self.demo.clients:
                if c.mac.upper() == mac.upper():
                    c.name = name
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"Apparaat hernoemd naar {name} (demo)")

        await self.ssh.rename_client(mac, name)
        await self.refresh_once(force_heavy=True)
        return ActionResponse(ok=True, message=f"Apparaatnaam opgeslagen als {name}")

    async def update_vlan_iptv(self, req: VlanIptvUpdateRequest) -> ActionResponse:
        if self.is_demo_mode:
            vi = self.demo.settings.vlan_iptv
            vi.wan_tag_profile = req.wan_tag_profile
            vi.internet_vid = req.internet_vid
            vi.internet_prio = req.internet_prio
            vi.iptv_vid = req.iptv_vid
            vi.iptv_prio = req.iptv_prio
            vi.voip_vid = req.voip_vid
            vi.stb_port = req.stb_port
            if req.wan_proto:
                vi.wan_proto = req.wan_proto
            if req.pppoe_username is not None:
                vi.pppoe_username = req.pppoe_username
            if req.multicast_routing is not None:
                vi.multicast_routing = req.multicast_routing
            if req.igmp_snooping is not None:
                vi.igmp_snooping = req.igmp_snooping
            await self.refresh_once()
            return ActionResponse(ok=True, message="Provider / VLAN / IPTV instellingen opgeslagen (demo)")

        await self.ssh.update_vlan_iptv(req)
        await self.refresh_once(force_heavy=True)
        suffix = " en WAN herstart" if req.restart_wan else ""
        return ActionResponse(ok=True, message=f"Provider / VLAN / IPTV instellingen opgeslagen{suffix}")
