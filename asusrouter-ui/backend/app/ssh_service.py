from __future__ import annotations

import asyncio
import base64
from datetime import datetime, timedelta, timezone
import hashlib
import ipaddress
import logging
from pathlib import Path
import re
import shlex
import socket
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
    AddonsUsbInfo,
    AiProtectionEvent,
    AiProtectionInfo,
    BridgeInfo,
    ChannelUsageBucket,
    ClientConnectionEntry,
    ClientLiveDetail,
    DhcpDnsSettings,
    DhcpDnsUpdateRequest,
    DhcpStaticLease,
    FirewallAttackEvent,
    KernelStats,
    PortForwardAddRequest,
    PortForwardEditRequest,
    PortForwardRule,
    RadioStatus,
    RouteEntry,
    RouterSettingsBundle,
    SecurityOverview,
    SecuritySettings,
    SecurityUpdateRequest,
    SshStatus,
    StorageVolume,
    SwitchPortInfo,
    SystemConfigSettings,
    SystemConfigUpdateRequest,
    TrafficAppEntry,
    TrafficOverview,
    VlanInterfaceInfo,
    VlanIptvSettings,
    VlanIptvUpdateRequest,
    VpnConfigUpsertRequest,
    VpnDirectorRule,
    WifiNeighborNetwork,
    WifiScanResponse,
)


MAC_REGEX = re.compile(r"^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$")
PORT_SPEC_REGEX = re.compile(r"^\d{1,5}(?:[:\-]\d{1,5})?(?:,\d{1,5}(?:[:\-]\d{1,5})?)*$")
ALLOWED_SERVICES = {"wireless", "firewall", "httpd", "dnsmasq", "wan"}
KNOWN_HOST_PATH = Path("/data/ssh_known_host.pub")

PORT_LABELS: dict[tuple[str, str], str] = {
    ("UDP", "443"): "QUIC / HTTP3",
    ("TCP", "443"): "HTTPS",
    ("TCP", "80"): "HTTP",
    ("TCP", "8080"): "HTTP Alt",
    ("TCP", "8443"): "HTTPS Alt",
    ("UDP", "53"): "DNS",
    ("TCP", "53"): "DNS",
    ("TCP", "853"): "DNS-over-TLS",
    ("UDP", "123"): "NTP Tijd",
    ("TCP", "22"): "SSH",
    ("TCP", "51111"): "SSH",
    ("UDP", "51820"): "WireGuard",
    ("UDP", "1194"): "OpenVPN",
    ("TCP", "1194"): "OpenVPN",
    ("UDP", "3478"): "STUN / Video-call",
    ("UDP", "19302"): "Google Meet / WebRTC",
    ("TCP", "5228"): "Google Push (FCM)",
    ("TCP", "5223"): "Apple Push (APNs)",
    ("TCP", "1883"): "MQTT",
    ("TCP", "8883"): "MQTT TLS",
    ("TCP", "445"): "SMB Bestandsdeling",
    ("TCP", "32400"): "Plex Media",
    ("TCP", "8123"): "Home Assistant",
    ("TCP", "993"): "IMAPS Mail",
    ("TCP", "587"): "SMTP Mail",
    ("TCP", "465"): "SMTPS Mail",
}

WELL_KNOWN_IPS: dict[str, tuple[str, str]] = {
    "1.1.1.1": ("one.one.one.one", "Cloudflare"),
    "1.0.0.1": ("one.one.one.one", "Cloudflare"),
    "8.8.8.8": ("dns.google", "Google"),
    "8.8.4.4": ("dns.google", "Google"),
    "9.9.9.9": ("dns.quad9.net", "Quad9"),
    "149.112.112.112": ("dns.quad9.net", "Quad9"),
}


def _infer_service_and_org(proto: str, port: str, hostname: str | None, dst_ip: str) -> tuple[str | None, str | None]:
    service = PORT_LABELS.get((proto.upper(), port)) or PORT_LABELS.get(("TCP", port)) or PORT_LABELS.get(("UDP", port))
    org: str | None = None

    if dst_ip in WELL_KNOWN_IPS:
        _, org = WELL_KNOWN_IPS[dst_ip]

    if hostname:
        h = hostname.lower()
        org_rules = [
            (("1e100.net", "google", "youtube", "gstatic", "ggpht"), "Google / YouTube"),
            (("cloudflare", "workers.dev"), "Cloudflare"),
            (("aaplimg", "apple", "icloud", "akadns"), "Apple"),
            (("amazonaws", "awsglobalconfig"), "Amazon AWS"),
            (("cloudfront",), "Amazon CloudFront"),
            (("microsoft", "azure", "msedge", "msn.com", "live.com", "office"), "Microsoft"),
            (("fbcdn", "facebook", "instagram", "whatsapp", "tfbnw"), "Meta"),
            (("netflix", "nflx"), "Netflix"),
            (("spotify",), "Spotify"),
            (("fastly",), "Fastly CDN"),
            (("akamai",), "Akamai CDN"),
            (("discord",), "Discord"),
            (("github",), "GitHub"),
            (("home-assistant", "nabucasa"), "Home Assistant"),
        ]
        for needles, label in org_rules:
            if any(n in h for n in needles):
                org = label
                break

    if org is None:
        if dst_ip.startswith(("192.168.", "10.", "172.16.", "172.17.", "172.18.")):
            org = "Lokaal LAN"
        elif dst_ip.startswith(("104.16.", "104.17.", "104.18.", "172.64.", "172.67.")):
            org = "Cloudflare"

    return service, org


def _to_int(val: object, default: int | None = None) -> int | None:
    if val is None:
        return default
    s = str(val).strip()
    if not s:
        return default
    try:
        return int(float(s))
    except (TypeError, ValueError):
        return default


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
        self._rdns_cache: dict[str, Optional[str]] = {}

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
                    fp = _fingerprint(server_key)
                    raise RuntimeError(
                        f"Router SSH host key gewijzigd ({fp})! Controleer je LAN-router voordat je doorgaat."
                    )
            else:
                KNOWN_HOST_PATH.write_text(pub + "\n", encoding="utf-8")
        except PermissionError:
            pass

    async def reset_host_key(self) -> str:
        if not self.config.ssh_enabled:
            raise RuntimeError("SSH is uitgeschakeld in de App-configuratie.")
        try:
            if KNOWN_HOST_PATH.exists():
                KNOWN_HOST_PATH.unlink()
        except OSError as exc:
            raise RuntimeError(f"Kon opgeslagen SSH-sleutel niet verwijderen: {exc}") from exc
        self._last_error = None
        await self._run_command("echo ok")
        return self._last_fingerprint or "OK"

    async def get_extras(self) -> tuple[SshStatus, dict]:
        if not self.config.ssh_enabled:
            return SshStatus(enabled=False, connected=False), {}

        cmd = (
            "WL_IFACES=''; ALL_WL_IFACES=''; "
            "for idx in 0 1 2 3; do "
            "i=$(nvram get wl${idx}_ifname 2>/dev/null); "
            "[ -n \"$i\" ] && [ -d \"/sys/class/net/$i\" ] && { "
            "case \" $WL_IFACES \" in *\" $i \"*) ;; *) WL_IFACES=\"$WL_IFACES $i\"; ALL_WL_IFACES=\"$ALL_WL_IFACES $i|main|wl${idx}\" ;; esac; "
            "}; "
            "for s in 1 2 3; do "
            "gi=\"wl${idx}.${s}\"; "
            "[ -d \"/sys/class/net/$gi\" ] && ALL_WL_IFACES=\"$ALL_WL_IFACES $gi|guest|wl${idx}.${s}\"; "
            "done; "
            "done; "
            "[ -z \"$WL_IFACES\" ] && for i in eth5 eth6 eth7 eth8 eth9 eth10 wl0 wl1 wl2; do "
            "[ -d \"/sys/class/net/$i\" ] && wl -i \"$i\" status >/dev/null 2>&1 && { WL_IFACES=\"$WL_IFACES $i\"; ALL_WL_IFACES=\"$ALL_WL_IFACES $i|main|$i\"; }; "
            "done; "
            "echo '===ENTWARE==='; [ -d /opt/bin ] && echo 1 || echo 0; "
            "echo '===EXTENDNO==='; nvram get extendno 2>/dev/null; "
            "echo '===VPNDIR==='; { cat /jffs/openvpn/vpndirector_rulelist 2>/dev/null || nvram get vpndirector_rulelist 2>/dev/null; }; echo ''; "
            "echo '===CPU_TEMP==='; (cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || cat /proc/dmu/temperature 2>/dev/null) | head -n 1 || true; "
            "echo '===KERNEL==='; "
            "cat /proc/loadavg 2>/dev/null; "
            "cat /proc/sys/net/netfilter/nf_conntrack_count 2>/dev/null || echo ''; "
            "cat /proc/sys/net/netfilter/nf_conntrack_max 2>/dev/null || echo ''; "
            "fc status 2>/dev/null | head -n 3 || true; "
            "echo '===WLRADIOS==='; "
            "for i in $WL_IFACES; do "
            "echo \"---RADIO|$i|$(wl -i $i band 2>/dev/null || true)|TEMP=$(wl -i $i phy_tempsense 2>/dev/null || true)---\"; "
            "wl -i $i status 2>/dev/null || true; done; "
            "echo '===PORTS==='; "
            "WAN_IF=$(nvram get wan0_ifname 2>/dev/null || nvram get wan_ifname 2>/dev/null); "
            "[ -z \"$WAN_IF\" ] && WAN_IF=eth0; "
            "echo \"WAN_IF=$WAN_IF\"; echo \"WL_IFACES=$WL_IFACES\"; "
            "for p in eth0 eth1 eth2 eth3 eth4 eth5 eth6 eth7 eth8 eth9 eth10; do "
            "[ -d /sys/class/net/$p ] && echo \"$p|$(cat /sys/class/net/$p/carrier 2>/dev/null)|$(cat /sys/class/net/$p/speed 2>/dev/null)\"; done; "
            "echo '===AMTM==='; ls /jffs/addons/ 2>/dev/null || true; "
            "echo '===OPKG_COUNT==='; /opt/bin/opkg list-installed 2>/dev/null | wc -l || echo 0; "
            "echo '===OPKG==='; /opt/bin/opkg list-installed 2>/dev/null | head -n 25 || true; "
            "echo '===USB==='; cat /sys/bus/usb/devices/*/product 2>/dev/null || true; "
            "echo '===WIFITECH==='; "
            "for item in $ALL_WL_IFACES; do "
            "i=${item%%|*}; rest=${item#*|}; kind=${rest%%|*}; unit=${rest#*|}; "
            "ssid=$(nvram get ${unit}_ssid 2>/dev/null); "
            "b=$(wl -i $i band 2>/dev/null || true); "
            "echo \"BSS|$i|$kind|$unit|$b|$ssid\"; "
            "for m in $(wl -i $i assoclist 2>/dev/null | awk '{print $2}'); do "
            "info=$(wl -i $i sta_info $m 2>/dev/null); "
            "g='WiFi 4'; echo \"$info\" | grep -q 'HE' && g='WiFi 6'; "
            "[ \"$g\" = 'WiFi 4' ] && echo \"$info\" | grep -q 'VHT' && g='WiFi 5'; "
            "echo \"STA|$i|$kind|$unit|$b|$ssid|$m|$g\"; done; done; "
            "echo '===BWDPI==='; "
            "if [ -f /jffs/.sys/TrafficAnalyzer/TrafficAnalyzer.db ] && command -v sqlite3 >/dev/null 2>&1; then "
            "sqlite3 -separator '|' /jffs/.sys/TrafficAnalyzer/TrafficAnalyzer.db "
            "\"SELECT app_name, cat_name, SUM(rx), SUM(tx), COUNT(*) FROM traffic GROUP BY app_name ORDER BY (SUM(rx)+SUM(tx)) DESC LIMIT 12;\" 2>/dev/null || true; "
            "fi; "
            "echo '===NVRAM==='; "
            "for k in productid model wl0_ifname wl1_ifname wl2_ifname wl3_ifname "
            "dhcp_enable_x dhcp_start dhcp_end dhcp_lease lan_ipaddr lan_netmask lan_domain "
            "dhcp_dns1_x dhcp_dns2_x wan_dnsenable_x wan_dns1_x wan_dns2_x dnspriv_enable "
            "dhcp_staticlist dhcp_hostnames custom_clientlist vts_enable_x vts_rulelist fw_enable_x fw_dos_x fw_log_x misc_ping_x "
            "upnp_enable misc_http_x ddns_enable_x ddns_hostname_x computer_name ntp_server0 "
            "reboot_schedule_enable smart_connect_x TM_EULA wrs_protect_enable wrs_mals_enable "
            "wrs_vp_enable wrs_cc_enable bwdpi_db_enable qos_enable fc_disable runner_disable "
            "switch_wantag switch_wan0tagid switch_wan0prio switch_wan1tagid switch_wan1prio "
            "switch_wan2tagid switch_stb_x wan_proto wan0_proto wan_pppoe_username wan0_pppoe_username "
            "wan0_ipaddr wan_ipaddr wan0_realip_ip wan0_gateway wan_gateway wan0_dns wan_dns wan0_ifname wan_ifname "
            "mr_enable_x emf_enable; do "
            "echo \"$k=$(nvram get $k 2>/dev/null)\"; done; "
            "echo '===VLAN_NVRAM==='; nvram show 2>/dev/null | grep -E '^(vlan_rl|sdn_rl|subnet_rl)=' | head -n 10 || true; "
            "echo '===VPN_META==='; "
            "for u in 1 2 3 4 5; do "
            "ca_c=0; [ -s /jffs/openvpn/vpn_crt_client${u}_ca ] && ca_c=1; "
            "echo \"OVPNC|$u|$(nvram get vpn_client${u}_addr 2>/dev/null)|$(nvram get vpn_client${u}_port 2>/dev/null)|$(nvram get vpn_client${u}_proto 2>/dev/null)|$(nvram get vpn_client${u}_desc 2>/dev/null)|$(nvram get vpn_client${u}_username 2>/dev/null)|$(nvram get vpn_client${u}_rgw 2>/dev/null)|$(nvram get vpn_client${u}_state 2>/dev/null)|$ca_c\"; "
            "wgc_p=0; [ -n \"$(nvram get wgc${u}_ppub 2>/dev/null)\" ] && wgc_p=1; "
            "echo \"WGC|$u|$(nvram get wgc${u}_enable 2>/dev/null)|$(nvram get wgc${u}_desc 2>/dev/null)|$(nvram get wgc${u}_ep_addr 2>/dev/null)|$(nvram get wgc${u}_ep_port 2>/dev/null)|$(nvram get wgc${u}_addr 2>/dev/null)|$wgc_p\"; "
            "done; "
            "for u in 1 2; do "
            "ca_s=0; { [ -s /jffs/openvpn/vpn_crt_server${u}_ca ] || [ -s /tmp/etc/openvpn/server${u}/ca.crt ]; } && ca_s=1; "
            "echo \"OVPNS|$u|$(nvram get vpn_server${u}_enable 2>/dev/null)|$(nvram get vpn_server${u}_port 2>/dev/null)|$(nvram get vpn_server${u}_proto 2>/dev/null)|$(nvram get vpn_server${u}_sn 2>/dev/null)|$(nvram get vpn_server${u}_nm 2>/dev/null)|$(nvram get vpn_server${u}_c2c 2>/dev/null)|$(nvram get vpn_server${u}_plan 2>/dev/null)|$(nvram get vpn_server${u}_pdns 2>/dev/null)|$(nvram get vpn_server${u}_userlist 2>/dev/null)|$ca_s\"; "
            "done; "
            "wgs_p=0; [ -n \"$(nvram get wgs_pub 2>/dev/null)\" ] && wgs_p=1; "
            "echo \"WGS|1|$(nvram get wgs_enable 2>/dev/null)|$(nvram get wgs_port 2>/dev/null)|$(nvram get wgs_addr 2>/dev/null)|$wgs_p\"; "
            "echo '===ADDR4==='; ip -4 -o addr show 2>/dev/null || true; "
            "echo '===VLAN_IF==='; ip -d link show type vlan 2>/dev/null || true; "
            "echo '===BRCTL==='; brctl show 2>/dev/null || true; "
            "echo '===ROUTES==='; ip route show 2>/dev/null | head -n 25 || true; "
            "echo '===JFFS_SCRIPTS==='; ls /jffs/scripts/ 2>/dev/null || true; "
            "echo '===LEASES==='; cat /var/lib/misc/dnsmasq.leases 2>/dev/null || true; "
            "echo '===DF==='; df -h /jffs /tmp /mnt/* 2>/dev/null | tail -n +2; "
            "echo '===SECURITY_STATS==='; "
            "iptables -L INPUT -v -n -x 2>/dev/null || true; "
            "echo '---SEC_CHAIN---'; iptables -L SECURITY -v -n -x 2>/dev/null || true; "
            "echo '---LOGDROP---'; iptables -L logdrop -v -n -x 2>/dev/null || true; "
            "echo '---SKYNET---'; iptables -L Skynet -v -n -x 2>/dev/null || true; "
            "echo '---SYSLOG_DROPS---'; "
            "grep -E 'DROP |SYN|SCAN|ATTACK' /tmp/syslog.log /jffs/syslog.log 2>/dev/null | tail -n 25 || true; "
            "echo '---AIPROT_DB---'; "
            "for db in /jffs/.sys/AiProtectionMonitor/*.db /jffs/.sys/WRS/*.db /jffs/.sys/bwdpi/*.db; do "
            "[ -f \"$db\" ] || continue; echo \"DB:$db\"; "
            "if command -v sqlite3 >/dev/null 2>&1; then "
            "for tbl in $(sqlite3 \"$db\" \".tables\" 2>/dev/null); do "
            "cnt=$(sqlite3 \"$db\" \"SELECT COUNT(*) FROM \\\"$tbl\\\";\" 2>/dev/null || echo 0); "
            "echo \"TBL:$tbl:$cnt\"; "
            "sqlite3 -separator '|' \"$db\" \"SELECT * FROM \\\"$tbl\\\" ORDER BY rowid DESC LIMIT 10;\" 2>/dev/null | sed \"s/^/ROW:$tbl:/\" || true; "
            "done; fi; done"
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

        mac_names = self._collect_mac_names(nvram, sections.get("LEASES", []))
        settings = self._build_settings_bundle(
            nvram,
            sections.get("DF", []),
            mac_names,
            addr_lines=sections.get("ADDR4", []),
            vlan_if_lines=sections.get("VLAN_IF", []),
            brctl_lines=sections.get("BRCTL", []),
            vlan_nvram_lines=sections.get("VLAN_NVRAM", []),
            route_lines=sections.get("ROUTES", []),
            jffs_scripts=[x for x in sections.get("JFFS_SCRIPTS", []) if x],
        )
        port_forwards = self._parse_vts_rulelist(
            nvram.get("vts_rulelist", ""),
            enabled=nvram.get("vts_enable_x", "1") == "1",
        )
        radios, radio_temps = self._parse_radios_dynamic(sections.get("WLRADIOS", []))
        temps = self._parse_cpu_temp(sections.get("CPU_TEMP", []))
        temps.update(radio_temps)
        load_avg, kernel_stats = self._parse_kernel(sections.get("KERNEL", []), nvram)
        ssh_ports = self._parse_ports(sections.get("PORTS", []))
        addons_usb = self._parse_addons_usb(
            sections.get("AMTM", []),
            sections.get("OPKG", []),
            sections.get("OPKG_COUNT", []),
            sections.get("USB", []),
        )
        aiprotection = AiProtectionInfo(
            enabled=(nvram.get("wrs_protect_enable") == "1" or nvram.get("bwdpi_db_enable") == "1"),
            malicious_blocking=nvram.get("wrs_mals_enable") == "1",
            ips_enabled=nvram.get("wrs_vp_enable") == "1",
            infected_blocking=nvram.get("wrs_cc_enable") == "1",
            traffic_analyzer_enabled=nvram.get("bwdpi_db_enable") == "1",
            qos_enabled=nvram.get("qos_enable") == "1",
            eula_accepted=nvram.get("TM_EULA") == "1",
        )
        wifi_standards, guest_macs, mac_band_map, bss_assoc_counts = self._parse_wifi_assoc(sections.get("WIFITECH", []))
        bwdpi_traffic = self._parse_bwdpi(sections.get("BWDPI", []))

        # Extract reliable WAN IP, Gateway, DNS & Proto from NVRAM + Linux routing/addr
        wan_ip = next(
            (nvram.get(k, "") for k in ("wan0_realip_ip", "wan0_ipaddr", "wan_ipaddr") if nvram.get(k) and nvram.get(k) != "0.0.0.0"),
            "",
        )
        wan_gw = next(
            (nvram.get(k, "") for k in ("wan0_gateway", "wan_gateway") if nvram.get(k) and nvram.get(k) != "0.0.0.0"),
            "",
        )
        wan_ifname = nvram.get("wan0_ifname") or nvram.get("wan_ifname") or ""
        for r in settings.routes:
            if r.destination == "default" and r.gateway:
                if not wan_gw:
                    wan_gw = r.gateway
                if not wan_ifname and r.dev:
                    wan_ifname = r.dev
        if not wan_ip and wan_ifname:
            for line in sections.get("ADDR4", []):
                m_addr = re.search(rf"\b{re.escape(wan_ifname)}\s+inet\s+([0-9.]+)", line)
                if m_addr:
                    wan_ip = m_addr.group(1)
                    break
        wan_dns_raw = nvram.get("wan0_dns") or nvram.get("wan_dns") or ""
        wan_dns = [d.strip() for d in wan_dns_raw.split() if d.strip() and d.strip() != "0.0.0.0"]
        wan_proto = (nvram.get("wan0_proto") or nvram.get("wan_proto") or "").upper()

        productid = (nvram.get("productid") or nvram.get("model") or "").strip()
        sec_overview = self._parse_security_overview(
            sections.get("SECURITY_STATS", []),
            fw_log_drops=(nvram.get("fw_log_x") in {"drop", "both"}),
        )
        vpn_meta = self._parse_vpn_meta(sections.get("VPN_META", []))

        return {
            "entware": entware,
            "extendno": extendno,
            "productid": productid,
            "vpn_director_rules": rules,
            "vpn_meta": vpn_meta,
            "settings": settings,
            "port_forwards": port_forwards,
            "mac_names": mac_names,
            "load_avg": load_avg,
            "kernel": kernel_stats,
            "radios": radios,
            "ssh_ports": ssh_ports,
            "addons_usb": addons_usb,
            "aiprotection": aiprotection,
            "security_overview": sec_overview,
            "wifi_standards": wifi_standards,
            "guest_macs": guest_macs,
            "mac_band_map": mac_band_map,
            "bss_assoc_counts": bss_assoc_counts,
            "bwdpi_traffic": bwdpi_traffic,
            "wan_fallback": {
                "ip": wan_ip,
                "gateway": wan_gw,
                "dns": wan_dns,
                "proto": wan_proto,
            },
            **temps,
        }

    @classmethod
    def _parse_wifi_assoc(
        cls, lines: list[str]
    ) -> tuple[dict[str, str], set[str], dict[str, str], dict[str, int]]:
        standards: dict[str, str] = {}
        guest_macs: set[str] = set()
        mac_band_map: dict[str, str] = {}
        bss_counts: dict[str, int] = {}

        for line in lines:
            parts = line.split("|")
            if parts[0] == "BSS" and len(parts) >= 6:
                _, iface, kind, unit, band_h, ssid = parts[:6]
                bss_counts.setdefault(f"unit:{unit}", 0)
                if ssid:
                    bss_counts.setdefault(f"ssid:{ssid}", 0)
            elif parts[0] == "STA" and len(parts) >= 8:
                _, iface, kind, unit, band_h, ssid, mac, gen = parts[:8]
                mac_up = mac.strip().upper()
                standards[mac_up] = gen.strip()
                mac_band_map[mac_up] = cls._band_from_hint(iface, band_h, unit)
                if kind == "guest" or "." in unit:
                    guest_macs.add(mac_up)
                bss_counts[f"unit:{unit}"] = bss_counts.get(f"unit:{unit}", 0) + 1
                if ssid:
                    bss_counts[f"ssid:{ssid}"] = bss_counts.get(f"ssid:{ssid}", 0) + 1
            elif len(parts) == 3:
                _, mac, gen = parts
                standards[mac.strip().upper()] = gen.strip()

        return standards, guest_macs, mac_band_map, bss_counts

    @staticmethod
    def _parse_security_overview(lines: list[str], fw_log_drops: bool = False) -> SecurityOverview:
        section = "INPUT"
        fw_pkts = 0
        fw_bytes = 0
        dos_pkts = 0
        skynet_pkts = 0
        malicious_cnt = 0
        ips_cnt = 0
        infected_cnt = 0
        recent_drops: list[FirewallAttackEvent] = []
        recent_aiprot: list[AiProtectionEvent] = []

        for raw in lines:
            line = raw.strip()
            if not line:
                continue
            if line in {"---SEC_CHAIN---", "---LOGDROP---", "---SKYNET---", "---SYSLOG_DROPS---", "---AIPROT_DB---"}:
                section = line.strip("-")
                continue

            if section in {"INPUT", "SEC_CHAIN", "LOGDROP", "SKYNET"}:
                parts = line.split()
                if len(parts) >= 3 and parts[0].isdigit() and parts[1].isdigit():
                    pkts = int(parts[0])
                    byt = int(parts[1])
                    target = parts[2]
                    if section == "SEC_CHAIN" and target in {"DROP", "logdrop", "RETURN"} and "invalid" not in line.lower():
                        # Skip non-blocking RETURN policy rules in SECURITY; count actual dropped/logdrop attack rules
                        if target in {"DROP", "logdrop"}:
                            dos_pkts += pkts
                    if section == "SKYNET" and target in {"DROP", "logdrop"}:
                        skynet_pkts += pkts
                    elif section in {"INPUT", "LOGDROP"} and target in {"DROP", "logdrop"}:
                        fw_pkts += pkts
                        fw_bytes += byt

            elif section == "SYSLOG_DROPS":
                src_m = re.search(r"SRC=([^\s]+)", line)
                if not src_m:
                    continue
                dpt_m = re.search(r"DPT=(\d+)", line)
                proto_m = re.search(r"PROTO=([^\s]+)", line)
                in_m = re.search(r"IN=([^\s]+)", line)
                ts_m = re.match(r"^([A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2})", line)
                recent_drops.append(
                    FirewallAttackEvent(
                        timestamp=ts_m.group(1) if ts_m else "",
                        src_ip=src_m.group(1),
                        dst_port=dpt_m.group(1) if dpt_m else "",
                        protocol=proto_m.group(1) if proto_m else "",
                        chain="DROP",
                        interface=in_m.group(1) if in_m else "",
                    )
                )

            elif section == "AIPROT_DB":
                if line.startswith("TBL:"):
                    parts = line.split(":", 2)
                    if len(parts) == 3 and parts[2].isdigit():
                        tbl = parts[1].lower()
                        cnt = int(parts[2])
                        if "mal" in tbl or "wrs" in tbl or "web" in tbl:
                            malicious_cnt += cnt
                        elif "vp" in tbl or "ips" in tbl:
                            ips_cnt += cnt
                        elif "cc" in tbl or "inf" in tbl:
                            infected_cnt += cnt
                elif line.startswith("ROW:"):
                    parts = line.split(":", 2)
                    if len(parts) == 3:
                        tbl = parts[1].lower()
                        cols = [c.strip() for c in parts[2].split("|") if c.strip()]
                        cat = (
                            "Gevaarlijke site"
                            if ("mal" in tbl or "wrs" in tbl or "web" in tbl)
                            else ("IPS-aanval" if ("vp" in tbl or "ips" in tbl) else "Geïnfecteerd apparaat")
                        )
                        ts_val = next((c for c in cols if re.match(r"^\d{10}$", c) or re.match(r"^\d{4}-\d{2}-\d{2}", c)), "")
                        if ts_val.isdigit():
                            try:
                                ts_val = datetime.fromtimestamp(int(ts_val), tz=timezone.utc).strftime("%d-%m %H:%M")
                            except Exception:
                                pass
                        mac_or_ip = next((c for c in cols if MAC_REGEX.match(c) or re.match(r"^\d+\.\d+\.\d+\.\d+$", c)), "")
                        target_val = next((c for c in cols if "." in c and c != mac_or_ip and not c.isdigit()), cols[-1] if cols else "")
                        recent_aiprot.append(
                            AiProtectionEvent(
                                timestamp=ts_val,
                                category=cat,
                                target=target_val[:80],
                                client=mac_or_ip,
                                detail=" · ".join(c for c in cols if c not in {ts_val, mac_or_ip, target_val})[:80],
                            )
                        )

        recent_drops.reverse()
        return SecurityOverview(
            firewall_dropped_packets=fw_pkts + dos_pkts,
            firewall_dropped_bytes=fw_bytes,
            dos_dropped_packets=dos_pkts,
            fw_log_drops=fw_log_drops,
            aiprotection_malicious_count=malicious_cnt,
            aiprotection_ips_count=ips_cnt,
            aiprotection_infected_count=infected_cnt,
            skynet_blocked_total=skynet_pkts,
            recent_firewall_drops=recent_drops[:25],
            recent_aiprotection_events=recent_aiprot[:25],
        )

    @staticmethod
    def _parse_bwdpi(lines: list[str]) -> TrafficOverview | None:
        apps: list[TrafficAppEntry] = []
        tot_down = 0
        tot_up = 0
        for line in lines:
            parts = line.split("|")
            if len(parts) >= 4:
                try:
                    down_b = int(parts[2] or 0)
                    up_b = int(parts[3] or 0)
                    sessions = int(parts[4]) if len(parts) >= 5 and parts[4].isdigit() else 1
                except ValueError:
                    continue
                tot_down += down_b
                tot_up += up_b
                apps.append(
                    TrafficAppEntry(
                        name=parts[0] or "Unknown",
                        category=parts[1] or "Network",
                        bytes_down=down_b,
                        bytes_up=up_b,
                        total_bytes=down_b + up_b,
                        sessions=sessions,
                    )
                )
        if not apps:
            return None
        return TrafficOverview(
            source="bwdpi",
            total_down_bytes=tot_down,
            total_up_bytes=tot_up,
            apps=apps,
        )

    @staticmethod
    def _parse_kernel(lines: list[str], nv: dict[str, str]) -> tuple[list[float], KernelStats]:
        load_avg: list[float] = []
        ct_count: int | None = None
        ct_max: int | None = None
        fc_enabled: bool | None = None

        if lines:
            parts = lines[0].split()
            for p in parts[:3]:
                try:
                    load_avg.append(round(float(p), 2))
                except ValueError:
                    pass
        if len(lines) >= 2 and lines[1].isdigit():
            ct_count = int(lines[1])
        if len(lines) >= 3 and lines[2].isdigit():
            ct_max = int(lines[2])

        fc_text = " ".join(lines[3:]).lower()
        if "enabled" in fc_text:
            fc_enabled = True
        elif nv.get("fc_disable") in ("0", "1"):
            fc_enabled = nv.get("fc_disable") == "0"

        runner_enabled = (nv.get("runner_disable") == "0") if nv.get("runner_disable") in ("0", "1") else fc_enabled
        return load_avg, KernelStats(
            conntrack_count=ct_count,
            conntrack_max=ct_max,
            flow_cache_enabled=fc_enabled,
            runner_enabled=runner_enabled,
        )

    @staticmethod
    def _band_from_hint(iface: str, band_hint: str, text: str) -> str:
        low_b = (band_hint or "").lower()
        low_t = (text or "").lower()
        low_i = (iface or "").lower()
        if "6g" in low_b or "6ghz" in low_t:
            return "6GHz"
        if low_b.startswith("a") or "5ghz" in low_t:
            return "5GHz"
        if low_b.startswith("b") or "2.4ghz" in low_t:
            return "2.4GHz"
        # Guest VIFs follow wl<idx>.<slot> (wl0.1 = 2.4GHz, wl1.1 = 5GHz)
        if low_i.startswith("wl0") or low_t.startswith("wl0"):
            return "2.4GHz"
        if low_i.startswith("wl1") or low_t.startswith("wl1"):
            return "5GHz"
        if low_i.startswith("wl2") or low_t.startswith("wl2"):
            return "6GHz" if "6" in low_b else "5GHz"
        return "5GHz" if low_i.endswith(("7", "8")) else "2.4GHz"

    @classmethod
    def _parse_radios_dynamic(cls, lines: list[str]) -> tuple[list[RadioStatus], dict[str, float]]:
        radios: list[RadioStatus] = []
        temps: dict[str, float] = {}
        blocks: list[tuple[str, str, str, list[str]]] = []
        cur_iface, cur_band_hint, cur_temp_str = "", "", ""
        cur_lines: list[str] = []

        for line in lines:
            if line.startswith("---RADIO|") and line.endswith("---"):
                if cur_iface:
                    blocks.append((cur_iface, cur_band_hint, cur_temp_str, cur_lines))
                meta = line.strip("-").split("|")
                cur_iface = meta[1] if len(meta) > 1 else ""
                cur_band_hint = meta[2] if len(meta) > 2 else ""
                cur_temp_str = meta[3].replace("TEMP=", "") if len(meta) > 3 else ""
                cur_lines = []
            else:
                cur_lines.append(line)
        if cur_iface:
            blocks.append((cur_iface, cur_band_hint, cur_temp_str, cur_lines))

        for iface, band_hint, temp_str, blk_lines in blocks:
            text = "\n".join(blk_lines)
            band = cls._band_from_hint(iface, band_hint, text)
            temp_val: float | None = None
            m_t = re.match(r"^(\d+)", temp_str.strip())
            if m_t:
                temp_val = round(int(m_t.group(1)) / 2.0 + 20.0, 1)
                if band == "2.4GHz" and "temp_2g" not in temps:
                    temps["temp_2g"] = temp_val
                elif band == "5GHz" and "temp_5g" not in temps:
                    temps["temp_5g"] = temp_val

            ssid_m = re.search(r'SSID:\s*"([^"]*)"', text)
            noise_m = re.search(r"noise:\s*(-?\d+)\s*dBm", text, re.IGNORECASE)
            ch_m = re.search(r"Chanspec:\s*[^\s]+\s+channel\s+(\d+)\s+(\d+)MHz", text, re.IGNORECASE)
            prim_m = re.search(r"Primary channel:\s*(\d+)", text, re.IGNORECASE)
            bw = int(ch_m.group(2)) if ch_m else None
            if prim_m:
                channel = int(prim_m.group(1))
            elif ch_m:
                channel = int(ch_m.group(1))
            else:
                channel = None

            radios.append(
                RadioStatus(
                    band=band,  # type: ignore[arg-type]
                    interface=iface,
                    ssid=ssid_m.group(1) if ssid_m else "",
                    enabled="radio is disabled" not in text.lower(),
                    channel=channel,
                    bandwidth_mhz=bw,
                    noise_dbm=int(noise_m.group(1)) if noise_m else None,
                    temp_c=temp_val,
                )
            )
        return radios, temps

    @staticmethod
    def _parse_ports(lines: list[str]) -> list[SwitchPortInfo]:
        wan_if = "eth0"
        wl_set: set[str] = set()
        for line in lines:
            if line.startswith("WAN_IF="):
                wan_if = line.split("=", 1)[1].strip() or "eth0"
            elif line.startswith("WL_IFACES="):
                wl_set = {x.strip() for x in line.split("=", 1)[1].split() if x.strip()}

        ports: list[SwitchPortInfo] = []
        lan_idx = 0
        for line in lines:
            parts = line.split("|")
            if len(parts) != 3:
                continue
            iface, carrier, speed_str = parts
            if iface in wl_set:
                continue
            up = carrier == "1"
            try:
                speed = int(speed_str) if up and speed_str else 0
            except ValueError:
                speed = 1000 if up else 0
            if iface == wan_if or (wan_if == "eth0" and iface == "eth0"):
                kind = "wan"
                label = "WAN"
            else:
                lan_idx += 1
                kind = "lan"
                label = f"LAN {lan_idx}"
            ports.append(SwitchPortInfo(id=iface, label=label, kind=kind, up=up, speed_mbps=speed))
        return ports

    @staticmethod
    def _parse_addons_usb(
        amtm_lines: list[str], opkg_lines: list[str], opkg_count_lines: list[str], usb_lines: list[str]
    ) -> AddonsUsbInfo:
        amtm = [x for x in amtm_lines if x and not x.startswith("shared-")]
        pkgs = [x.split(" - ")[0].strip() for x in opkg_lines if " - " in x]
        try:
            total = int(opkg_count_lines[0]) if opkg_count_lines else len(pkgs)
        except ValueError:
            total = len(pkgs)
        usbs = [x for x in usb_lines if x and "host controller" not in x.lower()]
        return AddonsUsbInfo(
            amtm_addons=amtm[:25],
            entware_packages=pkgs[:25],
            entware_total=total,
            usb_devices=usbs,
        )

    @staticmethod
    def _collect_mac_names(nv: dict[str, str], lease_lines: list[str]) -> dict[str, str]:
        names: dict[str, str] = {}
        # 1. dnsmasq.leases: <expiry> <mac> <ip> <hostname> <clientid>
        for line in lease_lines:
            cols = line.split()
            if len(cols) >= 4 and MAC_REGEX.match(cols[1]) and cols[3] not in ("*", ""):
                names[cols[1].upper()] = cols[3]

        # 2. custom_clientlist: <NAME>MAC>...
        for entry in nv.get("custom_clientlist", "").split("<"):
            parts = entry.split(">")
            if len(parts) >= 2 and parts[0].strip() and MAC_REGEX.match(parts[1].strip()):
                names[parts[1].strip().upper()] = parts[0].strip()

        # 3. dhcp_hostnames (Merlin 386/388+): <MAC>HOSTNAME
        for entry in nv.get("dhcp_hostnames", "").split("<"):
            parts = entry.split(">")
            if len(parts) >= 2 and MAC_REGEX.match(parts[0].strip()) and parts[1].strip():
                names[parts[0].strip().upper()] = parts[1].strip()

        return names

    def _build_settings_bundle(
        self,
        nv: dict[str, str],
        df_lines: list[str],
        mac_names: dict[str, str],
        addr_lines: list[str] | None = None,
        vlan_if_lines: list[str] | None = None,
        brctl_lines: list[str] | None = None,
        vlan_nvram_lines: list[str] | None = None,
        route_lines: list[str] | None = None,
        jffs_scripts: list[str] | None = None,
    ) -> RouterSettingsBundle:
        static_leases: list[DhcpStaticLease] = []
        for item in nv.get("dhcp_staticlist", "").split("<"):
            if not item.strip():
                continue
            parts = item.split(">")
            if len(parts) >= 2 and parts[0]:
                mac_up = parts[0].strip().upper()
                inline_name = ""
                if len(parts) >= 4 and parts[3].strip():
                    inline_name = parts[3].strip()
                elif len(parts) >= 3 and parts[2].strip():
                    # Ignore column 2 if it's a per-client DNS IP
                    try:
                        ipaddress.IPv4Address(parts[2].strip())
                    except ValueError:
                        inline_name = parts[2].strip()
                static_leases.append(
                    DhcpStaticLease(
                        mac=mac_up,
                        ip=parts[1].strip(),
                        name=mac_names.get(mac_up) or inline_name,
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

        # Map interface -> IPv4 CIDR
        iface_ips: dict[str, str] = {}
        for line in addr_lines or []:
            m = re.match(r"^\d+:\s+([^\s:]+).*?\binet\s+([0-9./]+)", line)
            if m:
                iface_ips[m.group(1)] = m.group(2)

        # Parse active VLAN interfaces
        vlan_ifaces: list[VlanInterfaceInfo] = []
        cur_vlan: VlanInterfaceInfo | None = None
        for line in vlan_if_lines or []:
            hdr = re.match(r"^\d+:\s+([^:@\s]+)(?:@([^\s:]+))?:\s+<([^>]*)>", line)
            if hdr:
                if cur_vlan is not None:
                    vlan_ifaces.append(cur_vlan)
                vname = hdr.group(1)
                parent = hdr.group(2) or ""
                flags = hdr.group(3)
                cur_vlan = VlanInterfaceInfo(
                    name=vname,
                    parent=parent,
                    ip_cidr=iface_ips.get(vname, ""),
                    state="UP" if "UP" in flags else "DOWN",
                )
            elif cur_vlan is not None:
                vid_m = re.search(r"\bvlan\s+protocol\s+\S+\s+id\s+(\d+)", line)
                if vid_m:
                    cur_vlan.vlan_id = int(vid_m.group(1))
        if cur_vlan is not None:
            vlan_ifaces.append(cur_vlan)

        # Fallback: include any vlan*/eth*.* interfaces found in ip addr
        known_vnames = {v.name for v in vlan_ifaces}
        for ifname, cidr in iface_ips.items():
            if ifname not in known_vnames and ("vlan" in ifname.lower() or "." in ifname):
                vid_m = re.search(r"(?:vlan|\.)(\d+)", ifname)
                vlan_ifaces.append(
                    VlanInterfaceInfo(
                        name=ifname,
                        vlan_id=int(vid_m.group(1)) if vid_m else None,
                        ip_cidr=cidr,
                        state="UP",
                    )
                )

        # Parse Linux bridges (brctl show)
        bridges: list[BridgeInfo] = []
        for line in brctl_lines or []:
            if line.lower().startswith("bridge name"):
                continue
            cols = line.split()
            if len(cols) >= 4:
                bname = cols[0]
                bridges.append(
                    BridgeInfo(
                        name=bname,
                        ip_cidr=iface_ips.get(bname, ""),
                        interfaces=[cols[3]],
                    )
                )
            elif len(cols) == 1 and bridges:
                bridges[-1].interfaces.append(cols[0])

        # Parse routing table
        routes: list[RouteEntry] = []
        for line in route_lines or []:
            parts = line.split()
            if not parts:
                continue
            gw = ""
            dev = ""
            if "via" in parts:
                idx = parts.index("via")
                if idx + 1 < len(parts):
                    gw = parts[idx + 1]
            if "dev" in parts:
                idx = parts.index("dev")
                if idx + 1 < len(parts):
                    dev = parts[idx + 1]
            routes.append(RouteEntry(destination=parts[0], gateway=gw, dev=dev, raw=line))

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
            vlan_iptv=VlanIptvSettings(
                wan_tag_profile=nv.get("switch_wantag") or "none",
                internet_vid=nv.get("switch_wan0tagid", ""),
                internet_prio=nv.get("switch_wan0prio", "0") or "0",
                iptv_vid=nv.get("switch_wan1tagid", ""),
                iptv_prio=nv.get("switch_wan1prio", "0") or "0",
                voip_vid=nv.get("switch_wan2tagid", ""),
                stb_port=nv.get("switch_stb_x", "0") or "0",
                wan_proto=(nv.get("wan0_proto") or nv.get("wan_proto") or "dhcp").lower(),
                pppoe_username=nv.get("wan0_pppoe_username") or nv.get("wan_pppoe_username") or "",
                multicast_routing=nv.get("mr_enable_x", "0") == "1",
                igmp_snooping=nv.get("emf_enable", "1") == "1",
                vlan_interfaces=vlan_ifaces,
                bridges=bridges,
                sdn_vlans_raw=[x for x in (vlan_nvram_lines or []) if "=" in x and x.partition("=")[2].strip()],
            ),
            routes=routes,
            jffs_scripts=jffs_scripts or [],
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
    def _parse_cpu_temp(lines: list[str]) -> dict[str, float]:
        result: dict[str, float] = {}
        if not lines:
            return result
        m = re.search(r"(\d+(?:\.\d+)?)", lines[0])
        if m:
            try:
                raw_cpu = float(m.group(1))
                result["temp_cpu"] = round(raw_cpu / 1000.0 if raw_cpu > 200 else raw_cpu, 1)
            except ValueError:
                pass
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
            "dhcpd_dns_router": "0" if req.lan_dns1.strip() else "1",
            "wan_dnsenable_x": "1" if req.wan_dns_auto else "0",
            "wan_dns1_x": _validate_ip(req.wan_dns1, allow_empty=True),
            "wan_dns2_x": _validate_ip(req.wan_dns2, allow_empty=True),
            "dnspriv_enable": "1" if req.dot_enabled else "0",
        }
        await self._nvram_apply(pairs, ["dnsmasq"])

    async def set_firewall_logging(self, enabled: bool) -> None:
        await self._nvram_apply({"fw_log_x": "drop" if enabled else "none"}, ["firewall"])

    async def add_static_lease(self, mac: str, ip: str, name: str) -> None:
        if not MAC_REGEX.match(mac):
            raise ValueError("Ongeldig MAC-adres")
        ip_clean = _validate_ip(ip)
        mac_up = mac.upper()
        name_clean = _clean_nvram_text(name, 32)
        raw = await self._run_command(
            "nvram get dhcp_staticlist 2>/dev/null; echo '===HOSTS==='; nvram get dhcp_hostnames 2>/dev/null"
        )
        stat_raw, _, hosts_raw = raw.partition("===HOSTS===")
        entries = [e for e in stat_raw.strip().split("<") if e.strip() and not e.upper().startswith(mac_up + ">")]
        entries.append(f"{mac_up}>{ip_clean}>")
        new_static = "".join(f"<{e}" for e in entries)

        host_entries = [e for e in hosts_raw.strip().split("<") if e.strip() and not e.upper().startswith(mac_up + ">")]
        if name_clean:
            host_entries.append(f"{mac_up}>{name_clean}")
        new_hosts = "".join(f"<{e}" for e in host_entries)
        await self._nvram_apply({"dhcp_staticlist": new_static, "dhcp_hostnames": new_hosts}, ["dnsmasq"])

    async def delete_static_lease(self, mac: str) -> None:
        if not MAC_REGEX.match(mac):
            raise ValueError("Ongeldig MAC-adres")
        mac_up = mac.upper()
        raw = await self._run_command(
            "nvram get dhcp_staticlist 2>/dev/null; echo '===HOSTS==='; nvram get dhcp_hostnames 2>/dev/null"
        )
        stat_raw, _, hosts_raw = raw.partition("===HOSTS===")
        entries = [e for e in stat_raw.strip().split("<") if e.strip() and not e.upper().startswith(mac_up + ">")]
        host_entries = [e for e in hosts_raw.strip().split("<") if e.strip() and not e.upper().startswith(mac_up + ">")]
        await self._nvram_apply(
            {
                "dhcp_staticlist": "".join(f"<{e}" for e in entries),
                "dhcp_hostnames": "".join(f"<{e}" for e in host_entries),
            },
            ["dnsmasq"],
        )

    async def add_port_forward(self, req: PortForwardAddRequest) -> None:
        ext_clean = req.external_port.strip()
        int_clean = req.internal_port.strip() or ext_clean
        if not PORT_SPEC_REGEX.match(ext_clean) or not PORT_SPEC_REGEX.match(int_clean):
            raise ValueError("Ongeldige poort (gebruik bijv. 80, 80,443 of 8000:8010)")
        ip_clean = _validate_ip(req.internal_ip)
        name_clean = _clean_nvram_text(req.name, 32) or "Rule"
        current = await self._run_command("nvram get vts_rulelist 2>/dev/null")
        entries = [e for e in current.split("<") if e.strip()]
        entries.append(f"{name_clean}>{ext_clean}>{ip_clean}>{int_clean}>{req.protocol}>")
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

    async def edit_port_forward(self, req: PortForwardEditRequest) -> None:
        ext_clean = req.external_port.strip()
        int_clean = req.internal_port.strip() or ext_clean
        if not PORT_SPEC_REGEX.match(ext_clean) or not PORT_SPEC_REGEX.match(int_clean):
            raise ValueError("Ongeldige poort (gebruik bijv. 80, 80,443 of 8000:8010)")
        ip_clean = _validate_ip(req.internal_ip)
        name_clean = _clean_nvram_text(req.name, 32) or "Rule"
        current = await self._run_command("nvram get vts_rulelist 2>/dev/null")
        entries = [e for e in current.split("<") if e.strip()]
        if req.index < 0 or req.index >= len(entries):
            raise ValueError("Port-forwarding regel niet gevonden")
        entries[req.index] = f"{name_clean}>{ext_clean}>{ip_clean}>{int_clean}>{req.protocol}>"
        new_val = "".join(f"<{e}" for e in entries)
        await self._nvram_apply({"vts_enable_x": "1", "vts_rulelist": new_val}, ["firewall"])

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
        # Map wlan_id (e.g. '2g_0', '5g_0', '6g_0', 'g_2g_1', 'wl0', 'wl1', 'wl2') to nvram prefix
        low = wlan_id.lower()
        if "6g" in low or "wl2" in low or "6ghz" in low:
            base = "wl2"
        elif "5" in low or "wl1" in low or "ac" in low or "ax5" in low:
            base = "wl1"
        else:
            base = "wl0"
        m = re.search(r"(\d+)$", low)
        slot = int(m.group(1)) if m else 0
        prefix = f"{base}.{slot}" if ("g_" in low or slot > 0) else base

        pairs = {
            f"{prefix}_ssid": _clean_nvram_text(ssid, 32),
            f"{prefix}_closed": "1" if hidden else "0",
        }
        if password is not None and password.strip():
            pairs[f"{prefix}_wpa_psk"] = _clean_nvram_text(password, 63)
        if channel is not None and prefix in ("wl0", "wl1", "wl2"):
            ch_int = max(0, int(channel))
            pairs[f"{prefix}_channel"] = str(ch_int)
            if ch_int == 0:
                pairs[f"{prefix}_chanspec"] = "0"
            elif prefix in ("wl1", "wl2") and ch_int >= 36:
                pairs[f"{prefix}_chanspec"] = f"{ch_int}/80" if ch_int <= 144 else str(ch_int)
            else:
                pairs[f"{prefix}_chanspec"] = str(ch_int)

        await self._nvram_apply(pairs, ["wireless"])

    async def apply_wifi_channels(
        self,
        ch_2g: int | None = None,
        ch_5g: int | None = None,
        bw_5g: int = 80,
    ) -> None:
        pairs: dict[str, str] = {}
        if ch_2g is not None:
            c2 = max(1, min(13, int(ch_2g)))
            pairs["wl0_channel"] = str(c2)
            pairs["wl0_chanspec"] = str(c2)
        if ch_5g is not None:
            c5 = int(ch_5g)
            pairs["wl1_channel"] = str(c5)
            if bw_5g >= 160 and c5 in (36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128):
                pairs["wl1_chanspec"] = f"{c5}/160"
            elif bw_5g >= 80 and c5 <= 144:
                pairs["wl1_chanspec"] = f"{c5}/80"
            else:
                pairs["wl1_chanspec"] = str(c5)
        if pairs:
            await self._nvram_apply(pairs, ["wireless"])

    async def update_vlan_iptv(self, req: VlanIptvUpdateRequest) -> None:
        def _vid(v: str) -> str:
            s = v.strip()
            if not s:
                return ""
            num = int(s)
            if num < 0 or num > 4094:
                raise ValueError("VLAN ID moet tussen 0 en 4094 liggen")
            return str(num)

        def _prio(v: str) -> str:
            s = (v or "0").strip()
            if not s:
                return "0"
            num = int(s)
            if num < 0 or num > 7:
                raise ValueError("802.1Q Prio moet tussen 0 en 7 liggen")
            return str(num)

        pairs: dict[str, str] = {
            "switch_wantag": _clean_nvram_text(req.wan_tag_profile, 32) or "none",
            "switch_wan0tagid": _vid(req.internet_vid),
            "switch_wan0prio": _prio(req.internet_prio),
            "switch_wan1tagid": _vid(req.iptv_vid),
            "switch_wan1prio": _prio(req.iptv_prio),
            "switch_wan2tagid": _vid(req.voip_vid),
            "switch_stb_x": _clean_nvram_text(req.stb_port or "0", 4) or "0",
        }
        if req.wan_proto:
            proto = req.wan_proto.strip().lower()
            if proto not in ("dhcp", "pppoe", "static", "pptp", "l2tp"):
                raise ValueError("Ongeldig WAN-protocol")
            pairs["wan_proto"] = proto
            pairs["wan0_proto"] = proto
        if req.pppoe_username is not None:
            clean_user = _clean_nvram_text(req.pppoe_username, 64)
            pairs["wan_pppoe_username"] = clean_user
            pairs["wan0_pppoe_username"] = clean_user
        if req.pppoe_password is not None and req.pppoe_password.strip():
            clean_pass = _clean_nvram_text(req.pppoe_password, 64)
            pairs["wan_pppoe_passwd"] = clean_pass
            pairs["wan0_pppoe_passwd"] = clean_pass
        if req.multicast_routing is not None:
            pairs["mr_enable_x"] = "1" if req.multicast_routing else "0"
        if req.igmp_snooping is not None:
            pairs["emf_enable"] = "1" if req.igmp_snooping else "0"

        await self._nvram_apply(pairs, ["wan"] if req.restart_wan else [])

    async def update_system_config(self, req: SystemConfigUpdateRequest) -> None:
        pairs = {
            "computer_name": _clean_nvram_text(req.hostname, 32) or "ASUS-Router",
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
            "([ \"$(cat /proc/sys/net/netfilter/nf_conntrack_acct 2>/dev/null)\" = '0' ] && echo 1 > /proc/sys/net/netfilter/nf_conntrack_acct 2>/dev/null) || true",
            (
                "for idx in 0 1 2 3; do "
                "i=$(nvram get wl${idx}_ifname 2>/dev/null); "
                f"[ -n \"$i\" ] && {{ echo \"---STA|$i|$(wl -i $i band 2>/dev/null || true)---\"; wl -i $i sta_info {mac_up} 2>/dev/null || true; }}; "
                "for s in 1 2 3; do "
                "gi=\"wl${idx}.${s}\"; "
                f"[ -d \"/sys/class/net/$gi\" ] && {{ echo \"---STA|$gi|$(wl -i $gi band 2>/dev/null || true)|Gast---\"; wl -i $gi sta_info {mac_up} 2>/dev/null || true; }}; "
                "done; done"
            ),
            f"echo '===LEASE==='; grep -i {shlex.quote(mac_up)} /var/lib/misc/dnsmasq.leases 2>/dev/null | head -n 1 || true",
        ]
        if ip_clean:
            cmd_parts.append(
                f"echo '===CONNTRACK==='; grep -F {shlex.quote('src=' + ip_clean + ' ')} /proc/net/nf_conntrack 2>/dev/null | head -n 45 || true"
            )
        output = await self._run_command("; ".join(cmd_parts), timeout=6)
        detail = self._parse_client_live(mac_up, ip_clean or "—", output)
        await self._enrich_connections(detail.active_connections)
        return detail

    async def _resolve_ptr(self, ip: str) -> Optional[str]:
        if ip in WELL_KNOWN_IPS:
            return WELL_KNOWN_IPS[ip][0]
        if ip in self._rdns_cache:
            return self._rdns_cache[ip]

        def _lookup() -> Optional[str]:
            try:
                host, _, _ = socket.gethostbyaddr(ip)
                return host
            except Exception:
                return None

        try:
            host = await asyncio.wait_for(asyncio.to_thread(_lookup), timeout=0.45)
        except Exception:
            host = None

        if len(self._rdns_cache) > 500:
            self._rdns_cache.clear()
        self._rdns_cache[ip] = host
        return host

    async def _enrich_connections(self, conns: list[ClientConnectionEntry]) -> None:
        unique_ips = list({c.dst_ip for c in conns if c.dst_ip})
        if unique_ips:
            resolved = await asyncio.gather(*(self._resolve_ptr(ip) for ip in unique_ips))
            ip_map = dict(zip(unique_ips, resolved))
        else:
            ip_map = {}

        for c in conns:
            host = ip_map.get(c.dst_ip)
            c.hostname = host
            service, org = _infer_service_and_org(c.protocol, c.dst_port, host, c.dst_ip)
            c.service_label = service
            c.org_hint = org

        conns.sort(
            key=lambda c: ((c.bytes_down or 0) + (c.bytes_up or 0), c.state == "ESTABLISHED"),
            reverse=True,
        )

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
        cur_if, cur_band_h = "", ""
        sta_blocks: list[tuple[str, str, list[str]]] = []
        for line in raw.splitlines():
            if line.startswith("---STA|") and line.endswith("---"):
                meta = line.strip("-").split("|")
                cur_if = meta[1] if len(meta) > 1 else ""
                cur_band_h = meta[2] if len(meta) > 2 else ""
                is_gst = len(meta) > 3 and meta[3] == "Gast"
                sta_blocks.append((cur_if, cur_band_h + ("|Gast" if is_gst else ""), []))
            elif sta_blocks and not line.startswith("==="):
                sta_blocks[-1][2].append(line)
        for iface_name, band_h, lines_blk in sta_blocks:
            if any("rx data" in l.lower() or "tx data" in l.lower() or "rateset" in l.lower() for l in lines_blk):
                is_gst = band_h.endswith("|Gast")
                clean_bh = band_h.replace("|Gast", "")
                band_lbl = self._band_from_hint(iface_name, clean_bh, "")
                wl_iface = f"{iface_name} ({band_lbl}{' · Gast' if is_gst else ''})"
                wl_lines = lines_blk
                break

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
        m_rx = re.search(r"rx\s+(?:data|total|unicast)\s+bytes:\s*(\d+)", wl_text, re.IGNORECASE)
        m_tx = re.search(r"tx\s+(?:data|total|unicast)\s+bytes:\s*(\d+)", wl_text, re.IGNORECASE)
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
                ts = int(cols[0])
                if ts > 0:
                    # Asuswrt-Merlin stores remaining lease seconds when < 1e9, else epoch timestamp
                    if ts < 1_000_000_000:
                        dhcp_exp = (datetime.now(timezone.utc) + timedelta(seconds=ts)).isoformat()
                    else:
                        dhcp_exp = datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()

        conns: list[ClientConnectionEntry] = []
        for line in sections.get("CONNTRACK", []):
            proto_m = re.search(r"\b(tcp|udp|icmp)\b", line, re.IGNORECASE)
            dst_m = re.search(r"\bdst=([0-9.]+)", line)
            sport_m = re.search(r"\bsport=(\d+)", line)
            dport_m = re.search(r"\bdport=(\d+)", line)
            state_m = re.search(r"\b(ESTABLISHED|SYN_SENT|TIME_WAIT|CLOSE_WAIT|ASSURED)\b", line)
            bytes_matches = re.findall(r"\bbytes=(\d+)", line)
            b_up = int(bytes_matches[0]) if len(bytes_matches) >= 1 else None
            b_down = int(bytes_matches[1]) if len(bytes_matches) >= 2 else None
            if dst_m:
                conns.append(
                    ClientConnectionEntry(
                        protocol=(proto_m.group(1).upper() if proto_m else "IP"),
                        dst_ip=dst_m.group(1),
                        dst_port=(dport_m.group(1) if dport_m else "—"),
                        src_port=(sport_m.group(1) if sport_m else ""),
                        state=(state_m.group(1) if state_m else ""),
                        bytes_up=b_up,
                        bytes_down=b_down,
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

    async def sample_lan_conntrack(self, ip_to_mac: dict[str, str]) -> dict[str, list[ClientConnectionEntry]]:
        """Sample active LAN conntrack rows in one command for device activity history."""
        if not self.config.ssh_enabled or not ip_to_mac:
            return {}
        cmd = (
            "([ \"$(cat /proc/sys/net/netfilter/nf_conntrack_acct 2>/dev/null)\" = '0' ] "
            "&& echo 1 > /proc/sys/net/netfilter/nf_conntrack_acct 2>/dev/null) || true; "
            "grep -E 'ESTABLISHED|ASSURED' /proc/net/nf_conntrack 2>/dev/null | head -n 450 || "
            "head -n 300 /proc/net/nf_conntrack 2>/dev/null || true"
        )
        raw = await self._run_command(cmd, timeout=6)
        grouped: dict[str, list[ClientConnectionEntry]] = {}
        for line in raw.splitlines():
            src_m = re.search(r"\bsrc=([0-9.]+)", line)
            if not src_m:
                continue
            src_ip = src_m.group(1)
            mac = ip_to_mac.get(src_ip)
            if not mac:
                continue
            proto_m = re.search(r"\b(tcp|udp|icmp)\b", line, re.IGNORECASE)
            dst_m = re.search(r"\bdst=([0-9.]+)", line)
            sport_m = re.search(r"\bsport=(\d+)", line)
            dport_m = re.search(r"\bdport=(\d+)", line)
            state_m = re.search(r"\b(ESTABLISHED|SYN_SENT|TIME_WAIT|CLOSE_WAIT|ASSURED)\b", line)
            bytes_matches = re.findall(r"\bbytes=(\d+)", line)
            if not dst_m:
                continue
            entry = ClientConnectionEntry(
                protocol=(proto_m.group(1).upper() if proto_m else "IP"),
                dst_ip=dst_m.group(1),
                dst_port=(dport_m.group(1) if dport_m else "—"),
                src_port=(sport_m.group(1) if sport_m else ""),
                state=(state_m.group(1) if state_m else ""),
                bytes_up=int(bytes_matches[0]) if len(bytes_matches) >= 1 else None,
                bytes_down=int(bytes_matches[1]) if len(bytes_matches) >= 2 else None,
            )
            grouped.setdefault(mac, []).append(entry)

        all_entries = [e for lst in grouped.values() for e in lst]
        if all_entries:
            await self._enrich_connections(all_entries)
        return grouped

    async def scan_wifi_neighbors(
        self,
        own_ssids: set[str] | None = None,
        own_channels: dict[str, tuple[int, str]] | None = None,
    ) -> WifiScanResponse:
        if not self.config.ssh_enabled:
            raise RuntimeError("Zet LAN-only SSH aan in App-configuratie om de Wi-Fi buurtscan uit te voeren.")
        cmd = (
            "WL_IFACES=''; "
            "for idx in 0 1 2 3; do "
            "i=$(nvram get wl${idx}_ifname 2>/dev/null); "
            "[ -n \"$i\" ] && [ -d \"/sys/class/net/$i\" ] && case \" $WL_IFACES \" in *\" $i \"*) ;; *) WL_IFACES=\"$WL_IFACES $i\" ;; esac; "
            "done; "
            "[ -z \"$WL_IFACES\" ] && for i in eth5 eth6 eth7 eth8 eth9 eth10 wl0 wl1 wl2; do "
            "[ -d \"/sys/class/net/$i\" ] && wl -i \"$i\" status >/dev/null 2>&1 && WL_IFACES=\"$WL_IFACES $i\"; "
            "done; "
            "for i in $WL_IFACES; do wl -i $i scan >/dev/null 2>&1 || true; done; "
            "sleep 3; "
            "for i in $WL_IFACES; do "
            "echo \"===SCAN|$i|$(wl -i $i band 2>/dev/null || true)===\"; "
            "wl -i $i scanresults 2>/dev/null || true; "
            "done"
        )
        raw = await self._run_command(cmd, timeout=14)
        own_lower = {s.strip().lower() for s in (own_ssids or set()) if s and s.strip()}

        neighbors: list[WifiNeighborNetwork] = []
        seen_bssids: set[tuple[str, str]] = set()
        scan_sections: list[tuple[str, str, str]] = []
        cur_if, cur_bh, cur_buf = "", "", ""
        for line in raw.splitlines():
            if line.startswith("===SCAN|") and line.endswith("==="):
                if cur_if:
                    scan_sections.append((cur_if, cur_bh, cur_buf))
                meta = line.strip("=").split("|")
                cur_if = meta[1] if len(meta) > 1 else ""
                cur_bh = meta[2] if len(meta) > 2 else ""
                cur_buf = ""
            elif cur_if:
                cur_buf += line + "\n"
        if cur_if:
            scan_sections.append((cur_if, cur_bh, cur_buf))

        for iface_name, band_hint, text_blk in scan_sections:
            band = self._band_from_hint(iface_name, band_hint, text_blk[:300])
            blocks = re.split(r"(?=^SSID:\s*)", text_blk, flags=re.MULTILINE)
            for block in blocks:
                if "BSSID:" not in block:
                    continue
                ssid_m = re.search(r'SSID:\s*"([^"]*)"', block)
                bssid_m = re.search(r"BSSID:\s*([0-9A-Fa-f:]{17})", block)
                rssi_m = re.search(r"RSSI:\s*(-?\d+)\s*dBm", block)
                if not bssid_m or not rssi_m:
                    continue
                bssid = bssid_m.group(1).upper()
                if (band, bssid) in seen_bssids:
                    continue
                seen_bssids.add((band, bssid))

                ssid = (ssid_m.group(1) if ssid_m else "").strip() or "<Verborgen>"
                rssi = int(rssi_m.group(1))
                noise_m = re.search(r"noise:\s*(-?\d+)\s*dBm", block, re.IGNORECASE)
                noise_dbm = int(noise_m.group(1)) if noise_m else None

                prim_m = re.search(r"Primary channel:\s*(\d+)", block, re.IGNORECASE)
                spec_m = re.search(r"Chanspec:\s*[^\n]*?channel\s+(\d+)\s+(\d+)MHz", block, re.IGNORECASE)
                chan_m = re.search(r"\bChannel:\s*(\d+)", block)
                channel = int(prim_m.group(1) if prim_m else (spec_m.group(1) if spec_m else (chan_m.group(1) if chan_m else (1 if band == "2.4GHz" else 36))))
                bw = int(spec_m.group(2)) if spec_m else 20

                if "HE Capable" in block or "802.11ax" in block:
                    standard = "WiFi 6"
                elif "VHT Capable" in block or "802.11ac" in block:
                    standard = "WiFi 5"
                elif "HT Capable" in block or "802.11n" in block:
                    standard = "WiFi 4"
                else:
                    standard = "Legacy"

                if "SAE" in block or "WPA3" in block:
                    security = "WPA3" if "RSN" not in block else "WPA2/WPA3"
                elif "RSN" in block or "WPA2" in block:
                    security = "WPA2"
                elif "WPA:" in block or "WPA " in block:
                    security = "WPA"
                else:
                    security = "Open" if "Privacy" not in block else "WPA2"

                neighbors.append(
                    WifiNeighborNetwork(
                        ssid=ssid,
                        bssid=bssid,
                        band=band,  # type: ignore[arg-type]
                        channel=channel,
                        bandwidth_mhz=bw,
                        rssi=rssi,
                        noise_dbm=noise_dbm,
                        security=security,
                        standard=standard,
                        is_own=(ssid != "<Verborgen>" and ssid.lower() in own_lower),
                    )
                )

        neighbors.sort(key=lambda n: n.rssi, reverse=True)
        usage, rec_2g, rec_5g, reason_2g, reason_5g = self._compute_wifi_channel_usage(
            neighbors, own_channels=own_channels
        )
        return WifiScanResponse(
            scanned_at=datetime.now(timezone.utc).isoformat(),
            neighbors=neighbors,
            channel_usage=usage,
            recommended_2g=rec_2g,
            recommended_5g=rec_5g,
            reason_2g=reason_2g,
            reason_5g=reason_5g,
        )

    @staticmethod
    def _compute_wifi_channel_usage(
        neighbors: list[WifiNeighborNetwork],
        own_channels: dict[str, tuple[int, str]] | None = None,
    ) -> tuple[list[ChannelUsageBucket], int, int, str, str]:
        buckets: list[ChannelUsageBucket] = []
        own_map = own_channels or {}

        # Non-overlapping RSSI interference scaling (~1 at -95 dBm, ~8 at -71 dBm, ~21 at -50 dBm)
        def _rssi_weight(rssi: int) -> float:
            clamped = max(-96, min(-25, rssi))
            return max(1.0, ((clamped + 96) ** 1.35) * 0.105)

        # 2.4 GHz (channels 1..13, recommend among standard non-overlapping 1, 6, 11)
        # Adjacent/partial overlap (dist 1..3) causes uncoordinated ACI collisions (no CSMA/CA preamble sharing),
        # so partial overlap weighs heavier than polite co-channel sharing on dist 0.
        ch2_list = list(range(1, 14))
        n2 = [n for n in neighbors if n.band == "2.4GHz" and not n.is_own]
        own2 = [n for n in neighbors if n.band == "2.4GHz" and n.is_own]
        live_2g_ch, live_2g_ssid = own_map.get("2.4GHz", (None, None))
        overlap_2g_weights = {0: 1.0, 1: 1.35, 2: 1.10, 3: 0.75, 4: 0.25}

        raw_2g_penalty: dict[int, float] = {}
        scores_2g: dict[int, int] = {}
        direct_2g_counts: dict[int, int] = {}
        for ch in ch2_list:
            direct = [n for n in n2 if n.channel == ch]
            direct_2g_counts[ch] = len(direct)
            own_here = live_2g_ssid if live_2g_ch == ch else next((n.ssid for n in own2 if n.channel == ch), None)
            penalty = sum(
                _rssi_weight(n.rssi) * overlap_2g_weights[abs(n.channel - ch)]
                for n in n2
                if abs(n.channel - ch) <= 4
            )
            raw_2g_penalty[ch] = penalty
            score = max(0, min(100, round(100 - penalty)))
            scores_2g[ch] = score
            buckets.append(
                ChannelUsageBucket(
                    band="2.4GHz",
                    channel=ch,
                    networks_count=len(direct),
                    max_rssi=max((n.rssi for n in direct), default=None),
                    own_ssid=own_here,
                    score=score,
                )
            )

        best_2g = min(
            (1, 6, 11),
            key=lambda c: (raw_2g_penalty.get(c, 9999.0), 0 if c == live_2g_ch else 1, c),
        )
        std_cmp = ", ".join(f"ch {c}: {scores_2g[c]}/100 ({direct_2g_counts[c]}x)" for c in (1, 6, 11))
        if live_2g_ch == best_2g:
            reason_2g = (
                f"Je zit al op het beste 2.4 GHz-kanaal (Kanaal {best_2g}, vrije score {scores_2g[best_2g]}/100). "
                f"Standaardkanalen: {std_cmp}."
            )
        elif live_2g_ch is not None and live_2g_ch not in (1, 6, 11):
            overlap_cnt = sum(1 for n in n2 if abs(n.channel - live_2g_ch) <= 3)
            reason_2g = (
                f"Kanaal {best_2g} ({direct_2g_counts[best_2g]}x direct, score {scores_2g[best_2g]}/100) is beter dan jouw kanaal {live_2g_ch} (score {scores_2g.get(live_2g_ch, 0)}/100): "
                f"kanaal {live_2g_ch} is 20 MHz breed (kanaal {max(1, live_2g_ch - 2)}–{min(13, live_2g_ch + 2)}) en pakt deels overlap mee van {overlap_cnt} buurnetwerken zonder nette CSMA/CA-afstemming. "
                f"Alleen 1, 6 en 11 overlappen elkaar niet ({std_cmp})."
            )
        elif live_2g_ch is not None:
            reason_2g = (
                f"Kanaal {best_2g} (score {scores_2g[best_2g]}/100, {direct_2g_counts[best_2g]}x) is rustiger dan jouw huidige kanaal {live_2g_ch} "
                f"(score {scores_2g.get(live_2g_ch, 0)}/100, {direct_2g_counts.get(live_2g_ch, 0)}x). Vergelijking: {std_cmp}."
            )
        else:
            reason_2g = f"Kanaal {best_2g} is het rustigste niet-overlappende 2.4 GHz-kanaal ({std_cmp})."

        # 5 GHz standard channels (account for 80MHz bonded blocks: [36-48], [52-64], [100-112], [132-140])
        # Also map 80MHz center frequencies (42->36-48, 58->52-64, 106->100-112, 138->132-140).
        ch5_list = [36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 132, 136, 140]
        block_ranges = {1: (36, 48), 2: (52, 64), 3: (100, 112), 4: (132, 140)}
        center_to_block = {42: 1, 58: 2, 106: 3, 138: 4}
        n5 = [n for n in neighbors if n.band == "5GHz" and not n.is_own]
        own5 = [n for n in neighbors if n.band == "5GHz" and n.is_own]
        live_5g_ch, live_5g_ssid = own_map.get("5GHz", (None, None))

        def _block5(c: int) -> int:
            if c in center_to_block:
                return center_to_block[c]
            if 36 <= c <= 48:
                return 1
            if 52 <= c <= 64:
                return 2
            if 100 <= c <= 112:
                return 3
            return 4

        live_5g_block = _block5(live_5g_ch) if live_5g_ch is not None else None
        raw_5g_penalty: dict[int, float] = {}
        scores_5g: dict[int, int] = {}
        block_counts: dict[int, int] = {1: 0, 2: 0, 3: 0, 4: 0}
        for b_id in block_counts:
            block_counts[b_id] = sum(1 for n in n5 if _block5(n.channel) == b_id)

        for ch in ch5_list:
            direct = [n for n in n5 if n.channel == ch]
            blk = _block5(ch)
            same_block = [n for n in n5 if _block5(n.channel) == blk]
            own_here = None
            if live_5g_ch == ch:
                own_here = live_5g_ssid
            elif live_5g_ch in center_to_block and live_5g_block == blk and ch == block_ranges[blk][0]:
                own_here = live_5g_ssid
            else:
                own_here = next((n.ssid for n in own5 if n.channel == ch), None)

            # Direct interference weighs full, bonded block overlap (40/80MHz neighbors) weighs 45%
            penalty = sum(_rssi_weight(n.rssi) for n in direct) + sum(
                _rssi_weight(n.rssi) * 0.45 for n in same_block if n.channel != ch
            )
            raw_5g_penalty[ch] = penalty
            score = max(0, min(100, round(100 - penalty)))
            scores_5g[ch] = score
            buckets.append(
                ChannelUsageBucket(
                    band="5GHz",
                    channel=ch,
                    networks_count=len(direct),
                    max_rssi=max((n.rssi for n in direct), default=None),
                    own_ssid=own_here,
                    score=score,
                )
            )

        best_5g = min(
            ch5_list,
            key=lambda c: (
                raw_5g_penalty.get(c, 9999.0),
                0 if c == live_5g_ch else 1,
                0 if _block5(c) == 1 else 1,
                c,
            ),
        )
        best_blk = _block5(best_5g)
        b_lo, b_hi = block_ranges[best_blk]
        dfs_note = " (DFS-kanaal: na toepassen wacht 5 GHz ~60 sec op radarcheck)" if best_5g >= 52 else " (non-DFS, direct actief)"
        if live_5g_block is not None:
            o_lo, o_hi = block_ranges[live_5g_block]
            if live_5g_block == best_blk and raw_5g_penalty.get(live_5g_ch or best_5g, 9999.0) <= raw_5g_penalty[best_5g] + 1e-6:
                reason_5g = f"Je zit al in het rustigste 5 GHz-blok ({o_lo}–{o_hi}, {block_counts[best_blk]} buurnetwerken, score {scores_5g[best_5g]}/100)."
            else:
                reason_5g = (
                    f"80 MHz-blok {b_lo}–{b_hi} (kanaal {best_5g}) heeft {block_counts[best_blk]} buurnetwerken (score {scores_5g[best_5g]}/100), "
                    f"tegenover {block_counts[live_5g_block]} buurnetwerken in jouw huidige blok {o_lo}–{o_hi}{dfs_note}."
                )
        else:
            reason_5g = f"80 MHz-blok {b_lo}–{b_hi} (kanaal {best_5g}) heeft de minste drukte ({block_counts[best_blk]} buurnetwerken, score {scores_5g[best_5g]}/100){dfs_note}."

        return buckets, best_2g, best_5g, reason_2g, reason_5g

    async def wake_on_lan(self, mac: str) -> None:
        if not MAC_REGEX.match(mac):
            raise ValueError(f"Invalid MAC address: {mac}")
        await self._run_command(f"ether-wake -i br0 {mac}")

    async def restart_service(self, service: str) -> None:
        if service not in ALLOWED_SERVICES:
            raise ValueError(f"Service not allowed: {service}")
        await self._run_command(f"service restart_{service}")

    @staticmethod
    def _parse_vpn_meta(lines: list[str]) -> dict[str, dict]:
        meta: dict[str, dict] = {}
        rgw_map = {"0": "none", "1": "all", "2": "vpndirector"}
        for line in lines:
            parts = line.split("|")
            if not parts:
                continue
            tag = parts[0]
            if tag == "OVPNC" and len(parts) >= 10:
                u = _to_int(parts[1], 1) or 1
                addr = parts[2].strip()
                port = _to_int(parts[3])
                proto = parts[4].strip() or "udp"
                desc = parts[5].strip()
                user = parts[6].strip()
                rgw = rgw_map.get(parts[7].strip(), "vpndirector")
                has_ca = parts[9].strip() == "1"
                is_default_desc = desc.lower() in {"", f"client {u}", f"openvpn client {u}"}
                configured = bool(addr or has_ca or not is_default_desc)
                meta[f"ovpnc_{u}"] = {
                    "configured": configured,
                    "supported": True,
                    "description": None if is_default_desc else desc,
                    "remote": f"{addr}:{port}" if addr and port else (addr or None),
                    "protocol": proto if configured else None,
                    "port": port,
                    "username": user or None,
                    "routing_mode": rgw,
                }
            elif tag == "WGC" and len(parts) >= 8:
                u = _to_int(parts[1], 1) or 1
                desc = parts[3].strip()
                ep_addr = parts[4].strip()
                ep_port = _to_int(parts[5])
                wg_ip = parts[6].strip()
                has_key = parts[7].strip() == "1"
                is_default_desc = desc.lower() in {"", f"client {u}", f"wireguard client {u}"}
                configured = bool(ep_addr or has_key or not is_default_desc)
                meta[f"wgc_{u}"] = {
                    "configured": configured,
                    "supported": True,
                    "description": None if is_default_desc else desc,
                    "remote": f"{ep_addr}:{ep_port}" if ep_addr and ep_port else (ep_addr or None),
                    "protocol": "wireguard" if configured else None,
                    "port": ep_port,
                    "ip": wg_ip or None,
                    "routing_mode": "vpndirector",
                }
            elif tag == "OVPNS" and len(parts) >= 12:
                u = _to_int(parts[1], 1) or 1
                en = parts[2].strip() == "1"
                port = _to_int(parts[3]) or 1194
                proto = parts[4].strip() or "udp"
                sn = parts[5].strip() or "10.8.0.0"
                nm = parts[6].strip() or "255.255.255.0"
                has_ca = parts[11].strip() == "1"
                users = [
                    item.split(">")[0].strip()
                    for item in parts[10].split("<")
                    if ">" in item and item.split(">")[0].strip()
                ]
                configured = bool(en or (u == 1 and has_ca) or users)
                meta[f"ovpns_{u}"] = {
                    "configured": configured,
                    "supported": True,
                    "protocol": proto.replace("-server", ""),
                    "port": port,
                    "subnet": f"{sn} ({nm})" if sn else None,
                    "remote": f"{proto.replace('-server', '').upper()} :{port}",
                    "can_export_config": bool(has_ca or en),
                    "server_users": users,
                }
            elif tag == "WGS" and len(parts) >= 6:
                en = parts[2].strip() == "1"
                port = _to_int(parts[3]) or 51820
                addr = parts[4].strip() or "10.6.0.1/32"
                has_pub = parts[5].strip() == "1"
                configured = bool(en)
                meta["wgs_1"] = {
                    "configured": configured,
                    "supported": True,
                    "protocol": "wireguard",
                    "port": port,
                    "ip": addr,
                    "remote": f"UDP :{port}",
                    "can_export_config": bool(has_pub or en),
                }
        return meta

    @staticmethod
    def _extract_ovpn_block(raw: str, tag: str) -> str:
        m = re.search(rf"<{tag}>(.*?)</{tag}>", raw, re.DOTALL | re.IGNORECASE)
        return m.group(1).strip() if m else ""

    @staticmethod
    def _parse_ovpn_text(raw: str) -> dict[str, str]:
        out: dict[str, str] = {}
        for line in raw.splitlines():
            clean = line.strip()
            if not clean or clean.startswith("#") or clean.startswith(";"):
                continue
            low = clean.lower()
            if low.startswith("remote "):
                parts = clean.split()
                if len(parts) >= 2:
                    out["remote"] = parts[1]
                if len(parts) >= 3 and parts[2].isdigit():
                    out["port"] = parts[2]
            elif low.startswith("proto "):
                p = clean.split()[1].lower()
                out["proto"] = "tcp-client" if "tcp" in p else "udp"
            elif low.startswith("cipher ") or low.startswith("data-ciphers "):
                out["cipher"] = clean.split()[1]
        for tag in ("ca", "cert", "key", "tls-auth", "tls-crypt"):
            blk = SshService._extract_ovpn_block(raw, tag)
            if blk:
                out[tag] = blk
        return out

    @staticmethod
    def _parse_wg_conf(raw: str) -> dict[str, str]:
        out: dict[str, str] = {}
        for line in raw.splitlines():
            clean = line.strip()
            if not clean or clean.startswith("#") or clean.startswith("["):
                continue
            if "=" not in clean:
                continue
            k, _, v = clean.partition("=")
            kl = k.strip().lower()
            val = v.strip()
            if kl == "privatekey":
                out["priv"] = val
            elif kl == "address":
                out["addr"] = val.split(",")[0].strip()
            elif kl == "dns":
                out["dns"] = val.split(",")[0].strip()
            elif kl == "publickey":
                out["ppub"] = val
            elif kl == "presharedkey":
                out["psk"] = val
            elif kl == "allowedips":
                out["aips"] = val
            elif kl == "endpoint":
                if ":" in val:
                    host, _, port = val.rpartition(":")
                    out["ep_addr"] = host.strip("[] ")
                    out["ep_port"] = port.strip()
                else:
                    out["ep_addr"] = val
        return out

    async def upsert_vpn_config(self, req: VpnConfigUpsertRequest) -> str:
        unit = req.unit
        if unit is None and req.id and "_" in req.id:
            unit = _to_int(req.id.partition("_")[2])

        if req.kind == "openvpn_client":
            u = unit or 1
            if not 1 <= u <= 5:
                raise ValueError("OpenVPN Client slot moet 1 t/m 5 zijn.")
            parsed = self._parse_ovpn_text(req.raw_config) if req.raw_config.strip() else {}
            addr = _clean_nvram_text(req.remote.strip() or parsed.get("remote", ""), 128)
            if not addr:
                raise ValueError("Serveradres (of geldig .ovpn bestand) is verplicht.")
            port = req.port or _to_int(parsed.get("port")) or 1194
            proto_raw = (req.protocol or parsed.get("proto") or "udp").lower()
            proto = "tcp-client" if "tcp" in proto_raw else "udp"
            desc = _clean_nvram_text(req.description or addr, 48)
            rgw = {"none": "0", "all": "1", "vpndirector": "2"}.get(req.routing_mode, "2")

            cmds = [
                f"nvram set vpn_client{u}_desc={shlex.quote(desc)}",
                f"nvram set vpn_client{u}_addr={shlex.quote(addr)}",
                f"nvram set vpn_client{u}_port={port}",
                f"nvram set vpn_client{u}_proto={shlex.quote(proto)}",
                f"nvram set vpn_client{u}_rgw={rgw}",
                "mkdir -p /jffs/openvpn",
            ]
            if req.username.strip():
                cmds.append(f"nvram set vpn_client{u}_username={shlex.quote(_clean_nvram_text(req.username, 64))}")
                cmds.append(f"nvram set vpn_client{u}_userauth=1")
            if req.password.strip():
                cmds.append(f"nvram set vpn_client{u}_password={shlex.quote(_clean_nvram_text(req.password, 64))}")
            if parsed.get("cipher"):
                cmds.append(f"nvram set vpn_client{u}_cipher={shlex.quote(_clean_nvram_text(parsed['cipher'], 32))}")

            cert_map = {
                "ca": f"/jffs/openvpn/vpn_crt_client{u}_ca",
                "cert": f"/jffs/openvpn/vpn_crt_client{u}_crt",
                "key": f"/jffs/openvpn/vpn_crt_client{u}_key",
                "tls-auth": f"/jffs/openvpn/vpn_crt_client{u}_static",
                "tls-crypt": f"/jffs/openvpn/vpn_crt_client{u}_static",
            }
            for tag, path in cert_map.items():
                if parsed.get(tag):
                    b64 = base64.b64encode((parsed[tag] + "\n").encode("utf-8")).decode("ascii")
                    cmds.append(f"printf '%s' {shlex.quote(b64)} | base64 -d > {path}")
            if parsed.get("tls-crypt"):
                cmds.append(f"nvram set vpn_client{u}_hmac=3")
            elif parsed.get("tls-auth"):
                cmds.append(f"nvram set vpn_client{u}_hmac=1")

            cmds.append("nvram commit")
            cmds.append(f"service {'restart' if req.enabled else 'stop'}_vpnclient{u}")
            await self._run_command(" && ".join(cmds), timeout=20)
            return f"ovpnc_{u}"

        if req.kind == "wireguard_client":
            u = unit or 1
            if not 1 <= u <= 5:
                raise ValueError("WireGuard Client slot moet 1 t/m 5 zijn.")
            parsed = self._parse_wg_conf(req.raw_config) if req.raw_config.strip() else {}
            ep_addr = _clean_nvram_text(req.remote.strip() or parsed.get("ep_addr", ""), 128)
            if not ep_addr:
                raise ValueError("Endpoint adres (of geldig .conf bestand) is verplicht.")
            ep_port = req.port or _to_int(parsed.get("ep_port")) or 51820
            desc = _clean_nvram_text(req.description or ep_addr, 48)

            cmds = [
                f"nvram set wgc{u}_desc={shlex.quote(desc)}",
                f"nvram set wgc{u}_ep_addr={shlex.quote(ep_addr)}",
                f"nvram set wgc{u}_ep_port={ep_port}",
                f"nvram set wgc{u}_enable={'1' if req.enabled else '0'}",
                f"nvram set wgc{u}_nat=1",
            ]
            if parsed.get("addr"):
                cmds.append(f"nvram set wgc{u}_addr={shlex.quote(parsed['addr'])}")
            if parsed.get("priv"):
                cmds.append(f"nvram set wgc{u}_priv={shlex.quote(parsed['priv'])}")
            if parsed.get("ppub"):
                cmds.append(f"nvram set wgc{u}_ppub={shlex.quote(parsed['ppub'])}")
            if parsed.get("psk"):
                cmds.append(f"nvram set wgc{u}_psk={shlex.quote(parsed['psk'])}")
            if parsed.get("dns"):
                cmds.append(f"nvram set wgc{u}_dns={shlex.quote(parsed['dns'])}")
            if parsed.get("aips"):
                cmds.append(f"nvram set wgc{u}_aips={shlex.quote(parsed['aips'])}")
            cmds.append("nvram commit")
            cmds.append(f"service {'restart' if req.enabled else 'stop'}_wgc")
            await self._run_command(" && ".join(cmds), timeout=20)
            return f"wgc_{u}"

        if req.kind == "openvpn_server":
            u = unit or 1
            if not 1 <= u <= 2:
                raise ValueError("OpenVPN Server slot moet 1 of 2 zijn.")
            port = req.port or 1194
            if not 1 <= port <= 65535:
                raise ValueError("Ongeldige poort (1-65535).")
            proto = "tcp-server" if "tcp" in req.protocol.lower() else "udp"
            sn = _validate_ip(req.subnet or "10.8.0.0")
            nm = _validate_ip(req.netmask or "255.255.255.0")

            cmds = [
                f"nvram set vpn_server{u}_port={port}",
                f"nvram set vpn_server{u}_proto={shlex.quote(proto)}",
                f"nvram set vpn_server{u}_sn={shlex.quote(sn)}",
                f"nvram set vpn_server{u}_nm={shlex.quote(nm)}",
                f"nvram set vpn_server{u}_c2c={'1' if req.client_to_client else '0'}",
                f"nvram set vpn_server{u}_plan={'1' if req.push_lan else '0'}",
                f"nvram set vpn_server{u}_pdns={'1' if req.push_dns else '0'}",
                f"nvram set vpn_server{u}_enable={'1' if req.enabled else '0'}",
            ]
            if req.username.strip() and req.password.strip():
                clean_u = _clean_nvram_text(req.username, 32)
                clean_p = _clean_nvram_text(req.password, 48)
                cur_raw = await self._run_command(f"nvram get vpn_server{u}_userlist 2>/dev/null || true")
                entries = [e for e in cur_raw.split("<") if ">" in e and not e.startswith(f"{clean_u}>")]
                entries.append(f"{clean_u}>{clean_p}")
                userlist = "<" + "<".join(entries)
                cmds.append(f"nvram set vpn_server{u}_userlist={shlex.quote(userlist)}")
                cmds.append(f"nvram set vpn_server{u}_userpass_auth=1")
            cmds.append("nvram commit")
            cmds.append(f"service {'restart' if req.enabled else 'stop'}_vpnserver{u}")
            await self._run_command(" && ".join(cmds), timeout=20)
            return f"ovpns_{u}"

        if req.kind == "wireguard_server":
            port = req.port or 51820
            cmds = [
                f"nvram set wgs_port={port}",
                f"nvram set wgs_lanaccess={'1' if req.push_lan else '0'}",
                f"nvram set wgs_enable={'1' if req.enabled else '0'}",
                "nvram commit",
                f"service {'restart' if req.enabled else 'stop'}_wgs",
            ]
            await self._run_command(" && ".join(cmds), timeout=20)
            return "wgs_1"

        raise ValueError(f"Onbekend VPN-type: {req.kind}")

    async def add_vpn_server_user(self, vpn_id: str, username: str, password: str) -> list[str]:
        prefix, _, unit_str = vpn_id.partition("_")
        u = _to_int(unit_str, 1) or 1
        if prefix != "ovpns" or u not in (1, 2):
            raise ValueError("Gebruikersbeheer geldt voor OpenVPN Server 1 of 2.")
        clean_u = _clean_nvram_text(username, 32)
        clean_p = _clean_nvram_text(password, 48)
        if not clean_u or not clean_p:
            raise ValueError("Gebruikersnaam en wachtwoord zijn verplicht.")

        cur_raw = await self._run_command(f"nvram get vpn_server{u}_userlist 2>/dev/null || true")
        entries = [e for e in cur_raw.split("<") if ">" in e and not e.startswith(f"{clean_u}>")]
        entries.append(f"{clean_u}>{clean_p}")
        userlist = "<" + "<".join(entries)
        en = (await self._run_command(f"nvram get vpn_server{u}_enable 2>/dev/null || true")).strip() == "1"
        cmds = [
            f"nvram set vpn_server{u}_userlist={shlex.quote(userlist)}",
            f"nvram set vpn_server{u}_userpass_auth=1",
            "nvram commit",
        ]
        if en:
            cmds.append(f"service restart_vpnserver{u}")
        await self._run_command(" && ".join(cmds), timeout=20)
        return [e.split(">")[0].strip() for e in entries if e.split(">")[0].strip()]

    async def remove_vpn_server_user(self, vpn_id: str, username: str) -> list[str]:
        prefix, _, unit_str = vpn_id.partition("_")
        u = _to_int(unit_str, 1) or 1
        if prefix != "ovpns" or u not in (1, 2):
            raise ValueError("Gebruikersbeheer geldt voor OpenVPN Server 1 of 2.")
        clean_u = _clean_nvram_text(username, 32)
        cur_raw = await self._run_command(f"nvram get vpn_server{u}_userlist 2>/dev/null || true")
        entries = [e for e in cur_raw.split("<") if ">" in e and e.split(">")[0].strip() != clean_u]
        userlist = ("<" + "<".join(entries)) if entries else ""
        en = (await self._run_command(f"nvram get vpn_server{u}_enable 2>/dev/null || true")).strip() == "1"
        cmds = [
            f"nvram set vpn_server{u}_userlist={shlex.quote(userlist)}",
            "nvram commit",
        ]
        if en:
            cmds.append(f"service restart_vpnserver{u}")
        await self._run_command(" && ".join(cmds), timeout=20)
        return [e.split(">")[0].strip() for e in entries if e.split(">")[0].strip()]

    async def delete_vpn_config(self, vpn_id: str) -> None:
        prefix, _, unit_str = vpn_id.partition("_")
        u = _to_int(unit_str, 1) or 1
        if prefix == "ovpnc" and 1 <= u <= 5:
            cmds = [
                f"service stop_vpnclient{u}",
                f"nvram set vpn_client{u}_addr=''",
                f"nvram set vpn_client{u}_desc=''",
                f"nvram set vpn_client{u}_username=''",
                f"nvram set vpn_client{u}_password=''",
                f"nvram set vpn_client{u}_state=0",
                f"rm -f /jffs/openvpn/vpn_crt_client{u}_*",
                "nvram commit",
            ]
        elif prefix == "wgc" and 1 <= u <= 5:
            cmds = [
                f"nvram set wgc{u}_enable=0",
                f"nvram set wgc{u}_desc=''",
                f"nvram set wgc{u}_ep_addr=''",
                f"nvram set wgc{u}_ep_port=''",
                f"nvram set wgc{u}_priv=''",
                f"nvram set wgc{u}_ppub=''",
                "nvram commit",
                "service restart_wgc",
            ]
        elif prefix == "ovpns" and 1 <= u <= 2:
            cmds = [
                f"service stop_vpnserver{u}",
                f"nvram set vpn_server{u}_enable=0",
                "nvram commit",
            ]
        elif prefix == "wgs":
            cmds = [
                "service stop_wgs",
                "nvram set wgs_enable=0",
                "nvram commit",
            ]
        else:
            raise ValueError(f"Onbekend VPN-slot: {vpn_id}")
        await self._run_command(" ; ".join(cmds), timeout=15)

    async def export_vpn_config(self, vpn_id: str, fallback_wan_ip: str | None = None) -> tuple[str, str, str]:
        prefix, _, unit_str = vpn_id.partition("_")
        u = _to_int(unit_str, 1) or 1

        if prefix == "ovpns" and 1 <= u <= 2:
            cmd = (
                f"echo '===PREBUILT==='; cat /tmp/etc/openvpn/server{u}/client.ovpn 2>/dev/null || true; "
                "echo '===META==='; "
                f"echo \"proto=$(nvram get vpn_server{u}_proto 2>/dev/null)\"; "
                f"echo \"port=$(nvram get vpn_server{u}_port 2>/dev/null)\"; "
                f"echo \"cipher=$(nvram get vpn_server{u}_cipher 2>/dev/null)\"; "
                f"echo \"ncp=$(nvram get vpn_server{u}_ncp_ciphers 2>/dev/null)\"; "
                f"echo \"digest=$(nvram get vpn_server{u}_digest 2>/dev/null)\"; "
                f"echo \"hmac=$(nvram get vpn_server{u}_hmac 2>/dev/null)\"; "
                f"echo \"userpass=$(nvram get vpn_server{u}_userpass_auth 2>/dev/null)\"; "
                f"echo \"userlist=$(nvram get vpn_server{u}_userlist 2>/dev/null)\"; "
                "echo \"ddns_en=$(nvram get ddns_enable_x 2>/dev/null)\"; "
                "echo \"ddns_host=$(nvram get ddns_hostname_x 2>/dev/null)\"; "
                "echo \"wan_ip=$(nvram get wan0_ipaddr 2>/dev/null)\"; "
                "for part in ca client_crt client_key static; do "
                "echo \"===CRT_${part}===\"; "
                f"cat /jffs/openvpn/vpn_crt_server{u}_${{part}} 2>/dev/null || nvram get vpn_crt_server{u}_${{part}} 2>/dev/null || true; "
                "done"
            )
            raw = await self._run_command(cmd, timeout=15)
            secs: dict[str, list[str]] = {}
            cur: str | None = None
            for line in raw.splitlines():
                if line.startswith("===") and line.endswith("==="):
                    cur = line.strip("=")
                    secs[cur] = []
                elif cur is not None:
                    secs[cur].append(line)

            prebuilt = "\n".join(secs.get("PREBUILT", [])).strip()
            if prebuilt and "<ca>" in prebuilt.lower():
                has_users = any(
                    l.startswith("userpass=1") or (l.startswith("userlist=") and ">" in l)
                    for l in secs.get("META", [])
                )
                if has_users and "auth-user-pass" not in prebuilt.lower():
                    prebuilt = prebuilt.replace("<ca>", "auth-user-pass\n<ca>", 1)
                return f"asus_openvpn_server{u}.ovpn", prebuilt + "\n", "ovpn"

            meta_nv: dict[str, str] = {}
            for line in secs.get("META", []):
                if "=" in line:
                    k, _, v = line.partition("=")
                    meta_nv[k.strip()] = v.strip()

            host = (
                meta_nv.get("ddns_host")
                if meta_nv.get("ddns_en") == "1" and meta_nv.get("ddns_host")
                else (meta_nv.get("wan_ip") or fallback_wan_ip or self.config.router_host)
            )
            port = meta_nv.get("port") or "1194"
            proto_raw = meta_nv.get("proto") or "udp"
            proto = "tcp-client" if "tcp" in proto_raw else "udp"
            ca = "\n".join(secs.get("CRT_ca", [])).strip()
            cert = "\n".join(secs.get("CRT_client_crt", [])).strip()
            key = "\n".join(secs.get("CRT_client_key", [])).strip()
            static_key = "\n".join(secs.get("CRT_static", [])).strip()
            if not ca:
                raise RuntimeError(
                    f"Geen OpenVPN Server {u} certificaten gevonden op router. Zet de server eerst één keer aan in de router."
                )

            lines = [
                "client",
                "dev tun",
                f"proto {proto}",
                f"remote {host} {port}",
                "resolv-retry infinite",
                "nobind",
                "persist-key",
                "persist-tun",
                "remote-cert-tls server",
                f"cipher {meta_nv.get('cipher') or 'AES-128-CBC'}",
            ]
            if meta_nv.get("ncp"):
                lines.append(f"data-ciphers {meta_nv['ncp']}")
            if meta_nv.get("digest"):
                lines.append(f"auth {meta_nv['digest']}")
            if meta_nv.get("userpass") == "1":
                lines.append("auth-user-pass")
            lines.extend(["<ca>", ca, "</ca>"])
            if cert and key:
                lines.extend(["<cert>", cert, "</cert>", "<key>", key, "</key>"])
            if static_key:
                hmac = meta_nv.get("hmac") or "1"
                if hmac == "3":
                    lines.extend(["<tls-crypt>", static_key, "</tls-crypt>"])
                elif hmac in {"0", "1"}:
                    lines.append(f"key-direction {'1' if hmac == '0' else '0'}")
                    lines.extend(["<tls-auth>", static_key, "</tls-auth>"])
            return f"asus_openvpn_server{u}.ovpn", "\n".join(lines) + "\n", "ovpn"

        if prefix == "wgs":
            cmd = (
                "for k in wgs_port wgs_dns wgs_pub wgs_c1_priv wgs_c1_addr wgs_c1_psk wgs_c1_aips ddns_enable_x ddns_hostname_x wan0_ipaddr; do "
                "echo \"$k=$(nvram get $k 2>/dev/null)\"; done"
            )
            raw = await self._run_command(cmd, timeout=10)
            kv: dict[str, str] = {}
            for line in raw.splitlines():
                if "=" in line:
                    k, _, v = line.partition("=")
                    kv[k.strip()] = v.strip()
            if not kv.get("wgs_pub") or not kv.get("wgs_c1_priv"):
                raise RuntimeError("WireGuard Server (of eerste client) heeft nog geen sleutels gegenereerd.")
            host = (
                kv.get("ddns_hostname_x")
                if kv.get("ddns_enable_x") == "1" and kv.get("ddns_hostname_x")
                else (kv.get("wan0_ipaddr") or fallback_wan_ip or self.config.router_host)
            )
            lines = [
                "[Interface]",
                f"PrivateKey = {kv['wgs_c1_priv']}",
                f"Address = {kv.get('wgs_c1_addr') or '10.6.0.2/32'}",
                f"DNS = {kv.get('wgs_dns') or '192.168.50.189'}",
                "",
                "[Peer]",
                f"PublicKey = {kv['wgs_pub']}",
            ]
            if kv.get("wgs_c1_psk"):
                lines.append(f"PresharedKey = {kv['wgs_c1_psk']}")
            lines.extend([
                f"AllowedIPs = {kv.get('wgs_c1_aips') or '0.0.0.0/0, ::/0'}",
                f"Endpoint = {host}:{kv.get('wgs_port') or '51820'}",
                "PersistentKeepalive = 25",
            ])
            return "asus_wireguard.conf", "\n".join(lines) + "\n", "conf"

        raise ValueError("Alleen VPN Servers kunnen een client-configuratiebestand exporteren.")
