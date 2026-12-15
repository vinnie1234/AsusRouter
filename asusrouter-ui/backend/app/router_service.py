from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
import socket
from typing import Any, Optional

import aiohttp

from .config import AppConfig
from .demo_data import DemoRouterSimulator
from .firmware_service import FirmwareService
from .models import (
    ActionResponse,
    ClientDevice,
    ConnectionInfo,
    FirmwareStatus,
    MeshNode,
    PortForwardRule,
    RouterSnapshot,
    SshStatus,
    SystemMetrics,
    TelemetryPoint,
    VpnItem,
    WanInfo,
    WlanNetwork,
)
from .ssh_service import MAC_REGEX, SshService


logger = logging.getLogger(__name__)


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
        self.force_demo_override: Optional[bool] = None

        self._session: Optional[aiohttp.ClientSession] = None
        self._router: Any = None
        self._identity: Any = None
        self._poll_task: Optional[asyncio.Task] = None
        self._lock = asyncio.Lock()

        self._history: list[TelemetryPoint] = []
        self._latest_snapshot: Optional[RouterSnapshot] = None
        self._last_error: Optional[str] = None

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
        return "Vul je router-wachtwoord in bij App-configuratie voor live RT-AX88U data"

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

    async def _poll_loop(self) -> None:
        while True:
            await asyncio.sleep(self.config.poll_interval_seconds)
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
        await self._router.async_connect()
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
            try:
                return await router.async_get_data(enum_member)
            except Exception:
                continue
        return None

    async def refresh_once(self) -> RouterSnapshot:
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
                return snap

            try:
                router = await self._ensure_connected()
                snap = await self._collect_live_snapshot(router)
                self._last_error = None
                self._latest_snapshot = snap
                return snap
            except Exception as exc:
                self._last_error = str(exc)
                logger.warning("Failed to connect/poll ASUS router: %s", exc)
                await self._disconnect_router()
                return self._build_error_snapshot(str(exc))

    async def _collect_live_snapshot(self, router: Any) -> RouterSnapshot:
        now = datetime.now(timezone.utc)

        (
            cpu_data,
            ram_data,
            temp_data,
            net_data,
            wan_data,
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
            boottime_data,
            fw_data,
            sysinfo_data,
            ssh_result,
        ) = await asyncio.gather(
            self._fetch_domain(router, "CPU"),
            self._fetch_domain(router, "RAM"),
            self._fetch_domain(router, "TEMPERATURE"),
            self._fetch_domain(router, "NETWORK", "TRAFFIC"),
            self._fetch_domain(router, "WAN"),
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
            self._fetch_domain(router, "BOOTTIME"),
            self._fetch_domain(router, "FIRMWARE"),
            self._fetch_domain(router, "SYSINFO", "DEVICEMAP"),
            self.ssh.get_extras(),
        )

        ssh_status, ssh_extras = ssh_result

        # CPU & RAM
        cpu_total = _to_float(_get(cpu_data, "total", "usage", "cpu_total"))
        if isinstance(cpu_data, dict) and "total" in cpu_data and isinstance(cpu_data["total"], dict):
            cpu_total = _to_float(_get(cpu_data["total"], "usage", "total"))
        cpu_cores: list[float] = []
        if isinstance(cpu_data, dict):
            for key, val in cpu_data.items():
                if str(key).lower().startswith("core") or str(key).isdigit():
                    usage = _get(val, "usage", default=val)
                    cpu_cores.append(round(_to_float(usage), 1))

        ram_percent = _to_float(_get(ram_data, "usage", "percent"))
        ram_used = _to_float(_get(ram_data, "used"))
        ram_total = _to_float(_get(ram_data, "total"), 1024.0)
        if ram_total > 100_000:  # bytes/KB normalization
            ram_total = round(ram_total / 1024.0, 1)
            ram_used = round(ram_used / 1024.0, 1)
        if ram_percent == 0 and ram_total > 0 and ram_used > 0:
            ram_percent = round((ram_used / ram_total) * 100.0, 1)

        # Temperatures
        temp_cpu = _to_float(_get(temp_data, "cpu"), None) if _get(temp_data, "cpu") is not None else ssh_extras.get("temp_cpu")
        temp_2g = _to_float(_get(temp_data, "2ghz", "2g"), None) if _get(temp_data, "2ghz", "2g") is not None else ssh_extras.get("temp_2g")
        temp_5g = _to_float(_get(temp_data, "5ghz", "5g"), None) if _get(temp_data, "5ghz", "5g") is not None else ssh_extras.get("temp_5g")

        # WAN & Speeds (bytes/s or bits/s -> Mbps)
        rx_mbps, tx_mbps = self._extract_wan_speeds(net_data, wan_data)
        wan_ip = str(_get(wan_data, "ip", "wan_ip", "ipaddr", default="—"))
        wan_gw = str(_get(wan_data, "gateway", "wan_gateway", default="—"))
        wan_connected = bool(_get(wan_data, "status", "connected", "state", default=wan_ip not in ("—", "0.0.0.0", "")))
        dns_raw = _get(wan_data, "dns", default=[])
        dns_list = [str(x) for x in dns_raw] if isinstance(dns_raw, (list, tuple)) else ([str(dns_raw)] if dns_raw else [])

        # Identity / Firmware / Uptime
        model = str(_get(self._identity, "model", default=self.config.router_model or "RT-AX88U"))
        fw_ver = str(
            _get(fw_data, "current", "version", default=_get(self._identity, "firmware", default="—"))
        )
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

        clients = self._extract_clients(clients_data)
        wlans = self._extract_wlans(wlan_data, gwlan_data, clients)
        vpns = self._extract_vpns(ovpn_c_data, ovpn_s_data, wg_c_data, wg_s_data)
        mesh_nodes = self._extract_mesh(mesh_data, model, fw_ver, clients)
        port_forwards = self._extract_port_forwards(pf_data)

        point = TelemetryPoint(
            timestamp=now.isoformat(),
            rx_mbps=rx_mbps,
            tx_mbps=tx_mbps,
            cpu_percent=round(cpu_total, 1),
            ram_percent=round(ram_percent, 1),
            temp_cpu=temp_cpu,
            temp_2g=temp_2g,
            temp_5g=temp_5g,
            clients_online=sum(1 for c in clients if c.online),
        )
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
                hostname=str(_get(self._identity, "product_id", "model", default=model)),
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
            ),
            wan=WanInfo(
                connected=wan_connected,
                ip=wan_ip,
                gateway=wan_gw,
                dns=dns_list,
                connection_type=str(_get(wan_data, "proto", "type", default="DHCP")),
                rx_mbps=rx_mbps,
                tx_mbps=tx_mbps,
            ),
            telemetry=list(self._history),
            clients=clients,
            wlans=wlans,
            vpns=vpns,
            mesh_nodes=mesh_nodes,
            port_forwards=port_forwards,
            ssh=ssh_status,
        )

    def _extract_wan_speeds(self, net_data: Any, wan_data: Any) -> tuple[float, float]:
        rx_speed = 0.0
        tx_speed = 0.0
        if isinstance(net_data, dict):
            wan_entry = net_data.get("wan") or net_data.get("WAN") or net_data.get("internet") or net_data
            rx_speed = _to_float(_get(wan_entry, "rx_speed", "download", "rx"))
            tx_speed = _to_float(_get(wan_entry, "tx_speed", "upload", "tx"))
        if rx_speed == 0.0 and wan_data is not None:
            rx_speed = _to_float(_get(wan_data, "rx_speed", "download"))
            tx_speed = _to_float(_get(wan_data, "tx_speed", "upload"))
        # Convert bytes/s (typical in asusrouter) -> Mbps
        if rx_speed > 10_000:
            rx_speed = (rx_speed * 8) / 1_000_000
        if tx_speed > 10_000:
            tx_speed = (tx_speed * 8) / 1_000_000
        return round(rx_speed, 2), round(tx_speed, 2)

    def _extract_clients(self, clients_data: Any) -> list[ClientDevice]:
        items: list[ClientDevice] = []
        if not isinstance(clients_data, dict):
            return items
        for mac, raw in clients_data.items():
            conn_raw = str(_get(raw, "connection_type", "type", default="")).lower()
            if "5" in conn_raw:
                ctype = "5GHz"
            elif "6" in conn_raw:
                ctype = "6GHz"
            elif "2" in conn_raw or "wl" in conn_raw:
                ctype = "2.4GHz"
            elif "wired" in conn_raw or "lan" in conn_raw or "eth" in conn_raw:
                ctype = "wired"
            else:
                ctype = "unknown"

            desc = _get(raw, "description")
            conn_info = _get(raw, "connection")
            items.append(
                ClientDevice(
                    mac=str(mac).upper(),
                    name=str(_get(desc, "name", default=_get(raw, "name", "nickName", default=mac))),
                    ip=str(_get(conn_info, "ip_address", default=_get(raw, "ip", "ip_address", default="—"))),
                    connection_type=ctype,
                    node_mac=_get(conn_info, "node", default=_get(raw, "node")),
                    rssi=_to_int(_get(conn_info, "rssi", default=_get(raw, "rssi"))),
                    tx_rate_mbps=_to_float(_get(conn_info, "tx_rate", default=_get(raw, "tx_rate")), None)
                    if _get(conn_info, "tx_rate", default=_get(raw, "tx_rate")) is not None
                    else None,
                    rx_rate_mbps=_to_float(_get(conn_info, "rx_rate", default=_get(raw, "rx_rate")), None)
                    if _get(conn_info, "rx_rate", default=_get(raw, "rx_rate")) is not None
                    else None,
                    online=bool(_get(conn_info, "online", default=_get(raw, "online", default=True))),
                    blocked=bool(_get(raw, "internet_state", default=True) is False),
                    vendor=_get(desc, "vendor", default=_get(raw, "vendor")),
                    guest=bool(_get(conn_info, "guest", default=False)),
                )
            )
        items.sort(key=lambda c: (not c.online, c.name.lower()))
        return items

    def _extract_wlans(
        self, wlan_data: Any, gwlan_data: Any, clients: list[ClientDevice]
    ) -> list[WlanNetwork]:
        items: list[WlanNetwork] = []
        for source, is_guest in ((wlan_data, False), (gwlan_data, True)):
            if not isinstance(source, dict):
                continue
            for key, raw in source.items():
                key_str = str(key).lower()
                band = "5GHz" if "5" in key_str else ("6GHz" if "6" in key_str else "2.4GHz")
                ssid = str(_get(raw, "ssid", default=f"ASUS_{band}"))
                items.append(
                    WlanNetwork(
                        id=f"{'g_' if is_guest else ''}{key_str}",
                        band=band,
                        slot=_to_int(_get(raw, "id", "slot"), 0) or 0,
                        ssid=ssid,
                        enabled=bool(_get(raw, "enabled", "state", "radio", default=True)),
                        is_guest=is_guest,
                        hidden=bool(_get(raw, "closed", "hidden", default=False)),
                        auth_mode=str(_get(raw, "auth_mode_x", "auth_mode", default="WPA2/WPA3-Personal")),
                        password=_get(raw, "wpa_psk", "password"),
                        clients_count=sum(1 for c in clients if c.connection_type == band and c.guest == is_guest),
                        channel=_to_int(_get(raw, "channel")),
                    )
                )
        return items

    def _extract_vpns(
        self, ovpn_c: Any, ovpn_s: Any, wg_c: Any, wg_s: Any
    ) -> list[VpnItem]:
        items: list[VpnItem] = []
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
                state_raw = _get(raw, "state", "status", default=False)
                enabled = bool(state_raw) and str(state_raw).lower() not in {"0", "false", "disconnected", "stopped"}
                items.append(
                    VpnItem(
                        id=f"{prefix}_{unit_int}",
                        unit=unit_int,
                        kind=kind,  # type: ignore[arg-type]
                        name=str(_get(raw, "description", "name", default=f"{label} {unit_int}")),
                        enabled=enabled,
                        state=str(state_raw),
                        ip=_get(raw, "ip", "local_ip", "address"),
                        remote=_get(raw, "remote", "server_address"),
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
                nodes.append(
                    MeshNode(
                        mac=mac_up,
                        name=str(_get(raw, "alias", "name", default=model if is_main else f"Node {mac_up[-5:]}")),
                        model=str(_get(raw, "model", default=model)),
                        ip=str(_get(raw, "ip", default=self.config.router_host if is_main else "—")),
                        firmware=str(_get(raw, "firmware", default=fw_ver)),
                        is_main=is_main,
                        online=bool(_get(raw, "online", default=True)),
                        backhaul_type=str(_get(raw, "type", "backhaul", default="Root WAN" if is_main else "AiMesh")),
                        rssi=_to_int(_get(raw, "rssi")),
                        clients_count=sum(1 for c in clients if (c.node_mac or "").upper() == mac_up),
                    )
                )
        if not nodes:
            nodes.append(
                MeshNode(
                    mac="ROUTER-MAIN",
                    name="Hoofdrouter",
                    model=model,
                    ip=self.config.router_host,
                    firmware=fw_ver,
                    is_main=True,
                    online=True,
                    backhaul_type="Root WAN",
                    clients_count=len(clients),
                )
            )
        return nodes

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
            system=SystemMetrics(model=self.config.router_model or "RT-AX88U"),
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
        return await self.firmware.check(
            model=self.config.router_model or snap.system.model,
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

    async def set_led(self, enabled: bool) -> ActionResponse:
        if self.is_demo_mode:
            self.demo.led_enabled = enabled
            await self.refresh_once()
            return ActionResponse(ok=True, message=f"LEDs {'ingeschakeld' if enabled else 'uitgeschakeld'} (demo)")

        from asusrouter.modules.led import AsusLED

        router = await self._ensure_connected()
        state = AsusLED.ON if enabled else AsusLED.OFF
        await router.async_set_state(state, identity=self._identity)
        await self.refresh_once()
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

        state = AsusWLAN.ON if enabled else AsusWLAN.OFF
        await router.async_set_state(state, id=wlan_id.replace("g_", ""), identity=self._identity)
        await self.refresh_once()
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

        await router.async_set_state(state, id=unit, identity=self._identity)
        await self.refresh_once()
        return ActionResponse(ok=True, message=f"VPN {vpn_id} {'ingeschakeld' if enabled else 'uitgeschakeld'}")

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
            identity=self._identity,
        )
        await self.refresh_once()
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
            raise RuntimeError(f"Service '{service}' herstarten vereist SSH of ondersteuning in asusrouter.")
        await router.async_set_state(target, identity=self._identity)
        return ActionResponse(ok=True, message=f"Service '{service}' herstart")

    async def reboot_router(self) -> ActionResponse:
        if self.is_demo_mode:
            return ActionResponse(ok=True, message="Herstart-commando gesimuleerd (demo)")

        from asusrouter.modules.system import AsusSystem

        router = await self._ensure_connected()
        await router.async_set_state(AsusSystem.REBOOT, identity=self._identity)
        return ActionResponse(ok=True, message="RT-AX88U wordt nu opnieuw opgestart...")
