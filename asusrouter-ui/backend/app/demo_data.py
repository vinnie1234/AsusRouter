from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
import random
from .models import (
    AddonsUsbInfo,
    AdGuardBlockedLog,
    AdGuardClientStat,
    AdGuardDomainStat,
    AdGuardSummary,
    AiProtectionEvent,
    AiProtectionInfo,
    BridgeInfo,
    ChannelUsageBucket,
    ClientDevice,
    ConnectionInfo,
    DhcpDnsSettings,
    DhcpStaticLease,
    FirewallAttackEvent,
    HistoryOverviewResponse,
    KernelStats,
    MeshNode,
    PortForwardRule,
    RadioStatus,
    RouteEntry,
    RouterSettingsBundle,
    RouterSnapshot,
    SecurityOverview,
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
    WifiNeighborNetwork,
    WifiScanResponse,
    WifiTechBucket,
    WlanNetwork,
)


class DemoRouterSimulator:
    """Interactive RT-AX88U Asuswrt-Merlin simulator for preview & unconfigured mode."""

    def __init__(self) -> None:
        self.led_enabled = True
        self.adguard_protection = True
        self.fw_log_drops = True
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
                configured=True,
                supported=True,
                state="connected",
                ip="10.64.18.42",
                remote="nl-ams-wg-01.protonvpn.net:51820",
                protocol="wireguard",
                port=51820,
                routing_mode="vpndirector",
                rx_mbps=42.8,
                tx_mbps=6.4,
                description="Alleen NAS via VPN Director",
            ),
            VpnItem(
                id="ovpns_1",
                unit=1,
                kind="openvpn_server",
                name="Thuis OpenVPN Server",
                enabled=True,
                configured=True,
                supported=True,
                state="running",
                ip="10.8.0.1",
                remote="UDP :1194",
                protocol="udp",
                port=1194,
                subnet="10.8.0.0/24",
                can_export_config=True,
                server_users=["vince"],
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
                configured=True,
                supported=True,
                state="disconnected",
                remote="de-fra.ovpn.example:1194",
                protocol="udp",
                port=1194,
                routing_mode="vpndirector",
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
            aiprotection=AiProtectionInfo(
                enabled=True,
                malicious_blocking=True,
                ips_enabled=True,
                infected_blocking=True,
                traffic_analyzer_enabled=True,
                qos_enabled=True,
                eula_accepted=True,
            ),
            security_overview=SecurityOverview(
                firewall_dropped_packets=14820 + self.tick * 4,
                firewall_dropped_bytes=9124800 + self.tick * 2400,
                dos_dropped_packets=342 + (self.tick // 3),
                fw_log_drops=self.fw_log_drops,
                aiprotection_malicious_count=18,
                aiprotection_ips_count=7,
                aiprotection_infected_count=0,
                skynet_blocked_total=0,
                recent_firewall_drops=[
                    FirewallAttackEvent(timestamp="10:31:12", src_ip="185.220.101.4", dst_port="22", protocol="TCP", chain="DROP", interface="ppp0"),
                    FirewallAttackEvent(timestamp="10:29:45", src_ip="45.148.10.92", dst_port="23", protocol="TCP", chain="DROP", interface="ppp0"),
                    FirewallAttackEvent(timestamp="10:26:03", src_ip="91.196.152.14", dst_port="445", protocol="TCP", chain="DROP", interface="ppp0"),
                ],
                recent_aiprotection_events=[
                    AiProtectionEvent(timestamp="09:42", category="IPS-aanval", target="CVE-2023-1389 probe", client="185.220.101.4", detail="Geblokkeerd"),
                    AiProtectionEvent(timestamp="08:15", category="Gevaarlijke site", target="track-click.mal-demo.invalid", client="192.168.50.45", detail="Blocked"),
                ],
                adguard=AdGuardSummary(
                    available=True,
                    running=True,
                    protection_enabled=self.adguard_protection,
                    safebrowsing_enabled=True,
                    version="v0.107.80",
                    total_queries=18420 + self.tick * 3,
                    blocked_filtering=3892 + self.tick,
                    blocked_safebrowsing=14,
                    blocked_parental=0,
                    blocked_total=3906 + self.tick,
                    blocked_ratio_pct=21.2,
                    rules_count=206438,
                    avg_processing_ms=6.4,
                    hourly_queries=[420, 380, 310, 290, 280, 340, 520, 810, 1120, 1340, 1280, 1190, 980, 1050, 1180, 1290, 1410, 1350, 1220, 960, 810, 690, 540, 480],
                    hourly_blocked=[82, 74, 61, 58, 54, 68, 112, 178, 240, 295, 272, 248, 210, 224, 250, 278, 305, 292, 260, 198, 165, 142, 108, 96],
                    top_blocked_domains=[
                        AdGuardDomainStat(domain="pagead2.googlesyndication.com", count=842),
                        AdGuardDomainStat(domain="metrics.icloud.com", count=615),
                        AdGuardDomainStat(domain="graph.instagram.com", count=490),
                        AdGuardDomainStat(domain="doubleclick.net", count=412),
                    ],
                    top_clients=[
                        AdGuardClientStat(name="MacBook-Pro", ip="192.168.50.45", queries=6420, blocked=1420),
                        AdGuardClientStat(name="Apple TV Woonkamer", ip="192.168.50.88", queries=4120, blocked=1180),
                        AdGuardClientStat(name="Google-Home", ip="192.168.50.115", queries=2890, blocked=640),
                    ],
                    recent_blocked=[
                        AdGuardBlockedLog(timestamp="2026-12-16T10:31:00Z", domain="doubleclick.net", client="MacBook-Pro", reason="FilteredBlackList", rule="||doubleclick.net^"),
                        AdGuardBlockedLog(timestamp="2026-12-16T10:30:18Z", domain="app-measurement.com", client="Apple TV Woonkamer", reason="FilteredBlackList", rule="||app-measurement.com^"),
                    ],
                ),
            ),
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

    def get_demo_history_overview(
        self,
        range_key: str,
        base_traffic: TrafficOverview,
        last_speedtest: SpeedTestResult | None,
    ) -> HistoryOverviewResponse:
        span_seconds = {
            "live": 15 * 60,
            "1h": 3600,
            "6h": 6 * 3600,
            "24h": 24 * 3600,
            "7d": 7 * 24 * 3600,
            "30d": 30 * 24 * 3600,
        }.get(range_key, 3600)
        scale = {
            "live": 0.15,
            "1h": 0.35,
            "6h": 0.7,
            "24h": 1.0,
            "7d": 6.4,
            "30d": 24.5,
        }.get(range_key, 1.0)

        n_pts = 72
        now = datetime.now(timezone.utc)
        pts: list[TelemetryPoint] = []
        for i in range(n_pts, 0, -1):
            ts = (now - timedelta(seconds=(i * span_seconds) / n_pts)).isoformat()
            rx = round(max(14.0, 128 + math.sin(i / 5.5) * 62 + math.cos(i / 2.2) * 24), 2)
            tx = round(max(4.0, 29 + math.cos(i / 6.0) * 12 + math.sin(i / 3.0) * 4), 2)
            lat = round(8.0 + abs(math.sin(i / 4.5)) * 3.1, 1)
            pts.append(
                TelemetryPoint(
                    timestamp=ts,
                    rx_mbps=rx,
                    tx_mbps=tx,
                    cpu_percent=round(14 + abs(math.sin(i / 4.0)) * 19, 1),
                    ram_percent=round(46.5 + math.sin(i / 8.0) * 1.8, 1),
                    temp_cpu=round(66.2 + math.sin(i / 7.0) * 1.6, 1),
                    clients_online=len(self.clients),
                    latency_ms=lat,
                    gateway_ms=0.9,
                    google_ms=round(lat + 2.8, 1),
                    microsoft_ms=round(lat + 6.1, 1),
                    healthy=not (range_key in ("7d", "30d") and i == 41),
                )
            )

        scaled_apps = [
            TrafficAppEntry(
                name=a.name,
                category=a.category,
                bytes_down=int(a.bytes_down * scale),
                bytes_up=int(a.bytes_up * scale),
                total_bytes=int(a.total_bytes * scale),
                sessions=max(1, int(a.sessions * scale)),
            )
            for a in base_traffic.apps
        ]
        scaled_traffic = TrafficOverview(
            source="demo",
            total_down_bytes=sum(a.bytes_down for a in scaled_apps),
            total_up_bytes=sum(a.bytes_up for a in scaled_apps),
            apps=scaled_apps,
        )
        speedtests = [last_speedtest] if last_speedtest else []
        rx_vals = [p.rx_mbps for p in pts]
        tx_vals = [p.tx_mbps for p in pts]
        lat_vals = [p.latency_ms for p in pts if p.latency_ms is not None]
        return HistoryOverviewResponse(
            range=range_key,
            telemetry=pts,
            traffic=scaled_traffic,
            speedtests=speedtests,
            avg_rx_mbps=round(sum(rx_vals) / len(rx_vals), 2),
            peak_rx_mbps=round(max(rx_vals), 2),
            avg_tx_mbps=round(sum(tx_vals) / len(tx_vals), 2),
            peak_tx_mbps=round(max(tx_vals), 2),
            avg_latency_ms=round(sum(lat_vals) / len(lat_vals), 1) if lat_vals else None,
            uptime_pct=99.9 if range_key in ("7d", "30d") else 100.0,
            samples_count=len(pts),
        )

    def get_demo_wifi_scan(self) -> WifiScanResponse:
        neighbors = [
            WifiNeighborNetwork(ssid="HomeNet_5G", bssid="04:D9:F5:FB:BA:1C", band="5GHz", channel=100, bandwidth_mhz=160, rssi=-38, noise_dbm=-94, security="WPA2/WPA3", standard="WiFi 6", is_own=True),
            WifiNeighborNetwork(ssid="HomeNet_IoT", bssid="04:D9:F5:FB:BA:18", band="2.4GHz", channel=6, bandwidth_mhz=40, rssi=-41, noise_dbm=-91, security="WPA2", standard="WiFi 6", is_own=True),
            WifiNeighborNetwork(ssid="Ziggo-74821", bssid="A8:4E:3F:12:88:10", band="2.4GHz", channel=1, bandwidth_mhz=20, rssi=-61, noise_dbm=-91, security="WPA2", standard="WiFi 5", is_own=False),
            WifiNeighborNetwork(ssid="KPN-Glasvezel-24", bssid="C4:27:95:40:11:22", band="2.4GHz", channel=6, bandwidth_mhz=20, rssi=-69, noise_dbm=-91, security="WPA2/WPA3", standard="WiFi 6", is_own=False),
            WifiNeighborNetwork(ssid="FRITZ!Box 7590", bssid="DC:39:6F:88:91:04", band="2.4GHz", channel=1, bandwidth_mhz=20, rssi=-74, noise_dbm=-91, security="WPA2", standard="WiFi 4", is_own=False),
            WifiNeighborNetwork(ssid="Odido-WiFi-Buren", bssid="1C:B0:44:72:09:FE", band="2.4GHz", channel=6, bandwidth_mhz=20, rssi=-78, noise_dbm=-91, security="WPA2", standard="WiFi 5", is_own=False),
            WifiNeighborNetwork(ssid="KPN-Glasvezel-5G", bssid="C4:27:95:40:11:24", band="5GHz", channel=36, bandwidth_mhz=80, rssi=-67, noise_dbm=-94, security="WPA2/WPA3", standard="WiFi 6", is_own=False),
            WifiNeighborNetwork(ssid="Ziggo-74821-5G", bssid="A8:4E:3F:12:88:12", band="5GHz", channel=36, bandwidth_mhz=80, rssi=-71, noise_dbm=-94, security="WPA2", standard="WiFi 5", is_own=False),
            WifiNeighborNetwork(ssid="DeltaFiber-Home", bssid="E8:9F:80:33:14:7A", band="5GHz", channel=48, bandwidth_mhz=80, rssi=-79, noise_dbm=-94, security="WPA2", standard="WiFi 6", is_own=False),
            WifiNeighborNetwork(ssid="TP-Link_A4F2_5G", bssid="50:C7:BF:A4:F2:01", band="5GHz", channel=52, bandwidth_mhz=80, rssi=-83, noise_dbm=-94, security="WPA2", standard="WiFi 5", is_own=False),
        ]
        buckets = []
        for ch in range(1, 14):
            direct = [n for n in neighbors if n.band == "2.4GHz" and not n.is_own and n.channel == ch]
            overlap = [n for n in neighbors if n.band == "2.4GHz" and not n.is_own and abs(n.channel - ch) <= 2]
            own = next((n.ssid for n in neighbors if n.band == "2.4GHz" and n.is_own and n.channel == ch), None)
            penalty = sum(max(8, 110 + n.rssi) // (1 + abs(n.channel - ch)) for n in overlap)
            buckets.append(ChannelUsageBucket(band="2.4GHz", channel=ch, networks_count=len(direct), max_rssi=max((n.rssi for n in direct), default=None), own_ssid=own, score=max(0, 100 - penalty)))
        for ch in (36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 132, 136, 140):
            direct = [n for n in neighbors if n.band == "5GHz" and not n.is_own and n.channel == ch]
            own = next((n.ssid for n in neighbors if n.band == "5GHz" and n.is_own and n.channel == ch), None)
            penalty = sum(max(10, 110 + n.rssi) for n in direct)
            buckets.append(ChannelUsageBucket(band="5GHz", channel=ch, networks_count=len(direct), max_rssi=max((n.rssi for n in direct), default=None), own_ssid=own, score=max(0, 100 - penalty)))
        return WifiScanResponse(
            scanned_at=datetime.now(timezone.utc).isoformat(),
            neighbors=neighbors,
            channel_usage=buckets,
            recommended_2g=11,
            recommended_5g=100,
            reason_2g="Kanaal 11 is volledig vrij van buurnetwerken en overlapt niet met kanaal 1 of 6.",
            reason_5g="80 MHz-blok 100–112 (kanaal 100) heeft 0 buurnetwerken tegenover 3 in blok 36–48.",
        )
