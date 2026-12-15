from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
import random
from .models import (
    AddonsUsbInfo,
    AiProtectionInfo,
    BridgeInfo,
    ClientDevice,
    ConnectionInfo,
    DhcpDnsSettings,
    DhcpStaticLease,
    KernelStats,
    MeshNode,
    PortForwardRule,
    RadioStatus,
    RouteEntry,
    RouterSettingsBundle,
    RouterSnapshot,
    SecuritySettings,
    SpeedTestResult,
    SshStatus,
    StorageVolume,
    SwitchPortInfo,
    SystemConfigSettings,
    SystemMetrics,
    TelemetryPoint,
    TrafficAppEntry,
    TrafficOverview,
    VlanInterfaceInfo,
    VlanIptvSettings,
    VpnDirectorRule,
    VpnItem,
    WanInfo,
    WifiTechBucket,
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
                clients_count=2,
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
                clients_count=5,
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
                description="Alleen NAS via VPN Director",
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
                remote="de-fra.ovpn.example:1194",
                description="Uitgeschakeld (standby)",
            ),
        ]

        self.clients: list[ClientDevice] = [
            ClientDevice(
                mac="E4:5F:01:8A:22:10",
                name="Home Assistant",
                ip="192.168.50.10",
                connection_type="wired",
                node_mac="04:D9:F5:FB:BA:18",
                tx_rate_mbps=1000,
                rx_rate_mbps=1000,
                rx_mbps=1.8,
                tx_mbps=0.6,
                vendor="Raspberry Pi Trading",
            ),
            ClientDevice(
                mac="00:11:32:9C:44:B1",
                name="Synology DS923+ NAS",
                ip="192.168.50.20",
                connection_type="wired",
                node_mac="04:D9:F5:FB:BA:18",
                tx_rate_mbps=1000,
                rx_rate_mbps=1000,
                rx_mbps=68.4,
                tx_mbps=14.2,
                vendor="Synology Incorporated",
            ),
            ClientDevice(
                mac="F0:18:98:41:C3:02",
                name="MacBook Pro",
                ip="192.168.50.45",
                connection_type="5GHz",
                node_mac="04:D9:F5:FB:BA:18",
                rssi=-48,
                tx_rate_mbps=1201,
                rx_rate_mbps=1080,
                rx_mbps=24.1,
                tx_mbps=3.7,
                vendor="Apple, Inc.",
            ),
            ClientDevice(
                mac="3C:71:BF:90:12:4A",
                name="Slimme Meter P1",
                ip="192.168.50.112",
                connection_type="2.4GHz",
                node_mac="04:D9:F5:FB:BA:18",
                rssi=-63,
                tx_rate_mbps=72,
                rx_rate_mbps=65,
                rx_mbps=0.02,
                tx_mbps=0.04,
                vendor="Espressif Inc.",
            ),
        ]

        self.port_forwards: list[PortForwardRule] = [
            PortForwardRule(
                name="WireGuard VPN",
                protocol="UDP",
                external_port="51820",
                internal_ip="192.168.50.1",
                internal_port="51820",
                enabled=True,
            ),
        ]

        self.settings = RouterSettingsBundle(
            loaded_via_ssh=True,
            dhcp_dns=DhcpDnsSettings(
                dhcp_enabled=True,
                dhcp_start="192.168.50.2",
                dhcp_end="192.168.50.254",
                dhcp_lease=86400,
                lan_ip="192.168.50.1",
                lan_netmask="255.255.255.0",
                lan_domain="home.arpa",
                lan_dns1="192.168.50.10",
                lan_dns2="1.1.1.1",
                wan_dns_auto=False,
                wan_dns1="1.1.1.1",
                wan_dns2="9.9.9.9",
                dot_enabled=True,
                static_leases=[
                    DhcpStaticLease(mac="E4:5F:01:8A:22:10", ip="192.168.50.10", name="Home Assistant"),
                    DhcpStaticLease(mac="00:11:32:9C:44:B1", ip="192.168.50.20", name="Synology NAS"),
                ],
            ),
            security=SecuritySettings(
                firewall_enabled=True,
                dos_protection=True,
                wan_ping_respond=False,
                upnp_enabled=False,
                wan_web_access=False,
                ddns_enabled=True,
                ddns_hostname="thuis.asuscomm.com",
                port_forwarding_enabled=True,
            ),
            system_config=SystemConfigSettings(
                hostname="RT-AX88U-Merlin",
                ntp_server="nl.pool.ntp.org",
                reboot_schedule_enabled=False,
                smart_connect=False,
            ),
            storage=[
                StorageVolume(mount="/jffs", filesystem="/dev/mtdblock9", size="48.0M", used="8.4M", available="39.6M", use_percent="18%"),
            ],
            vlan_iptv=VlanIptvSettings(
                wan_tag_profile="manual",
                internet_vid="6",
                internet_prio="0",
                iptv_vid="4",
                iptv_prio="4",
                voip_vid="",
                stb_port="4",
                wan_proto="pppoe",
                pppoe_username="internet",
                multicast_routing=True,
                igmp_snooping=True,
                vlan_interfaces=[
                    VlanInterfaceInfo(name="eth0.6", parent="eth0", vlan_id=6, ip_cidr="82.161.x.x/22", state="UP"),
                    VlanInterfaceInfo(name="eth0.4", parent="eth0", vlan_id=4, ip_cidr="10.148.x.x/21", state="UP"),
                ],
                bridges=[
                    BridgeInfo(name="br0", ip_cidr="192.168.50.1/24", interfaces=["eth1", "eth2", "eth3", "eth4", "eth5", "eth6", "eth7"]),
                    BridgeInfo(name="br1", ip_cidr="192.168.101.1/24", interfaces=["wl0.1", "wl1.1"]),
                ],
                sdn_vlans_raw=["1|Home|192.168.50.0/24", "52|Gast/IoT|192.168.101.0/24"],
            ),
            routes=[
                RouteEntry(destination="default", gateway="82.161.0.1", dev="ppp0", raw="default via 82.161.0.1 dev ppp0"),
                RouteEntry(destination="192.168.50.0/24", gateway="", dev="br0", raw="192.168.50.0/24 dev br0 proto kernel scope link src 192.168.50.1"),
                RouteEntry(destination="192.168.101.0/24", gateway="", dev="br1", raw="192.168.101.0/24 dev br1 proto kernel scope link src 192.168.101.1"),
                RouteEntry(destination="10.8.0.0/24", gateway="", dev="tun21", raw="10.8.0.0/24 dev tun21 proto kernel scope link src 10.8.0.1"),
            ],
            jffs_scripts=["services-start", "firewall-start", "nat-start"],
        )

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
                    latency_ms=round(8.2 + random.uniform(-1.2, 3.5), 1),
                    gateway_ms=round(0.9 + random.uniform(-0.2, 0.6), 1),
                    google_ms=round(11.4 + random.uniform(-1.5, 3.0), 1),
                    microsoft_ms=round(15.2 + random.uniform(-2.0, 4.0), 1),
                    healthy=True,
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
        latency = round(8.5 + random.uniform(-1.1, 2.8), 1)
        gw_ms = round(0.9 + random.uniform(-0.2, 0.4), 1)
        google_ms = round(11.2 + random.uniform(-1.4, 2.5), 1)
        ms_ms = round(14.8 + random.uniform(-1.8, 3.2), 1)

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
            latency_ms=latency,
            gateway_ms=gw_ms,
            google_ms=google_ms,
            microsoft_ms=ms_ms,
            healthy=True,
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
                hostname=self.settings.system_config.hostname,
                firmware="3.0.0.4.388.13_2",
                merlin_build="388.13_2",
                uptime_seconds=uptime_sec,
                boot_time=self.start_time.isoformat(),
                cpu_percent=cpu,
                cpu_cores=[round(cpu * 0.9, 1), round(cpu * 1.15, 1), round(cpu * 0.85, 1), round(cpu * 1.05, 1)],
                ram_percent=ram,
                ram_used_mb=round(1024 * ram / 100, 1),
                ram_total_mb=1024.0,
                temp_cpu=temp_cpu,
                temp_2g=temp_2g,
                temp_5g=temp_5g,
                led_enabled=self.led_enabled,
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
                ddns_host=self.settings.security.ddns_hostname,
                latency_ms=latency,
                gateway_ms=gw_ms,
                google_ms=google_ms,
                microsoft_ms=ms_ms,
                packet_loss_pct=0.0,
            ),
            telemetry=list(self.history),
            clients=list(self.clients),
            wlans=list(self.wlans),
            vpns=list(self.vpns),
            mesh_nodes=[
                MeshNode(
                    mac="04:D9:F5:FB:BA:18",
                    name="RT-AX88U (Hoofdrouter)",
                    model="RT-AX88U",
                    ip=router_host,
                    firmware="3.0.0.4.388.13_2",
                    is_main=True,
                    online=True,
                    backhaul_type="Root WAN",
                    clients_count=len(self.clients),
                ),
            ],
            port_forwards=list(self.port_forwards),
            ports=[
                SwitchPortInfo(id="wan", label="WAN", kind="wan", up=True, speed_mbps=1000),
                SwitchPortInfo(id="lan1", label="LAN 1", kind="lan", up=True, speed_mbps=1000),
                SwitchPortInfo(id="lan2", label="LAN 2", kind="lan", up=True, speed_mbps=1000),
                SwitchPortInfo(id="lan3", label="LAN 3", kind="lan", up=False, speed_mbps=0),
                SwitchPortInfo(id="lan4", label="LAN 4", kind="lan", up=True, speed_mbps=100),
                SwitchPortInfo(id="lan5", label="LAN 5", kind="lan", up=False, speed_mbps=0),
                SwitchPortInfo(id="lan6", label="LAN 6", kind="lan", up=False, speed_mbps=0),
                SwitchPortInfo(id="lan7", label="LAN 7", kind="lan", up=False, speed_mbps=0),
                SwitchPortInfo(id="lan8", label="LAN 8", kind="lan", up=False, speed_mbps=0),
            ],
            radios=[
                RadioStatus(
                    band="2.4GHz",
                    interface="eth6",
                    ssid="HomeNet_IoT",
                    enabled=True,
                    channel=6,
                    bandwidth_mhz=40,
                    noise_dbm=-91,
                    temp_c=temp_2g,
                    clients_count=2,
                ),
                RadioStatus(
                    band="5GHz",
                    interface="eth7",
                    ssid="HomeNet_5G",
                    enabled=True,
                    channel=100,
                    bandwidth_mhz=160,
                    noise_dbm=-94,
                    temp_c=temp_5g,
                    clients_count=5,
                ),
            ],
            kernel=KernelStats(
                conntrack_count=642,
                conntrack_max=30720,
                flow_cache_enabled=True,
                runner_enabled=True,
            ),
            addons_usb=AddonsUsbInfo(
                amtm_addons=["scmerlin", "diversion", "skynet"],
                entware_packages=["nginx", "htop", "curl", "nano"],
                entware_total=18,
                usb_devices=["SanDisk Extreme USB 3.2"],
            ),
            aiprotection=AiProtectionInfo(enabled=False),
            traffic=TrafficOverview(
                source="demo",
                total_down_bytes=58_400_000_000,
                total_up_bytes=4_900_000_000,
                apps=[
                    TrafficAppEntry(name="Google / YouTube", category="HTTPS", bytes_down=24_200_000_000, bytes_up=920_000_000, total_bytes=25_120_000_000, sessions=42),
                    TrafficAppEntry(name="Cloudflare", category="QUIC / HTTP3", bytes_down=16_500_000_000, bytes_up=1_120_000_000, total_bytes=17_620_000_000, sessions=38),
                    TrafficAppEntry(name="Netflix", category="Streaming", bytes_down=11_400_000_000, bytes_up=310_000_000, total_bytes=11_710_000_000, sessions=9),
                    TrafficAppEntry(name="Microsoft", category="HTTPS", bytes_down=4_100_000_000, bytes_up=1_450_000_000, total_bytes=5_550_000_000, sessions=17),
                    TrafficAppEntry(name="Apple", category="HTTPS", bytes_down=2_200_000_000, bytes_up=1_100_000_000, total_bytes=3_300_000_000, sessions=14),
                ],
            ),
            wifi_tech=[
                WifiTechBucket(standard="WiFi 6", band="5 GHz", clients_count=4, avg_rssi=-51, experience="Excellent", activity_pct=62),
                WifiTechBucket(standard="WiFi 5", band="5 GHz", clients_count=2, avg_rssi=-60, experience="Good", activity_pct=24),
                WifiTechBucket(standard="WiFi 4", band="2.4 GHz", clients_count=2, avg_rssi=-64, experience="Good", activity_pct=14),
            ],
            last_speedtest=SpeedTestResult(
                timestamp=(now - timedelta(hours=2)).isoformat(),
                download_mbps=912.4,
                upload_mbps=884.7,
                latency_ms=6.8,
                server="Cloudflare",
            ),
            ssh=SshStatus(
                enabled=ssh_enabled,
                connected=ssh_enabled,
                entware_installed=True,
                host_fingerprint="SHA256:DemoMerlinHostKeyFingerprint",
                vpn_director_rules=[
                    VpnDirectorRule(
                        enabled=True,
                        description="Synology NAS via WireGuard NL",
                        local_ip="192.168.50.20",
                        remote_ip="",
                        iface="WGC1",
                    ),
                ],
            ),
            settings=self.settings,
        )

    def get_demo_logs(self) -> list[str]:
        now = datetime.now().strftime("%b %d %H:%M:%S")
        return [
            f"{now} RT-AX88U-Merlin syslogd started: BusyBox v1.25.1",
            f"{now} kernel: Broadcom HND hardware acceleration active",
            f"{now} dnsmasq-dhcp[2104]: DHCPACK(br0) 192.168.50.45 f0:18:98:41:c3:02 MacBook-Pro",
            f"{now} wireguard: WGC1 handshake completed (11ms)",
        ]
