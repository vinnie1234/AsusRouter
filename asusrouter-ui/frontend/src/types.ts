export interface TelemetryPoint {
  timestamp: string;
  rx_mbps: number;
  tx_mbps: number;
  cpu_percent: number;
  ram_percent: number;
  temp_cpu: number | null;
  temp_2g: number | null;
  temp_5g: number | null;
  clients_online: number;
  latency_ms?: number | null;
  gateway_ms?: number | null;
  google_ms?: number | null;
  microsoft_ms?: number | null;
  healthy?: boolean;
}

export interface WanInfo {
  connected: boolean;
  ip: string;
  gateway: string;
  dns: string[];
  connection_type: string;
  rx_mbps: number;
  tx_mbps: number;
  total_rx_gb: number;
  total_tx_gb: number;
  link_speed_mbps: number | null;
  ddns_host: string | null;
  latency_ms?: number | null;
  gateway_ms?: number | null;
  google_ms?: number | null;
  microsoft_ms?: number | null;
  packet_loss_pct?: number;
}

export interface TrafficAppEntry {
  name: string;
  category: string;
  bytes_down: number;
  bytes_up: number;
  total_bytes: number;
  sessions: number;
}

export type TimeRangeKey = 'live' | '1h' | '6h' | '24h' | '7d' | '30d';

export interface TrafficOverview {
  source: 'bwdpi' | 'conntrack' | 'estimated' | 'demo';
  total_down_bytes: number;
  total_up_bytes: number;
  apps: TrafficAppEntry[];
}

export interface HistoryOverviewResponse {
  range: TimeRangeKey;
  telemetry: TelemetryPoint[];
  traffic: TrafficOverview;
  speedtests: SpeedTestResult[];
  avg_rx_mbps: number;
  peak_rx_mbps: number;
  avg_tx_mbps: number;
  peak_tx_mbps: number;
  avg_latency_ms: number | null;
  uptime_pct: number;
  samples_count: number;
  total_down_bytes?: number;
  total_up_bytes?: number;
}

export interface WifiNeighborNetwork {
  ssid: string;
  bssid: string;
  band: '2.4GHz' | '5GHz' | '6GHz';
  channel: number;
  bandwidth_mhz: number;
  rssi: number;
  noise_dbm: number | null;
  security: string;
  standard: string;
  is_own: boolean;
}

export interface ChannelUsageBucket {
  band: '2.4GHz' | '5GHz';
  channel: number;
  networks_count: number;
  max_rssi: number | null;
  own_ssid: string | null;
  score: number;
}

export interface WifiScanResponse {
  scanned_at: string;
  neighbors: WifiNeighborNetwork[];
  channel_usage: ChannelUsageBucket[];
  recommended_2g: number;
  recommended_5g: number;
  reason_2g?: string | null;
  reason_5g?: string | null;
  note?: string | null;
}

export interface WifiTechBucket {
  standard: string;
  band: string;
  clients_count: number;
  avg_rssi: number | null;
  experience: 'Excellent' | 'Good' | 'Fair' | 'Poor';
  activity_pct: number;
}

export interface SpeedTestResult {
  timestamp: string;
  download_mbps: number;
  upload_mbps: number;
  latency_ms: number | null;
  server: string;
}

export interface SwitchPortInfo {
  id: string;
  label: string;
  kind: 'wan' | 'lan' | 'usb';
  up: boolean;
  speed_mbps: number;
  duplex: string;
}

export interface RadioStatus {
  band: '2.4GHz' | '5GHz' | '6GHz';
  interface: string;
  ssid: string;
  enabled: boolean;
  channel: number | null;
  bandwidth_mhz: number | null;
  noise_dbm: number | null;
  temp_c: number | null;
  clients_count: number;
}

export interface KernelStats {
  conntrack_count: number | null;
  conntrack_max: number | null;
  flow_cache_enabled: boolean | null;
  runner_enabled: boolean | null;
}

export interface AddonsUsbInfo {
  amtm_addons: string[];
  entware_packages: string[];
  entware_total: number;
  usb_devices: string[];
}

export interface AiProtectionInfo {
  enabled: boolean;
  malicious_blocking: boolean;
  ips_enabled: boolean;
  infected_blocking: boolean;
  traffic_analyzer_enabled: boolean;
  qos_enabled: boolean;
  eula_accepted: boolean;
}

export interface SystemMetrics {
  model: string;
  hostname: string;
  firmware: string;
  merlin_build: string;
  uptime_seconds: number;
  boot_time: string | null;
  cpu_percent: number;
  cpu_cores: number[];
  ram_percent: number;
  ram_used_mb: number;
  ram_total_mb: number;
  temp_cpu: number | null;
  temp_2g: number | null;
  temp_5g: number | null;
  led_enabled: boolean;
  load_avg: number[];
}

export interface ClientDevice {
  mac: string;
  name: string;
  ip: string;
  ip_method: string;
  connection_type: 'wired' | '2.4GHz' | '5GHz' | '6GHz' | 'offline' | 'unknown';
  raw_connection_type: string | null;
  node_mac: string | null;
  rssi: number | null;
  tx_rate_mbps: number | null;
  rx_rate_mbps: number | null;
  rx_mbps: number;
  tx_mbps: number;
  online: boolean;
  online_since: string | null;
  blocked: boolean;
  internet_mode: string;
  vendor: string | null;
  guest: boolean;
  wifi_standard?: string | null;
}

export interface ClientConnectionEntry {
  protocol: string;
  dst_ip: string;
  dst_port: string;
  src_port?: string;
  state: string;
  hostname?: string | null;
  service_label?: string | null;
  org_hint?: string | null;
  bytes_up?: number | null;
  bytes_down?: number | null;
}

export interface ClientEventEntry {
  timestamp: string;
  event_type: string;
  summary: string;
}

export interface ClientSamplePoint {
  timestamp: string;
  rssi: number | null;
  link_mbps: number | null;
  rx_mbps: number;
  tx_mbps: number;
}

export interface ClientDestinationHistory {
  dst_ip: string;
  hostname: string | null;
  service_label: string | null;
  org_hint: string | null;
  protocol: string;
  dst_port: string;
  first_seen: string;
  last_seen: string;
  hit_count: number;
  bytes_down: number;
  bytes_up: number;
}

export interface ClientLiveDetail {
  mac: string;
  ip: string;
  dhcp_expires: string | null;
  wifi_interface: string | null;
  wifi_standard: string | null;
  noise_dbm: number | null;
  idle_seconds: number | null;
  rx_total_mb: number | null;
  tx_total_mb: number | null;
  active_connections: ClientConnectionEntry[];
  events: ClientEventEntry[];
  samples: ClientSamplePoint[];
  destination_history: ClientDestinationHistory[];
  ssh_used: boolean;
  note: string | null;
}

export interface WlanNetwork {
  id: string;
  band: '2.4GHz' | '5GHz' | '6GHz';
  slot: number;
  ssid: string;
  enabled: boolean;
  is_guest: boolean;
  hidden: boolean;
  auth_mode: string;
  password: string | null;
  clients_count: number;
  channel: number | null;
  bandwidth: string | null;
}

export interface VpnItem {
  id: string;
  unit: intOrNum;
  kind: 'openvpn_client' | 'openvpn_server' | 'wireguard_client' | 'wireguard_server';
  name: string;
  enabled: boolean;
  configured: boolean;
  supported: boolean;
  state: string;
  ip: string | null;
  remote: string | null;
  protocol: string | null;
  port: number | null;
  username: string | null;
  routing_mode: string | null;
  subnet: string | null;
  can_export_config: boolean;
  server_users: string[];
  rx_mbps: number;
  tx_mbps: number;
  description: string | null;
}

export interface VpnConfigUpsertPayload {
  id?: string | null;
  kind: 'openvpn_client' | 'openvpn_server' | 'wireguard_client' | 'wireguard_server';
  unit?: number | null;
  enabled: boolean;
  description: string;
  remote: string;
  port?: number | null;
  protocol: string;
  username: string;
  password: string;
  routing_mode: string;
  subnet: string;
  netmask: string;
  client_to_client: boolean;
  push_lan: boolean;
  push_dns: boolean;
  raw_config: string;
}

export interface VpnExportResponse {
  id: string;
  filename: string;
  content: string;
  format: 'ovpn' | 'conf';
}

type intOrNum = number;

export interface MeshNode {
  mac: string;
  name: string;
  model: string;
  ip: string;
  firmware: string;
  is_main: boolean;
  online: boolean;
  backhaul_type: string;
  rssi: number | null;
  clients_count: number;
}

export interface PortForwardRule {
  name: string;
  protocol: string;
  external_port: string;
  internal_ip: string;
  internal_port: string;
  enabled: boolean;
}

export interface VpnDirectorRule {
  enabled: boolean;
  description: string;
  local_ip: string;
  remote_ip: string;
  iface: string;
}

export interface DhcpStaticLease {
  mac: string;
  ip: string;
  name: string;
}

export interface DhcpDnsSettings {
  dhcp_enabled: boolean;
  dhcp_start: string;
  dhcp_end: string;
  dhcp_lease: number;
  lan_ip: string;
  lan_netmask: string;
  lan_domain: string;
  lan_dns1: string;
  lan_dns2: string;
  wan_dns_auto: boolean;
  wan_dns1: string;
  wan_dns2: string;
  dot_enabled: boolean;
  static_leases: DhcpStaticLease[];
}

export interface SecuritySettings {
  firewall_enabled: boolean;
  dos_protection: boolean;
  wan_ping_respond: boolean;
  upnp_enabled: boolean;
  wan_web_access: boolean;
  ddns_enabled: boolean;
  ddns_hostname: string;
  port_forwarding_enabled: boolean;
}

export interface SystemConfigSettings {
  hostname: string;
  ntp_server: string;
  reboot_schedule_enabled: boolean;
  smart_connect: boolean;
}

export interface StorageVolume {
  mount: string;
  filesystem: string;
  size: string;
  used: string;
  available: string;
  use_percent: string;
}

export interface VlanInterfaceInfo {
  name: string;
  parent: string;
  vlan_id: number | null;
  ip_cidr: string;
  state: string;
}

export interface BridgeInfo {
  name: string;
  ip_cidr: string;
  interfaces: string[];
}

export interface VlanIptvSettings {
  wan_tag_profile: string;
  internet_vid: string;
  internet_prio: string;
  iptv_vid: string;
  iptv_prio?: string;
  voip_vid: string;
  stb_port: string;
  wan_proto?: string;
  pppoe_username?: string;
  multicast_routing?: boolean;
  igmp_snooping?: boolean;
  vlan_interfaces: VlanInterfaceInfo[];
  bridges: BridgeInfo[];
  sdn_vlans_raw: string[];
}

export interface RouteEntry {
  destination: string;
  gateway: string;
  dev: string;
  raw: string;
}

export interface RouterSettingsBundle {
  loaded_via_ssh: boolean;
  ssh_error: string | null;
  dhcp_dns: DhcpDnsSettings;
  security: SecuritySettings;
  system_config: SystemConfigSettings;
  storage: StorageVolume[];
  vlan_iptv?: VlanIptvSettings;
  routes?: RouteEntry[];
  jffs_scripts?: string[];
}

export interface FirmwareStatus {
  model: string;
  current_version: string;
  is_merlin: boolean;
  latest_version: string | null;
  update_available: boolean;
  release_url: string;
  download_url: string;
  release_notes: string | null;
  web_upgrade_url: string;
  checked_at: string | null;
  source: string;
  error: string | null;
}

export interface SshStatus {
  enabled: boolean;
  connected: boolean;
  entware_installed: boolean;
  host_fingerprint: string | null;
  error: string | null;
  vpn_director_rules: VpnDirectorRule[];
}

export interface ConnectionInfo {
  mode: 'live' | 'demo';
  demo_reason: string | null;
  connected: boolean;
  last_updated: string;
  poll_interval_seconds: number;
  router_host: string;
  web_ui_url: string;
  last_error: string | null;
}

export interface AdGuardDomainStat {
  domain: string;
  count: number;
}

export interface AdGuardClientStat {
  name: string;
  ip: string;
  queries: number;
  blocked: number;
}

export interface AdGuardBlockedLog {
  timestamp: string;
  domain: string;
  client: string;
  reason: string;
  rule: string;
}

export interface AdGuardSummary {
  available: boolean;
  running: boolean;
  protection_enabled: boolean;
  safebrowsing_enabled: boolean;
  version: string;
  ingress_entry?: string | null;
  total_queries: number;
  blocked_filtering: number;
  blocked_safebrowsing: number;
  blocked_parental: number;
  blocked_total: number;
  blocked_ratio_pct: number;
  rules_count: number;
  avg_processing_ms: number;
  hourly_queries: number[];
  hourly_blocked: number[];
  top_blocked_domains: AdGuardDomainStat[];
  top_clients: AdGuardClientStat[];
  recent_blocked: AdGuardBlockedLog[];
  error?: string | null;
}

export interface FirewallAttackEvent {
  timestamp: string;
  src_ip: string;
  dst_port: string;
  protocol: string;
  chain: string;
  interface: string;
}

export interface AiProtectionEvent {
  timestamp: string;
  category: string;
  target: string;
  client: string;
  detail: string;
}

export interface SecurityOverview {
  firewall_dropped_packets: number;
  firewall_dropped_bytes: number;
  dos_dropped_packets: number;
  fw_log_drops: boolean;
  aiprotection_malicious_count: number;
  aiprotection_ips_count: number;
  aiprotection_infected_count: number;
  skynet_blocked_total: number;
  recent_firewall_drops: FirewallAttackEvent[];
  recent_aiprotection_events: AiProtectionEvent[];
  adguard: AdGuardSummary;
}

export interface RouterSnapshot {
  connection: ConnectionInfo;
  system: SystemMetrics;
  wan: WanInfo;
  telemetry: TelemetryPoint[];
  clients: ClientDevice[];
  wlans: WlanNetwork[];
  vpns: VpnItem[];
  mesh_nodes: MeshNode[];
  port_forwards: PortForwardRule[];
  ports: SwitchPortInfo[];
  radios: RadioStatus[];
  kernel: KernelStats;
  addons_usb: AddonsUsbInfo;
  aiprotection: AiProtectionInfo;
  traffic: TrafficOverview;
  wifi_tech: WifiTechBucket[];
  last_speedtest: SpeedTestResult | null;
  ssh: SshStatus;
  settings: RouterSettingsBundle;
  security_overview: SecurityOverview;
}

export interface ActionResponse {
  ok: boolean;
  message: string;
  details?: unknown;
}
