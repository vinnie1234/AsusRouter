from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class TelemetryPoint(BaseModel):
    timestamp: str
    rx_mbps: float = 0.0
    tx_mbps: float = 0.0
    cpu_percent: float = 0.0
    ram_percent: float = 0.0
    temp_cpu: float | None = None
    temp_2g: float | None = None
    temp_5g: float | None = None
    clients_online: int = 0
    latency_ms: float | None = None
    gateway_ms: float | None = None
    google_ms: float | None = None
    microsoft_ms: float | None = None
    healthy: bool = True


class WanInfo(BaseModel):
    connected: bool = False
    ip: str = "—"
    gateway: str = "—"
    dns: list[str] = Field(default_factory=list)
    connection_type: str = "DHCP"
    rx_mbps: float = 0.0
    tx_mbps: float = 0.0
    total_rx_gb: float = 0.0
    total_tx_gb: float = 0.0
    link_speed_mbps: int | None = None
    ddns_host: str | None = None
    latency_ms: float | None = None
    gateway_ms: float | None = None
    google_ms: float | None = None
    microsoft_ms: float | None = None
    packet_loss_pct: float = 0.0


class TrafficAppEntry(BaseModel):
    name: str
    category: str = "Network"
    bytes_down: int = 0
    bytes_up: int = 0
    total_bytes: int = 0
    sessions: int = 0


class TrafficOverview(BaseModel):
    source: Literal["bwdpi", "conntrack", "estimated", "demo"] = "conntrack"
    total_down_bytes: int = 0
    total_up_bytes: int = 0
    apps: list[TrafficAppEntry] = Field(default_factory=list)


class HistoryOverviewResponse(BaseModel):
    range: str = "1h"
    telemetry: list[TelemetryPoint] = Field(default_factory=list)
    traffic: TrafficOverview = Field(default_factory=TrafficOverview)
    speedtests: list[SpeedTestResult] = Field(default_factory=list)
    avg_rx_mbps: float = 0.0
    peak_rx_mbps: float = 0.0
    avg_tx_mbps: float = 0.0
    peak_tx_mbps: float = 0.0
    avg_latency_ms: float | None = None
    uptime_pct: float = 100.0
    samples_count: int = 0
    total_down_bytes: int = 0
    total_up_bytes: int = 0


class WifiNeighborNetwork(BaseModel):
    ssid: str = "<Verborgen>"
    bssid: str
    band: Literal["2.4GHz", "5GHz", "6GHz"]
    channel: int
    bandwidth_mhz: int = 20
    rssi: int
    noise_dbm: int | None = None
    security: str = "WPA2"
    standard: str = "WiFi 5"
    is_own: bool = False


class ChannelUsageBucket(BaseModel):
    band: Literal["2.4GHz", "5GHz"]
    channel: int
    networks_count: int = 0
    max_rssi: int | None = None
    own_ssid: str | None = None
    score: int = 100


class WifiScanResponse(BaseModel):
    scanned_at: str
    neighbors: list[WifiNeighborNetwork] = Field(default_factory=list)
    channel_usage: list[ChannelUsageBucket] = Field(default_factory=list)
    recommended_2g: int = 1
    recommended_5g: int = 36
    reason_2g: str | None = None
    reason_5g: str | None = None
    note: str | None = None


class WifiTechBucket(BaseModel):
    standard: str
    band: str
    clients_count: int = 0
    avg_rssi: int | None = None
    experience: Literal["Excellent", "Good", "Fair", "Poor"] = "Good"
    activity_pct: float = 0.0


class SpeedTestResult(BaseModel):
    timestamp: str
    download_mbps: float
    upload_mbps: float
    latency_ms: float | None = None
    server: str = "Cloudflare"


class SwitchPortInfo(BaseModel):
    id: str
    label: str
    kind: Literal["wan", "lan", "usb"] = "lan"
    up: bool = False
    speed_mbps: int = 0
    duplex: str = "Full"


class RadioStatus(BaseModel):
    band: Literal["2.4GHz", "5GHz", "6GHz"]
    interface: str
    ssid: str = ""
    enabled: bool = True
    channel: int | None = None
    bandwidth_mhz: int | None = None
    noise_dbm: int | None = None
    temp_c: float | None = None
    clients_count: int = 0


class KernelStats(BaseModel):
    conntrack_count: int | None = None
    conntrack_max: int | None = None
    flow_cache_enabled: bool | None = None
    runner_enabled: bool | None = None


class AddonsUsbInfo(BaseModel):
    amtm_addons: list[str] = Field(default_factory=list)
    entware_packages: list[str] = Field(default_factory=list)
    entware_total: int = 0
    usb_devices: list[str] = Field(default_factory=list)


class AiProtectionInfo(BaseModel):
    enabled: bool = False
    malicious_blocking: bool = False
    ips_enabled: bool = False
    infected_blocking: bool = False
    traffic_analyzer_enabled: bool = False
    qos_enabled: bool = False
    eula_accepted: bool = False


class SystemMetrics(BaseModel):
    model: str = "ASUS Merlin"
    hostname: str = "ASUS-Router"
    firmware: str = "—"
    merlin_build: str = "—"
    uptime_seconds: int = 0
    boot_time: str | None = None
    cpu_percent: float = 0.0
    cpu_cores: list[float] = Field(default_factory=list)
    ram_percent: float = 0.0
    ram_used_mb: float = 0.0
    ram_total_mb: float = 1024.0
    temp_cpu: float | None = None
    temp_2g: float | None = None
    temp_5g: float | None = None
    led_enabled: bool = True
    load_avg: list[float] = Field(default_factory=list)


class ClientDevice(BaseModel):
    mac: str
    name: str
    ip: str = "—"
    ip_method: str = "DHCP"
    connection_type: Literal["wired", "2.4GHz", "5GHz", "6GHz", "offline", "unknown"] = "unknown"
    raw_connection_type: str | None = None
    node_mac: str | None = None
    rssi: int | None = None
    tx_rate_mbps: float | None = None
    rx_rate_mbps: float | None = None
    rx_mbps: float = 0.0
    tx_mbps: float = 0.0
    online: bool = True
    online_since: str | None = None
    blocked: bool = False
    internet_mode: str = "allow"
    vendor: str | None = None
    guest: bool = False
    wifi_standard: str | None = None


class ClientConnectionEntry(BaseModel):
    protocol: str
    dst_ip: str
    dst_port: str
    src_port: str = ""
    state: str = ""
    hostname: str | None = None
    service_label: str | None = None
    org_hint: str | None = None
    bytes_up: int | None = None
    bytes_down: int | None = None


class ClientEventEntry(BaseModel):
    timestamp: str
    event_type: str
    summary: str


class ClientSamplePoint(BaseModel):
    timestamp: str
    rssi: int | None = None
    link_mbps: float | None = None
    rx_mbps: float = 0.0
    tx_mbps: float = 0.0


class ClientDestinationHistory(BaseModel):
    dst_ip: str
    hostname: str | None = None
    service_label: str | None = None
    org_hint: str | None = None
    protocol: str
    dst_port: str
    first_seen: str
    last_seen: str
    hit_count: int = 1
    bytes_down: int = 0
    bytes_up: int = 0


class ClientLiveDetail(BaseModel):
    mac: str
    ip: str
    dhcp_expires: str | None = None
    wifi_interface: str | None = None
    wifi_standard: str | None = None
    noise_dbm: int | None = None
    idle_seconds: int | None = None
    rx_total_mb: float | None = None
    tx_total_mb: float | None = None
    active_connections: list[ClientConnectionEntry] = Field(default_factory=list)
    events: list[ClientEventEntry] = Field(default_factory=list)
    samples: list[ClientSamplePoint] = Field(default_factory=list)
    destination_history: list[ClientDestinationHistory] = Field(default_factory=list)
    ssh_used: bool = False
    note: str | None = None


class WlanNetwork(BaseModel):
    id: str
    band: Literal["2.4GHz", "5GHz", "6GHz"]
    slot: int = 0
    ssid: str
    enabled: bool = True
    is_guest: bool = False
    hidden: bool = False
    auth_mode: str = "WPA2/WPA3-Personal"
    password: str | None = None
    clients_count: int = 0
    channel: int | None = None
    bandwidth: str | None = None


class VpnItem(BaseModel):
    id: str
    unit: int = 1
    kind: Literal["openvpn_client", "openvpn_server", "wireguard_client", "wireguard_server"]
    name: str
    enabled: bool = False
    configured: bool = False
    supported: bool = True
    state: str = "disconnected"
    ip: str | None = None
    remote: str | None = None
    protocol: str | None = None
    port: int | None = None
    username: str | None = None
    routing_mode: str | None = None
    subnet: str | None = None
    can_export_config: bool = False
    server_users: list[str] = Field(default_factory=list)
    rx_mbps: float = 0.0
    tx_mbps: float = 0.0
    description: str | None = None


class VpnConfigUpsertRequest(BaseModel):
    id: str | None = None
    kind: Literal["openvpn_client", "openvpn_server", "wireguard_client", "wireguard_server"]
    unit: int | None = None
    enabled: bool = True
    description: str = ""
    remote: str = ""
    port: int | None = None
    protocol: str = "udp"
    username: str = ""
    password: str = ""
    routing_mode: str = "vpndirector"
    subnet: str = "10.8.0.0"
    netmask: str = "255.255.255.0"
    client_to_client: bool = True
    push_lan: bool = True
    push_dns: bool = True
    raw_config: str = ""


class VpnServerUserRequest(BaseModel):
    username: str
    password: str


class VpnExportResponse(BaseModel):
    id: str
    filename: str
    content: str
    format: Literal["ovpn", "conf"] = "ovpn"


class MeshNode(BaseModel):
    mac: str
    name: str
    model: str
    ip: str = "—"
    firmware: str = "—"
    is_main: bool = False
    online: bool = True
    backhaul_type: str = "Root"
    rssi: int | None = None
    clients_count: int = 0


class PortForwardRule(BaseModel):
    name: str
    protocol: str = "TCP"
    external_port: str
    internal_ip: str
    internal_port: str
    enabled: bool = True


class VpnDirectorRule(BaseModel):
    enabled: bool = True
    description: str
    local_ip: str
    remote_ip: str = ""
    iface: str = "OVPN1"


class DhcpStaticLease(BaseModel):
    mac: str
    ip: str
    name: str = ""


class DhcpDnsSettings(BaseModel):
    dhcp_enabled: bool = True
    dhcp_start: str = "192.168.50.2"
    dhcp_end: str = "192.168.50.254"
    dhcp_lease: int = 86400
    lan_ip: str = "192.168.50.1"
    lan_netmask: str = "255.255.255.0"
    lan_domain: str = ""
    lan_dns1: str = ""
    lan_dns2: str = ""
    wan_dns_auto: bool = True
    wan_dns1: str = ""
    wan_dns2: str = ""
    dot_enabled: bool = False
    static_leases: list[DhcpStaticLease] = Field(default_factory=list)


class SecuritySettings(BaseModel):
    firewall_enabled: bool = True
    dos_protection: bool = True
    wan_ping_respond: bool = False
    upnp_enabled: bool = False
    wan_web_access: bool = False
    ddns_enabled: bool = False
    ddns_hostname: str = ""
    port_forwarding_enabled: bool = True


class SystemConfigSettings(BaseModel):
    hostname: str = "ASUS-Router"
    ntp_server: str = "pool.ntp.org"
    reboot_schedule_enabled: bool = False
    smart_connect: bool = False


class StorageVolume(BaseModel):
    mount: str
    filesystem: str
    size: str
    used: str
    available: str
    use_percent: str


class VlanInterfaceInfo(BaseModel):
    name: str
    parent: str = ""
    vlan_id: int | None = None
    ip_cidr: str = ""
    state: str = "UP"


class BridgeInfo(BaseModel):
    name: str
    ip_cidr: str = ""
    interfaces: list[str] = Field(default_factory=list)


class VlanIptvSettings(BaseModel):
    wan_tag_profile: str = "none"
    internet_vid: str = ""
    internet_prio: str = "0"
    iptv_vid: str = ""
    iptv_prio: str = "0"
    voip_vid: str = ""
    stb_port: str = "0"
    wan_proto: str = "dhcp"
    pppoe_username: str = ""
    multicast_routing: bool = False
    igmp_snooping: bool = True
    vlan_interfaces: list[VlanInterfaceInfo] = Field(default_factory=list)
    bridges: list[BridgeInfo] = Field(default_factory=list)
    sdn_vlans_raw: list[str] = Field(default_factory=list)


class RouteEntry(BaseModel):
    destination: str
    gateway: str = ""
    dev: str = ""
    raw: str = ""


class RouterSettingsBundle(BaseModel):
    loaded_via_ssh: bool = False
    ssh_error: str | None = None
    dhcp_dns: DhcpDnsSettings = Field(default_factory=DhcpDnsSettings)
    security: SecuritySettings = Field(default_factory=SecuritySettings)
    system_config: SystemConfigSettings = Field(default_factory=SystemConfigSettings)
    vlan_iptv: VlanIptvSettings = Field(default_factory=VlanIptvSettings)
    routes: list[RouteEntry] = Field(default_factory=list)
    jffs_scripts: list[str] = Field(default_factory=list)
    storage: list[StorageVolume] = Field(default_factory=list)


class FirmwareStatus(BaseModel):
    model: str = "ASUS Merlin"
    current_version: str = "—"
    is_merlin: bool = True
    latest_version: str | None = None
    update_available: bool = False
    release_url: str = "https://www.asuswrt-merlin.net/changelog-388"
    download_url: str = "https://www.asuswrt-merlin.net/download"
    release_notes: str | None = None
    web_upgrade_url: str = "https://192.168.1.1:8443/Advanced_FirmwareUpgrade_Content.asp"
    checked_at: str | None = None
    source: str = "sourceforge"
    error: str | None = None


class SshStatus(BaseModel):
    enabled: bool = False
    connected: bool = False
    entware_installed: bool = False
    host_fingerprint: str | None = None
    error: str | None = None
    vpn_director_rules: list[VpnDirectorRule] = Field(default_factory=list)


class ConnectionInfo(BaseModel):
    mode: Literal["live", "demo"] = "demo"
    demo_reason: str | None = None
    connected: bool = True
    last_updated: str
    poll_interval_seconds: int = 5
    router_host: str = "192.168.1.1"
    web_ui_url: str = "https://192.168.1.1:8443"
    last_error: str | None = None


class AdGuardDomainStat(BaseModel):
    domain: str
    count: int = 0


class AdGuardClientStat(BaseModel):
    name: str
    ip: str = ""
    queries: int = 0
    blocked: int = 0


class AdGuardBlockedLog(BaseModel):
    timestamp: str
    domain: str
    client: str = ""
    reason: str = ""
    rule: str = ""


class AdGuardSummary(BaseModel):
    available: bool = False
    running: bool = False
    protection_enabled: bool = False
    safebrowsing_enabled: bool = False
    version: str = ""
    ingress_entry: str | None = None
    total_queries: int = 0
    blocked_filtering: int = 0
    blocked_safebrowsing: int = 0
    blocked_parental: int = 0
    blocked_total: int = 0
    blocked_ratio_pct: float = 0.0
    rules_count: int = 0
    avg_processing_ms: float = 0.0
    hourly_queries: list[int] = Field(default_factory=list)
    hourly_blocked: list[int] = Field(default_factory=list)
    top_blocked_domains: list[AdGuardDomainStat] = Field(default_factory=list)
    top_clients: list[AdGuardClientStat] = Field(default_factory=list)
    recent_blocked: list[AdGuardBlockedLog] = Field(default_factory=list)
    error: str | None = None


class FirewallAttackEvent(BaseModel):
    timestamp: str
    src_ip: str
    dst_port: str = ""
    protocol: str = ""
    chain: str = "DROP"
    interface: str = ""


class AiProtectionEvent(BaseModel):
    timestamp: str
    category: str = "AiProtection"
    target: str = ""
    client: str = ""
    detail: str = ""


class SecurityOverview(BaseModel):
    firewall_dropped_packets: int = 0
    firewall_dropped_bytes: int = 0
    dos_dropped_packets: int = 0
    fw_log_drops: bool = False
    aiprotection_malicious_count: int = 0
    aiprotection_ips_count: int = 0
    aiprotection_infected_count: int = 0
    skynet_blocked_total: int = 0
    recent_firewall_drops: list[FirewallAttackEvent] = Field(default_factory=list)
    recent_aiprotection_events: list[AiProtectionEvent] = Field(default_factory=list)
    adguard: AdGuardSummary = Field(default_factory=AdGuardSummary)


class RouterSnapshot(BaseModel):
    connection: ConnectionInfo
    system: SystemMetrics
    wan: WanInfo
    telemetry: list[TelemetryPoint] = Field(default_factory=list)
    clients: list[ClientDevice] = Field(default_factory=list)
    wlans: list[WlanNetwork] = Field(default_factory=list)
    vpns: list[VpnItem] = Field(default_factory=list)
    mesh_nodes: list[MeshNode] = Field(default_factory=list)
    port_forwards: list[PortForwardRule] = Field(default_factory=list)
    ports: list[SwitchPortInfo] = Field(default_factory=list)
    radios: list[RadioStatus] = Field(default_factory=list)
    kernel: KernelStats = Field(default_factory=KernelStats)
    addons_usb: AddonsUsbInfo = Field(default_factory=AddonsUsbInfo)
    aiprotection: AiProtectionInfo = Field(default_factory=AiProtectionInfo)
    security_overview: SecurityOverview = Field(default_factory=SecurityOverview)
    traffic: TrafficOverview = Field(default_factory=TrafficOverview)
    wifi_tech: list[WifiTechBucket] = Field(default_factory=list)
    last_speedtest: SpeedTestResult | None = None
    ssh: SshStatus = Field(default_factory=SshStatus)
    settings: RouterSettingsBundle = Field(default_factory=RouterSettingsBundle)


class LedActionRequest(BaseModel):
    enabled: bool


class WlanActionRequest(BaseModel):
    id: str
    enabled: bool


class WlanEditRequest(BaseModel):
    id: str
    ssid: str
    password: str | None = None
    hidden: bool = False
    channel: int | None = None


class VpnActionRequest(BaseModel):
    id: str
    enabled: bool


class ClientBlockRequest(BaseModel):
    mac: str
    blocked: bool


class ClientRenameRequest(BaseModel):
    mac: str
    name: str


class WolRequest(BaseModel):
    mac: str


class ServiceRestartRequest(BaseModel):
    service: Literal["wireless", "firewall", "httpd", "dnsmasq", "wan"]


class DhcpDnsUpdateRequest(BaseModel):
    dhcp_enabled: bool
    dhcp_start: str
    dhcp_end: str
    dhcp_lease: int = Field(ge=60, le=604800)
    lan_domain: str = ""
    lan_dns1: str = ""
    lan_dns2: str = ""
    wan_dns_auto: bool = True
    wan_dns1: str = ""
    wan_dns2: str = ""
    dot_enabled: bool = False


class StaticLeaseRequest(BaseModel):
    mac: str
    ip: str
    name: str = ""


class StaticLeaseDeleteRequest(BaseModel):
    mac: str


class PortForwardAddRequest(BaseModel):
    name: str
    protocol: Literal["TCP", "UDP", "BOTH"] = "TCP"
    external_port: str
    internal_ip: str
    internal_port: str


class PortForwardDeleteRequest(BaseModel):
    index: int = Field(ge=0)


class PortForwardEditRequest(BaseModel):
    index: int = Field(ge=0)
    name: str
    protocol: Literal["TCP", "UDP", "BOTH"] = "TCP"
    external_port: str
    internal_ip: str
    internal_port: str


class SecurityUpdateRequest(BaseModel):
    firewall_enabled: bool
    dos_protection: bool
    wan_ping_respond: bool
    upnp_enabled: bool
    wan_web_access: bool
    port_forwarding_enabled: bool


class FirewallLoggingRequest(BaseModel):
    enabled: bool


class AdGuardToggleRequest(BaseModel):
    enabled: bool


class SystemConfigUpdateRequest(BaseModel):
    hostname: str
    ntp_server: str
    reboot_schedule_enabled: bool
    smart_connect: bool


class VlanIptvUpdateRequest(BaseModel):
    wan_tag_profile: str = "none"
    internet_vid: str = ""
    internet_prio: str = "0"
    iptv_vid: str = ""
    iptv_prio: str = "0"
    voip_vid: str = ""
    stb_port: str = "0"
    wan_proto: str | None = None
    pppoe_username: str | None = None
    pppoe_password: str | None = None
    multicast_routing: bool | None = None
    igmp_snooping: bool | None = None
    restart_wan: bool = True


class ActionResponse(BaseModel):
    ok: bool
    message: str
    details: Any = None
