from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
import random
from .models import (
    ClientDevice,
    ConnectionInfo,
    MeshNode,
    PortForwardRule,
    RouterSnapshot,
    SshStatus,
    SystemMetrics,
    TelemetryPoint,
    VpnDirectorRule,
    VpnItem,
    WanInfo,
    WlanNetwork,
)


class DemoRouterSimulator:
    """Interactive RT-AX88U Asuswrt-Merlin simulator for preview & unconfigured mode."""

    def __init__(self) -> None:
        self.led_enabled = True
        self.tick = 0
        self.start_time = datetime.now(timezone.utc) - timedelta(days=14, hours=7, minutes=22)

        self.wlans: list[WlanNetwork] = [
            WlanNetwork(
                id="2g_0",
                band="2.4GHz",
                slot=0,
                ssid="HomeNet_IoT",
                enabled=True,
                is_guest=False,
                auth_mode="WPA2-Personal",
                password="demo-iot-password",
                clients_count=5,
                channel=6,
                bandwidth="20/40 MHz",
            ),
            WlanNetwork(
                id="5g_0",
                band="5GHz",
                slot=0,
                ssid="HomeNet_5G",
                enabled=True,
                is_guest=False,
                auth_mode="WPA2/WPA3-Personal",
                password="demo-5g-password",
                clients_count=6,
                channel=100,
                bandwidth="160 MHz",
            ),
            WlanNetwork(
                id="2g_1",
                band="2.4GHz",
                slot=1,
                ssid="HomeNet_Gasten",
                enabled=True,
                is_guest=True,
                auth_mode="WPA2-Personal",
                password="WelkomBijOns2026",
                clients_count=1,
                channel=6,
                bandwidth="20/40 MHz",
            ),
            WlanNetwork(
                id="5g_1",
                band="5GHz",
                slot=1,
                ssid="HomeNet_Gasten_5G",
                enabled=False,
                is_guest=True,
                auth_mode="WPA2-Personal",
                password="WelkomBijOns2026",
                clients_count=0,
                channel=100,
                bandwidth="80 MHz",
            ),
        ]

        self.vpns: list[VpnItem] = [
            VpnItem(
                id="wgc_1",
                unit=1,
                kind="wireguard_client",
                name="WireGuard Privacy NL",
                enabled=True,
                state="connected",
                ip="10.64.18.42",
                remote="nl-ams-wg-01.protonvpn.net:51820",
                rx_mbps=42.8,
                tx_mbps=6.4,
                description="Alleen NAS & download-VLAN via VPN Director",
            ),
            VpnItem(
                id="wgs_1",
                unit=1,
                kind="wireguard_server",
                name="Thuis VPN Server (WireGuard)",
                enabled=True,
                state="running",
                ip="10.6.0.1/24",
                remote="Poort 51820 UDP",
                rx_mbps=1.2,
                tx_mbps=0.8,
                description="Veilige toegang buitenshuis naar LAN",
            ),
            VpnItem(
                id="ovpnc_1",
                unit=1,
                kind="openvpn_client",
                name="OpenVPN Backup Tunnel",
                enabled=False,
                state="disconnected",
                ip=None,
                remote="de-fra.ovpn.example:1194",
                description="Uitgeschakeld (standby)",
            ),
            VpnItem(
                id="ovpns_1",
                unit=1,
                kind="openvpn_server",
                name="OpenVPN Server 1",
                enabled=False,
                state="stopped",
                ip="10.8.0.1/24",
                remote="Poort 1194 UDP",
            ),
        ]

        self.clients: list[ClientDevice] = [
            ClientDevice(
                mac="E4:5F:01:8A:22:10",
                name="Home Assistant Yellow",
                ip="192.168.1.10",
                connection_type="wired",
                node_mac="04:D4:C4:AA:88:01",
                tx_rate_mbps=1000,
                rx_rate_mbps=1000,
                rx_mbps=1.8,
                tx_mbps=0.6,
                vendor="Raspberry Pi Trading",
            ),
            ClientDevice(
                mac="00:11:32:9C:44:B1",
                name="Synology DS923+ NAS",
                ip="192.168.1.20",
                connection_type="wired",
                node_mac="04:D4:C4:AA:88:01",
                tx_rate_mbps=1000,
                rx_rate_mbps=1000,
                rx_mbps=68.4,
                tx_mbps=14.2,
                vendor="Synology Incorporated",
            ),
            ClientDevice(
                mac="F0:18:98:41:C3:02",
                name="MacBook Pro Vince",
                ip="192.168.1.45",
                connection_type="5GHz",
                node_mac="04:D4:C4:AA:88:01",
                rssi=-48,
                tx_rate_mbps=1201,
                rx_rate_mbps=1080,
                rx_mbps=24.1,
                tx_mbps=3.7,
                vendor="Apple, Inc.",
            ),
            ClientDevice(
                mac="7C:2A:31:70:1B:9E",
                name="Game PC Desktop",
                ip="192.168.1.50",
                connection_type="wired",
                node_mac="04:D4:C4:AA:88:01",
                tx_rate_mbps=2500,
                rx_rate_mbps=2500,
                rx_mbps=112.5,
                tx_mbps=8.9,
                vendor="Intel Corporate",
            ),
            ClientDevice(
                mac="A4:83:E7:29:F4:8D",
                name="iPhone 16 Pro",
                ip="192.168.1.62",
                connection_type="5GHz",
                node_mac="04:D4:C4:AA:88:01",
                rssi=-54,
                tx_rate_mbps=960,
                rx_rate_mbps=864,
                rx_mbps=8.3,
                tx_mbps=1.4,
                vendor="Apple, Inc.",
            ),
            ClientDevice(
                mac="D8:3A:DD:11:50:77",
                name="LG OLED TV Woonkamer",
                ip="192.168.1.70",
                connection_type="5GHz",
                node_mac="04:D4:C4:AA:88:01",
                rssi=-59,
                tx_rate_mbps=866,
                rx_rate_mbps=780,
                rx_mbps=31.0,
                tx_mbps=0.5,
                vendor="LG Electronics",
            ),
            ClientDevice(
                mac="3C:71:BF:90:12:4A",
                name="Slimme Meter P1",
                ip="192.168.1.112",
                connection_type="2.4GHz",
                node_mac="04:D4:C4:AA:88:01",
                rssi=-63,
                tx_rate_mbps=72,
                rx_rate_mbps=65,
                rx_mbps=0.02,
                tx_mbps=0.04,
                vendor="Espressif Inc.",
            ),
            ClientDevice(
                mac="54:60:09:AA:31:5C",
                name="Sonos Beam Woonkamer",
                ip="192.168.1.115",
                connection_type="5GHz",
                node_mac="04:D4:C4:AA:88:02",
                rssi=-52,
                tx_rate_mbps=433,
                rx_rate_mbps=433,
                rx_mbps=2.4,
                tx_mbps=0.2,
                vendor="Sonos, Inc.",
            ),
            ClientDevice(
                mac="B8:27:EB:61:9E:04",
                name="Deurbel Camera Voordeur",
                ip="192.168.1.121",
                connection_type="2.4GHz",
                node_mac="04:D4:C4:AA:88:02",
                rssi=-68,
                tx_rate_mbps=144,
                rx_rate_mbps=130,
                rx_mbps=0.4,
                tx_mbps=4.8,
                vendor="Reolink / Espressif",
            ),
            ClientDevice(
                mac="48:E7:29:14:8C:6B",
                name="iPad Kinderen",
                ip="192.168.1.88",
                connection_type="5GHz",
                node_mac="04:D4:C4:AA:88:01",
                rssi=-61,
                tx_rate_mbps=720,
                rx_rate_mbps=650,
                rx_mbps=5.6,
                tx_mbps=0.4,
                vendor="Apple, Inc.",
            ),
            ClientDevice(
                mac="98:FA:9B:33:10:FE",
                name="Gast Telefoon",
                ip="192.168.101.14",
                connection_type="2.4GHz",
                node_mac="04:D4:C4:AA:88:01",
                rssi=-65,
                tx_rate_mbps=144,
                rx_rate_mbps=144,
                rx_mbps=1.1,
                tx_mbps=0.2,
                vendor="Samsung Electronics",
                guest=True,
            ),
        ]

        self.history: list[TelemetryPoint] = []
        now = datetime.now(timezone.utc)
        for i in range(48, 0, -1):
            ts = (now - timedelta(seconds=i * 5)).isoformat()
            wave = math.sin(i / 4.0) * 45 + 130 + random.uniform(-18, 22)
            up = math.cos(i / 5.0) * 10 + 28 + random.uniform(-4, 6)
            self.history.append(
                TelemetryPoint(
                    timestamp=ts,
                    rx_mbps=round(max(8.0, wave), 2),
                    tx_mbps=round(max(2.0, up), 2),
                    cpu_percent=round(14 + abs(math.sin(i / 3.0)) * 16 + random.uniform(-2, 3), 1),
                    ram_percent=round(46.5 + random.uniform(-0.8, 1.1), 1),
                    temp_cpu=round(66.5 + random.uniform(-0.8, 1.2), 1),
                    temp_2g=round(47.0 + random.uniform(-0.4, 0.6), 1),
                    temp_5g=round(54.2 + random.uniform(-0.5, 0.7), 1),
                    clients_online=len(self.clients),
                )
            )

    def build_snapshot(
        self,
        router_host: str,
        web_ui_url: str,
        poll_interval: int,
        reason: str,
        ssh_enabled: bool,
    ) -> RouterSnapshot:
        self.tick += 1
        now = datetime.now(timezone.utc)
        rx = round(max(12.0, 145 + math.sin(self.tick / 3.0) * 55 + random.uniform(-15, 18)), 2)
        tx = round(max(3.0, 31 + math.cos(self.tick / 4.0) * 11 + random.uniform(-4, 5)), 2)
        cpu = round(16 + abs(math.sin(self.tick / 2.5)) * 18 + random.uniform(-2, 3), 1)
        ram = round(47.2 + random.uniform(-0.6, 0.9), 1)
        temp_cpu = round(67.2 + random.uniform(-0.5, 0.9), 1)
        temp_2g = round(47.3 + random.uniform(-0.3, 0.4), 1)
        temp_5g = round(54.6 + random.uniform(-0.4, 0.6), 1)

        online_count = sum(1 for c in self.clients if c.online and not c.blocked)
        point = TelemetryPoint(
            timestamp=now.isoformat(),
            rx_mbps=rx,
            tx_mbps=tx,
            cpu_percent=cpu,
            ram_percent=ram,
            temp_cpu=temp_cpu,
            temp_2g=temp_2g,
            temp_5g=temp_5g,
            clients_online=online_count,
        )
        self.history.append(point)
        if len(self.history) > 180:
            self.history = self.history[-180:]

        uptime_sec = int((now - self.start_time).total_seconds())

        return RouterSnapshot(
            connection=ConnectionInfo(
                mode="demo",
                demo_reason=reason,
                connected=True,
                last_updated=now.isoformat(),
                poll_interval_seconds=poll_interval,
                router_host=router_host,
                web_ui_url=web_ui_url,
            ),
            system=SystemMetrics(
                model="RT-AX88U",
                hostname="RT-AX88U-Merlin",
                firmware="3004.388.8_4",
                merlin_build="388.8_4 (Merlin)",
                uptime_seconds=uptime_sec,
                boot_time=self.start_time.isoformat(),
                cpu_percent=cpu,
                cpu_cores=[
                    round(cpu * 0.9, 1),
                    round(cpu * 1.15, 1),
                    round(cpu * 0.85, 1),
                    round(cpu * 1.05, 1),
                ],
                ram_percent=ram,
                ram_used_mb=round(1024 * ram / 100, 1),
                ram_total_mb=1024.0,
                temp_cpu=temp_cpu,
                temp_2g=temp_2g,
                temp_5g=temp_5g,
                led_enabled=self.led_enabled,
                load_avg=[0.42, 0.38, 0.31],
            ),
            wan=WanInfo(
                connected=True,
                ip="84.241.182.94",
                gateway="84.241.180.1",
                dns=["1.1.1.1", "9.9.9.9"],
                connection_type="Automatic IP (DHCP)",
                rx_mbps=rx,
                tx_mbps=tx,
                total_rx_gb=1482.4,
                total_tx_gb=318.9,
                link_speed_mbps=1000,
                ddns_host="thuis.asuscomm.com",
            ),
            telemetry=list(self.history),
            clients=list(self.clients),
            wlans=list(self.wlans),
            vpns=list(self.vpns),
            mesh_nodes=[
                MeshNode(
                    mac="04:D4:C4:AA:88:01",
                    name="Woonkamer (Main Router)",
                    model="RT-AX88U",
                    ip=router_host,
                    firmware="3004.388.8_4",
                    is_main=True,
                    online=True,
                    backhaul_type="Root WAN",
                    clients_count=9,
                ),
                MeshNode(
                    mac="04:D4:C4:AA:88:02",
                    name="Zolder (AiMesh Node)",
                    model="RT-AX58U",
                    ip="192.168.1.2",
                    firmware="3004.388.8_2",
                    is_main=False,
                    online=True,
                    backhaul_type="Ethernet 1 Gbps",
                    rssi=-45,
                    clients_count=2,
                ),
            ],
            port_forwards=[
                PortForwardRule(
                    name="WireGuard VPN",
                    protocol="UDP",
                    external_port="51820",
                    internal_ip="192.168.1.1",
                    internal_port="51820",
                    enabled=True,
                ),
                PortForwardRule(
                    name="Plex Media Server",
                    protocol="TCP",
                    external_port="32400",
                    internal_ip="192.168.1.20",
                    internal_port="32400",
                    enabled=True,
                ),
            ],
            ssh=SshStatus(
                enabled=ssh_enabled,
                connected=ssh_enabled,
                entware_installed=True,
                host_fingerprint="SHA256:DemoMerlinHostKeyFingerprint",
                vpn_director_rules=[
                    VpnDirectorRule(
                        enabled=True,
                        description="Synology NAS via WireGuard NL",
                        local_ip="192.168.1.20",
                        remote_ip="",
                        iface="WGC1",
                    ),
                    VpnDirectorRule(
                        enabled=True,
                        description="Home Assistant direct via WAN",
                        local_ip="192.168.1.10",
                        remote_ip="",
                        iface="WAN",
                    ),
                ],
            ),
        )

    def get_demo_logs(self) -> list[str]:
        now = datetime.now().strftime("%b %d %H:%M:%S")
        return [
            f"{now} RT-AX88U-Merlin syslogd started: BusyBox v1.25.1",
            f"{now} kernel: Broadcom HND hardware acceleration active (Runner + Flow Cache)",
            f"{now} dnsmasq-dhcp[2104]: DHCPACK(br0) 192.168.1.45 f0:18:98:41:c3:02 MacBook-Pro-Vince",
            f"{now} wireguard: WGC1 handshake completed with nl-ams-wg-01 (latency 11ms)",
            f"{now} custom_script: Running /jffs/scripts/services-start (Demo preview)",
            f"{now} wlceventd: eth7 (5GHz) associated A4:83:E7:29:F4:8D RSSI -54 dBm",
            f"{now} miniupnpd[2410]: NAT-PMP/UPnP healthy on br0",
        ]
