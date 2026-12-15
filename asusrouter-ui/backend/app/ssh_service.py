from __future__ import annotations

import asyncio
import hashlib
import ipaddress
import logging
from pathlib import Path
import re
import shlex
from typing import Optional
import warnings

try:
    from cryptography.utils import CryptographyDeprecationWarning

    warnings.filterwarnings("ignore", category=CryptographyDeprecationWarning, module=r"asyncssh\..*")
except Exception:
    pass

import asyncssh

logger = logging.getLogger(__name__)

from .config import AppConfig
from .models import (
    ClientConnectionEntry,
    ClientLiveDetail,
    DhcpDnsSettings,
    DhcpDnsUpdateRequest,
    DhcpStaticLease,
    PortForwardAddRequest,
    PortForwardRule,
    RouterSettingsBundle,
    SecuritySettings,
    SecurityUpdateRequest,
    SshStatus,
    StorageVolume,
    SystemConfigSettings,
    SystemConfigUpdateRequest,
    VpnDirectorRule,
)


MAC_REGEX = re.compile(r"^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$")
PORT_SPEC_REGEX = re.compile(r"^\d{1,5}(:\d{1,5})?$")
ALLOWED_SERVICES = {"wireless", "firewall", "httpd", "dnsmasq", "wan"}
KNOWN_HOST_PATH = Path("/data/ssh_known_host.pub")


def _normalize_private_key(raw: str) -> str:
    text = raw.strip()
    if "\\n" in text and "\n" not in text:
        text = text.replace("\\n", "\n")
    return text + "\n"


def _fingerprint(key: asyncssh.SSHKey) -> str:
    raw = key.encode_ssh_public()
    raw_bytes = raw.encode("utf-8") if isinstance(raw, str) else raw
    digest = hashlib.sha256(raw_bytes).hexdigest()[:24]
    return f"SHA256:{digest}"


def _clean_nvram_text(val: str, max_len: int = 64) -> str:
    cleaned = re.sub(r"[<>\"'`\r\n\t]", "", val.strip())
    return cleaned[:max_len]


def _validate_ip(val: str, allow_empty: bool = False) -> str:
    s = val.strip()
    if not s and allow_empty:
        return ""
    ipaddress.IPv4Address(s)
    return s


class SshService:
    """Optional LAN-only SSH helper for Asuswrt-Merlin extras & full NVRAM settings."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self._last_fingerprint: Optional[str] = None
        self._last_error: Optional[str] = None

    def _connect_kwargs(self) -> dict:
        kwargs: dict = {
            "host": self.config.router_host,
            "port": self.config.ssh_port,
            "username": self.config.ssh_username or self.config.router_username,
            "known_hosts": None,
            "agent_path": None,
            "connect_timeout": 6,
        }
        if self.config.ssh_private_key.strip():
            key_str = _normalize_private_key(self.config.ssh_private_key)
            kwargs["client_keys"] = [asyncssh.import_private_key(key_str)]
        else:
            pwd = self.config.ssh_password or self.config.router_password
            if pwd:
                kwargs["password"] = pwd
                kwargs["preferred_auth"] = ["password", "keyboard-interactive"]
        return kwargs

    async def _run_command(self, command: str, timeout: int = 10) -> str:
        if not self.config.ssh_enabled:
            raise RuntimeError("SSH is uitgeschakeld in de App-configuratie.")

        kwargs = self._connect_kwargs()
        async with asyncssh.connect(**kwargs) as conn:
            server_key = conn.get_server_host_key()
            if server_key is not None:
                fp = _fingerprint(server_key)
                self._last_fingerprint = fp
                self._pin_host_key_tofu(server_key)

            result = await asyncio.wait_for(conn.run(command, check=False), timeout=timeout)
            self._last_error = None
            return (result.stdout or "").strip()

    def _pin_host_key_tofu(self, server_key: asyncssh.SSHKey) -> None:
        try:
            if not KNOWN_HOST_PATH.parent.exists():
                return
            raw_pub = server_key.export_public_key()
            pub = (raw_pub.decode("utf-8") if isinstance(raw_pub, bytes) else raw_pub).strip()
            if KNOWN_HOST_PATH.exists():
                pinned = KNOWN_HOST_PATH.read_text(encoding="utf-8").strip()
                if pinned and pinned != pub:
                    raise RuntimeError(
                        "Router SSH host key gewijzigd! Controleer je LAN-router voordat je doorgaat."
                    )
            else:
                KNOWN_HOST_PATH.write_text(pub + "\n", encoding="utf-8")
        except PermissionError:
            pass

    async def get_extras(self) -> tuple[SshStatus, dict]:
        if not self.config.ssh_enabled:
            return SshStatus(enabled=False, connected=False), {}

        cmd = (
            "echo '===ENTWARE==='; [ -d /opt/bin ] && echo 1 || echo 0; "
            "echo '===EXTENDNO==='; nvram get extendno 2>/dev/null; "
            "echo '===VPNDIR==='; cat /jffs/openvpn/vpndirector_rulelist 2>/dev/null || nvram get vpndirector_rulelist 2>/dev/null; "
            "echo '===TEMPS==='; "
            "cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null; "
            "wl -i eth6 phy_tempsense 2>/dev/null; "
            "wl -i eth7 phy_tempsense 2>/dev/null; "
            "echo '===NVRAM==='; "
            "for k in dhcp_enable_x dhcp_start dhcp_end dhcp_lease lan_ipaddr lan_netmask lan_domain "
            "dhcp_dns1_x dhcp_dns2_x wan_dnsenable_x wan_dns1_x wan_dns2_x dnspriv_enable "
            "dhcp_staticlist vts_enable_x vts_rulelist fw_enable_x fw_dos_x misc_ping_x "
            "upnp_enable misc_http_x ddns_enable_x ddns_hostname_x computer_name ntp_server0 "
            "reboot_schedule_enable smart_connect_x; do "
            "echo \"$k=$(nvram get $k 2>/dev/null)\"; done; "
            "echo '===DF==='; df -h /jffs /tmp /mnt/* 2>/dev/null | tail -n +2"
        )
        try:
            output = await self._run_command(cmd)
            parsed = self._parse_extras(output)
            status = SshStatus(
                enabled=True,
                connected=True,
                entware_installed=parsed.get("entware", False),
                host_fingerprint=self._last_fingerprint,
                vpn_director_rules=parsed.get("vpn_director_rules", []),
            )
            return status, parsed
        except Exception as exc:
            self._last_error = str(exc)
            logger.warning(
                "SSH connection to %s:%s (user=%s) failed: %s",
                self.config.router_host,
                self.config.ssh_port,
                self.config.ssh_username or self.config.router_username,
                exc,
            )
            return (
                SshStatus(
                    enabled=True,
                    connected=False,
                    host_fingerprint=self._last_fingerprint,
                    error=str(exc),
                ),
                {},
            )

    def _parse_extras(self, raw: str) -> dict:
        sections: dict[str, list[str]] = {}
        current = None
        for line in raw.splitlines():
            if line.startswith("===") and line.endswith("==="):
                current = line.strip("=")
                sections[current] = []
            elif current:
                sections[current].append(line.strip())

        entware = any(x == "1" for x in sections.get("ENTWARE", []))
        extendno = next((x for x in sections.get("EXTENDNO", []) if x), "")

        rules: list[VpnDirectorRule] = []
        vpndir_raw = "".join(sections.get("VPNDIR", []))
        for entry in vpndir_raw.split("<"):
            if not entry.strip():
                continue
            parts = entry.split(">")
            if len(parts) >= 5:
                rules.append(
                    VpnDirectorRule(
                        enabled=parts[0] == "1",
                        description=parts[1] or "Regel",
                        local_ip=parts[2] or "*",
                        remote_ip=parts[3] or "*",
                        iface=parts[4] or "WAN",
                    )
                )

        nvram: dict[str, str] = {}
        for line in sections.get("NVRAM", []):
            if "=" in line:
                k, _, v = line.partition("=")
                nvram[k.strip()] = v.strip()

        settings = self._build_settings_bundle(nvram, sections.get("DF", []))
        port_forwards = self._parse_vts_rulelist(
            nvram.get("vts_rulelist", ""),
            enabled=nvram.get("vts_enable_x", "1") == "1",
        )
        temps = self._parse_temps(sections.get("TEMPS", []))
        return {
            "entware": entware,
            "extendno": extendno,
            "vpn_director_rules": rules,
            "settings": settings,
            "port_forwards": port_forwards,
            **temps,
        }

    def _build_settings_bundle(self, nv: dict[str, str], df_lines: list[str]) -> RouterSettingsBundle:
        static_leases: list[DhcpStaticLease] = []
        for item in nv.get("dhcp_staticlist", "").split("<"):
            if not item.strip():
                continue
            parts = item.split(">")
            if len(parts) >= 2 and parts[0]:
                static_leases.append(
                    DhcpStaticLease(
                        mac=parts[0].upper(),
                        ip=parts[1],
                        name=parts[2] if len(parts) > 2 else "",
                    )
                )

        storage: list[StorageVolume] = []
        seen_mounts: set[str] = set()
        for line in df_lines:
            cols = line.split()
            if len(cols) >= 6:
                mount = cols[5]
                if mount in seen_mounts:
                    continue
                seen_mounts.add(mount)
                storage.append(
                    StorageVolume(
                        filesystem=cols[0],
                        size=cols[1],
                        used=cols[2],
                        available=cols[3],
                        use_percent=cols[4],
                        mount=mount,
                    )
                )

        try:
            lease_int = int(nv.get("dhcp_lease") or 86400)
        except ValueError:
            lease_int = 86400

        return RouterSettingsBundle(
            loaded_via_ssh=True,
            dhcp_dns=DhcpDnsSettings(
                dhcp_enabled=nv.get("dhcp_enable_x", "1") == "1",
                dhcp_start=nv.get("dhcp_start", "192.168.50.2"),
                dhcp_end=nv.get("dhcp_end", "192.168.50.254"),
                dhcp_lease=lease_int,
                lan_ip=nv.get("lan_ipaddr", self.config.router_host),
                lan_netmask=nv.get("lan_netmask", "255.255.255.0"),
                lan_domain=nv.get("lan_domain", ""),
                lan_dns1=nv.get("dhcp_dns1_x", ""),
                lan_dns2=nv.get("dhcp_dns2_x", ""),
                wan_dns_auto=nv.get("wan_dnsenable_x", "1") == "1",
                wan_dns1=nv.get("wan_dns1_x", ""),
                wan_dns2=nv.get("wan_dns2_x", ""),
                dot_enabled=nv.get("dnspriv_enable", "0") == "1",
                static_leases=static_leases,
            ),
            security=SecuritySettings(
                firewall_enabled=nv.get("fw_enable_x", "1") == "1",
                dos_protection=nv.get("fw_dos_x", "0") == "1",
                wan_ping_respond=nv.get("misc_ping_x", "0") == "1",
                upnp_enabled=nv.get("upnp_enable", "0") == "1",
                wan_web_access=nv.get("misc_http_x", "0") == "1",
                ddns_enabled=nv.get("ddns_enable_x", "0") == "1",
                ddns_hostname=nv.get("ddns_hostname_x", ""),
                port_forwarding_enabled=nv.get("vts_enable_x", "0") == "1",
            ),
            system_config=SystemConfigSettings(
                hostname=nv.get("computer_name", "RT-AX88U"),
                ntp_server=nv.get("ntp_server0", "pool.ntp.org"),
                reboot_schedule_enabled=nv.get("reboot_schedule_enable", "0") == "1",
                smart_connect=nv.get("smart_connect_x", "0") == "1",
            ),
            storage=storage,
        )

    @staticmethod
    def _parse_vts_rulelist(raw: str, enabled: bool) -> list[PortForwardRule]:
        rules: list[PortForwardRule] = []
        for entry in raw.split("<"):
            if not entry.strip():
                continue
            parts = entry.split(">")
            if len(parts) >= 5:
                rules.append(
                    PortForwardRule(
                        name=parts[0] or "Regel",
                        external_port=parts[1],
                        internal_ip=parts[2],
                        internal_port=parts[3] or parts[1],
                        protocol=parts[4] or "TCP",
                        enabled=enabled,
                    )
                )
        return rules

    @staticmethod
    def _parse_temps(lines: list[str]) -> dict:
        result: dict[str, float] = {}
        if not lines:
            return result
        try:
            raw_cpu = float(lines[0])
            result["temp_cpu"] = round(raw_cpu / 1000.0 if raw_cpu > 200 else raw_cpu, 1)
        except (ValueError, IndexError):
            pass

        wl_vals: list[float] = []
        for line in lines[1:]:
            m = re.match(r"^(\d+)", line)
            if m:
                raw_wl = int(m.group(1))
                wl_vals.append(round(raw_wl / 2.0 + 20.0, 1))
        if len(wl_vals) >= 1:
            result["temp_2g"] = wl_vals[0]
        if len(wl_vals) >= 2:
            result["temp_5g"] = wl_vals[1]
        return result

    async def _nvram_apply(self, pairs: dict[str, str], restart_services: list[str]) -> None:
        cmds = [f"nvram set {k}={shlex.quote(v)}" for k, v in pairs.items()]
        cmds.append("nvram commit")
        for svc in restart_services:
            if svc in ALLOWED_SERVICES:
                cmds.append(f"service restart_{svc}")
        await self._run_command(" && ".join(cmds), timeout=15)

    async def update_dhcp_dns(self, req: DhcpDnsUpdateRequest) -> None:
        pairs = {
            "dhcp_enable_x": "1" if req.dhcp_enabled else "0",
            "dhcp_start": _validate_ip(req.dhcp_start),
            "dhcp_end": _validate_ip(req.dhcp_end),
            "dhcp_lease": str(req.dhcp_lease),
            "lan_domain": _clean_nvram_text(req.lan_domain, 64),
            "dhcp_dns1_x": _validate_ip(req.lan_dns1, allow_empty=True),
            "dhcp_dns2_x": _validate_ip(req.lan_dns2, allow_empty=True),
            "wan_dnsenable_x": "1" if req.wan_dns_auto else "0",
            "wan_dns1_x": _validate_ip(req.wan_dns1, allow_empty=True),
            "wan_dns2_x": _validate_ip(req.wan_dns2, allow_empty=True),
            "dnspriv_enable": "1" if req.dot_enabled else "0",
        }
        await self._nvram_apply(pairs, ["dnsmasq"])

    async def add_static_lease(self, mac: str, ip: str, name: str) -> None:
        if not MAC_REGEX.match(mac):
            raise ValueError("Ongeldig MAC-adres")
        ip_clean = _validate_ip(ip)
        mac_up = mac.upper()
        name_clean = _clean_nvram_text(name, 32)
        current = await self._run_command("nvram get dhcp_staticlist 2>/dev/null")
        entries = [e for e in current.split("<") if e.strip() and not e.upper().startswith(mac_up + ">")]
        entries.append(f"{mac_up}>{ip_clean}>{name_clean}")
        new_val = "".join(f"<{e}" for e in entries)
        await self._nvram_apply({"dhcp_staticlist": new_val}, ["dnsmasq"])

    async def delete_static_lease(self, mac: str) -> None:
        if not MAC_REGEX.match(mac):
            raise ValueError("Ongeldig MAC-adres")
        mac_up = mac.upper()
        current = await self._run_command("nvram get dhcp_staticlist 2>/dev/null")
        entries = [e for e in current.split("<") if e.strip() and not e.upper().startswith(mac_up + ">")]
        new_val = "".join(f"<{e}" for e in entries)
        await self._nvram_apply({"dhcp_staticlist": new_val}, ["dnsmasq"])

    async def add_port_forward(self, req: PortForwardAddRequest) -> None:
        if not PORT_SPEC_REGEX.match(req.external_port.strip()) or not PORT_SPEC_REGEX.match(req.internal_port.strip()):
            raise ValueError("Ongeldige poort (gebruik bijv. 80 of 8000:8010)")
        ip_clean = _validate_ip(req.internal_ip)
        name_clean = _clean_nvram_text(req.name, 32) or "Rule"
        current = await self._run_command("nvram get vts_rulelist 2>/dev/null")
        entries = [e for e in current.split("<") if e.strip()]
        entries.append(f"{name_clean}>{req.external_port.strip()}>{ip_clean}>{req.internal_port.strip()}>{req.protocol}>")
        new_val = "".join(f"<{e}" for e in entries)
        await self._nvram_apply({"vts_enable_x": "1", "vts_rulelist": new_val}, ["firewall"])

    async def delete_port_forward(self, index: int) -> None:
        current = await self._run_command("nvram get vts_rulelist 2>/dev/null")
        entries = [e for e in current.split("<") if e.strip()]
        if index < 0 or index >= len(entries):
            raise ValueError("Port-forwarding regel niet gevonden")
        entries.pop(index)
        new_val = "".join(f"<{e}" for e in entries)
        await self._nvram_apply({"vts_rulelist": new_val}, ["firewall"])

    async def update_security(self, req: SecurityUpdateRequest) -> None:
        pairs = {
            "fw_enable_x": "1" if req.firewall_enabled else "0",
            "fw_dos_x": "1" if req.dos_protection else "0",
            "misc_ping_x": "1" if req.wan_ping_respond else "0",
            "upnp_enable": "1" if req.upnp_enabled else "0",
            "misc_http_x": "1" if req.wan_web_access else "0",
            "vts_enable_x": "1" if req.port_forwarding_enabled else "0",
        }
        await self._nvram_apply(pairs, ["firewall"])

    async def update_wlan_config(
        self, wlan_id: str, ssid: str, password: str | None, hidden: bool, channel: int | None
    ) -> None:
        # Map wlan_id (e.g. '2g_0', '5g_0', 'g_2g_1', 'wl0', 'wl1') to nvram prefix
        low = wlan_id.lower()
        is_5g = "5" in low or "wl1" in low or "ac" in low or "ax5" in low
        base = "wl1" if is_5g else "wl0"
        m = re.search(r"(\d+)$", low)
        slot = int(m.group(1)) if m else 0
        prefix = f"{base}.{slot}" if ("g_" in low or slot > 0) else base

        pairs = {
            f"{prefix}_ssid": _clean_nvram_text(ssid, 32),
            f"{prefix}_closed": "1" if hidden else "0",
        }
        if password is not None and password.strip():
            pairs[f"{prefix}_wpa_psk"] = _clean_nvram_text(password, 63)
        if channel is not None and prefix in ("wl0", "wl1"):
            pairs[f"{prefix}_channel"] = str(max(0, int(channel)))

        await self._nvram_apply(pairs, ["wireless"])

    async def update_system_config(self, req: SystemConfigUpdateRequest) -> None:
        pairs = {
            "computer_name": _clean_nvram_text(req.hostname, 32) or "RT-AX88U",
            "ntp_server0": _clean_nvram_text(req.ntp_server, 64) or "pool.ntp.org",
            "reboot_schedule_enable": "1" if req.reboot_schedule_enabled else "0",
            "smart_connect_x": "1" if req.smart_connect else "0",
        }
        await self._nvram_apply(pairs, ["wireless"])

    async def rename_client(self, mac: str, name: str) -> None:
        if not MAC_REGEX.match(mac):
            raise ValueError("Ongeldig MAC-adres")
        mac_up = mac.upper()
        clean_name = _clean_nvram_text(name, 32)
        if not clean_name:
            raise ValueError("Naam mag niet leeg zijn")
        current = await self._run_command("nvram get custom_clientlist 2>/dev/null")
        entries = [e for e in current.split("<") if e.strip() and mac_up not in e.upper()]
        entries.append(f"{clean_name}>{mac_up}>0>0>>")
        new_val = "".join(f"<{e}" for e in entries)
        await self._nvram_apply({"custom_clientlist": new_val}, [])

    async def get_syslog(self, lines: int = 120) -> list[str]:
        safe_lines = max(10, min(500, int(lines)))
        output = await self._run_command(f"tail -n {safe_lines} /tmp/syslog.log 2>/dev/null || true")
        return [line for line in output.splitlines() if line.strip()]

    async def get_client_live_details(self, mac: str, ip: str) -> ClientLiveDetail:
        if not MAC_REGEX.match(mac):
            raise ValueError("Ongeldig MAC-adres")
        mac_up = mac.upper()
        ip_clean = _validate_ip(ip, allow_empty=True) if ip and ip != "—" else ""

        cmd_parts = [
            f"echo '===WL6==='; wl -i eth6 sta_info {mac_up} 2>/dev/null || true",
            f"echo '===WL7==='; wl -i eth7 sta_info {mac_up} 2>/dev/null || true",
            f"echo '===LEASE==='; grep -i {shlex.quote(mac_up)} /var/lib/misc/dnsmasq.leases 2>/dev/null | head -n 1 || true",
        ]
        if ip_clean:
            cmd_parts.append(
                f"echo '===CONNTRACK==='; grep -F {shlex.quote('src=' + ip_clean + ' ')} /proc/net/nf_conntrack 2>/dev/null | head -n 25 || true"
            )
        output = await self._run_command("; ".join(cmd_parts), timeout=6)
        return self._parse_client_live(mac_up, ip_clean or "—", output)

    def _parse_client_live(self, mac: str, ip: str, raw: str) -> ClientLiveDetail:
        sections: dict[str, list[str]] = {}
        current = None
        for line in raw.splitlines():
            if line.startswith("===") and line.endswith("==="):
                current = line.strip("=")
                sections[current] = []
            elif current:
                sections[current].append(line.strip())

        wl_iface: str | None = None
        wl_lines: list[str] = []
        if any("rx data" in l.lower() or "tx data" in l.lower() or "rateset" in l.lower() for l in sections.get("WL7", [])):
            wl_iface = "eth7 (5 GHz)"
            wl_lines = sections["WL7"]
        elif any("rx data" in l.lower() or "tx data" in l.lower() or "rateset" in l.lower() for l in sections.get("WL6", [])):
            wl_iface = "eth6 (2.4 GHz)"
            wl_lines = sections["WL6"]

        wl_text = "\n".join(wl_lines)
        wifi_std: str | None = None
        if "HE" in wl_text:
            wifi_std = "Wi-Fi 6 (802.11ax)"
        elif "VHT" in wl_text:
            wifi_std = "Wi-Fi 5 (802.11ac)"
        elif "HT" in wl_text:
            wifi_std = "Wi-Fi 4 (802.11n)"

        idle_sec: int | None = None
        m_idle = re.search(r"idle\s+(\d+)\s+seconds", wl_text, re.IGNORECASE)
        if m_idle:
            idle_sec = int(m_idle.group(1))

        rx_mb: float | None = None
        tx_mb: float | None = None
        m_rx = re.search(r"rx data bytes:\s*(\d+)", wl_text, re.IGNORECASE)
        m_tx = re.search(r"tx data bytes:\s*(\d+)", wl_text, re.IGNORECASE)
        if m_rx:
            rx_mb = round(int(m_rx.group(1)) / (1024 * 1024), 2)
        if m_tx:
            tx_mb = round(int(m_tx.group(1)) / (1024 * 1024), 2)

        noise_dbm: int | None = None
        m_noise = re.search(r"noise\s+(-?\d+)", wl_text, re.IGNORECASE)
        if m_noise:
            noise_dbm = int(m_noise.group(1))

        dhcp_exp: str | None = None
        lease_line = next((l for l in sections.get("LEASE", []) if l), "")
        if lease_line:
            cols = lease_line.split()
            if cols and cols[0].isdigit():
                from datetime import datetime, timezone

                ts = int(cols[0])
                if ts > 0:
                    dhcp_exp = datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()

        conns: list[ClientConnectionEntry] = []
        for line in sections.get("CONNTRACK", []):
            proto_m = re.search(r"\b(tcp|udp|icmp)\b", line, re.IGNORECASE)
            dst_m = re.search(r"\bdst=([0-9.]+)", line)
            dport_m = re.search(r"\bdport=(\d+)", line)
            state_m = re.search(r"\b(ESTABLISHED|SYN_SENT|TIME_WAIT|CLOSE_WAIT|ASSURED)\b", line)
            if dst_m:
                conns.append(
                    ClientConnectionEntry(
                        protocol=(proto_m.group(1).upper() if proto_m else "IP"),
                        dst_ip=dst_m.group(1),
                        dst_port=(dport_m.group(1) if dport_m else "—"),
                        state=(state_m.group(1) if state_m else ""),
                    )
                )

        return ClientLiveDetail(
            mac=mac,
            ip=ip,
            dhcp_expires=dhcp_exp,
            wifi_interface=wl_iface,
            wifi_standard=wifi_std,
            noise_dbm=noise_dbm,
            idle_seconds=idle_sec,
            rx_total_mb=rx_mb,
            tx_total_mb=tx_mb,
            active_connections=conns,
            ssh_used=True,
        )

    async def wake_on_lan(self, mac: str) -> None:
        if not MAC_REGEX.match(mac):
            raise ValueError(f"Invalid MAC address: {mac}")
        await self._run_command(f"ether-wake -i br0 {mac}")

    async def restart_service(self, service: str) -> None:
        if service not in ALLOWED_SERVICES:
            raise ValueError(f"Service not allowed: {service}")
        await self._run_command(f"service restart_{service}")
