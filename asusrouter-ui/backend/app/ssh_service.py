from __future__ import annotations

import asyncio
import hashlib
from pathlib import Path
import re
from typing import Optional

import asyncssh

from .config import AppConfig
from .models import SshStatus, VpnDirectorRule


MAC_REGEX = re.compile(r"^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$")
ALLOWED_SERVICES = {"wireless", "firewall", "httpd", "dnsmasq", "wan"}
KNOWN_HOST_PATH = Path("/data/ssh_known_host.pub")


def _normalize_private_key(raw: str) -> str:
    text = raw.strip()
    if "\\n" in text and "\n" not in text:
        text = text.replace("\\n", "\n")
    return text + "\n"


def _fingerprint(key: asyncssh.SSHKey) -> str:
    digest = hashlib.sha256(key.encode_ssh_public().encode("utf-8")).hexdigest()[:24]
    return f"SHA256:{digest}"


class SshService:
    """Optional LAN-only SSH helper for Asuswrt-Merlin extras."""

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
            "connect_timeout": 6,
        }
        if self.config.ssh_private_key.strip():
            key_str = _normalize_private_key(self.config.ssh_private_key)
            kwargs["client_keys"] = [asyncssh.import_private_key(key_str)]
        elif self.config.ssh_password:
            kwargs["password"] = self.config.ssh_password
        return kwargs

    async def _run_command(self, command: str, timeout: int = 8) -> str:
        if not self.config.ssh_enabled:
            raise RuntimeError("SSH is disabled in add-on configuration.")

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
            pub = server_key.export_public_key().decode("utf-8").strip()
            if KNOWN_HOST_PATH.exists():
                pinned = KNOWN_HOST_PATH.read_text(encoding="utf-8").strip()
                if pinned and pinned != pub:
                    raise RuntimeError(
                        "Router SSH host key changed! Verify your LAN router before re-trusting."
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
            "wl -i eth7 phy_tempsense 2>/dev/null"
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
        # Merlin format: <enabled>description>local_ip>remote_ip>iface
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

        temps = self._parse_temps(sections.get("TEMPS", []))
        return {
            "entware": entware,
            "extendno": extendno,
            "vpn_director_rules": rules,
            **temps,
        }

    @staticmethod
    def _parse_temps(lines: list[str]) -> dict:
        result: dict[str, float] = {}
        if not lines:
            return result
        # First line from thermal_zone0 is usually millidegrees C
        try:
            raw_cpu = float(lines[0])
            result["temp_cpu"] = round(raw_cpu / 1000.0 if raw_cpu > 200 else raw_cpu, 1)
        except (ValueError, IndexError):
            pass

        # Broadcom wl phy_tempsense: "<raw> (0x..)" -> approx (raw / 2) + 20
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

    async def get_syslog(self, lines: int = 120) -> list[str]:
        safe_lines = max(10, min(500, int(lines)))
        output = await self._run_command(f"tail -n {safe_lines} /tmp/syslog.log 2>/dev/null || true")
        return [line for line in output.splitlines() if line.strip()]

    async def wake_on_lan(self, mac: str) -> None:
        if not MAC_REGEX.match(mac):
            raise ValueError(f"Invalid MAC address: {mac}")
        await self._run_command(f"ether-wake -i br0 {mac}")

    async def restart_service(self, service: str) -> None:
        if service not in ALLOWED_SERVICES:
            raise ValueError(f"Service not allowed: {service}")
        await self._run_command(f"service restart_{service}")
