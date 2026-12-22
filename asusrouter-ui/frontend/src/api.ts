import type {
  ActionResponse,
  ClientLiveDetail,
  FirmwareStatus,
  HistoryOverviewResponse,
  RouterSnapshot,
  SpeedTestResult,
  TimeRangeKey,
  VpnConfigUpsertPayload,
  VpnExportResponse,
  WifiScanResponse,
} from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`./api/${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(data.detail || data.message || `HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  getSnapshot: (refresh = false) =>
    request<RouterSnapshot>(`snapshot?refresh=${refresh ? 'true' : 'false'}`),

  getClientLive: (mac: string, range: TimeRangeKey = '24h') =>
    request<ClientLiveDetail>(`clients/${encodeURIComponent(mac)}/live?range=${range}`),

  getHistoryOverview: (range: TimeRangeKey) =>
    request<HistoryOverviewResponse>(`history/overview?range=${range}`),

  getWifiScan: () => request<WifiScanResponse | null>('wifi/scan'),
  runWifiScan: () => request<WifiScanResponse>('wifi/scan', { method: 'POST' }),
  autoFixWifiChannels: () => request<ActionResponse>('wifi/auto-fix', { method: 'POST' }),

  subscribeLive: (
    onSnapshot: (snap: RouterSnapshot) => void,
    onStreamState: (state: 'ws' | 'sse' | 'reconnecting') => void
  ): (() => void) => {
    let closed = false;
    let ws: WebSocket | null = null;
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const startSse = () => {
      if (closed) return;
      es = new EventSource('./api/stream');
      es.onopen = () => onStreamState('sse');
      es.onmessage = (ev) => {
        try {
          onSnapshot(JSON.parse(ev.data) as RouterSnapshot);
          onStreamState('sse');
        } catch {
          // ignore malformed keepalive
        }
      };
      es.onerror = () => {
        onStreamState('reconnecting');
      };
    };

    const connectWs = () => {
      if (closed) return;
      try {
        const httpUrl = new URL('./api/ws', window.location.href);
        httpUrl.protocol = httpUrl.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(httpUrl.toString());
        let gotMessage = false;

        ws.onopen = () => onStreamState('ws');
        ws.onmessage = (ev) => {
          gotMessage = true;
          try {
            onSnapshot(JSON.parse(ev.data) as RouterSnapshot);
            onStreamState('ws');
          } catch {
            // ignore parse error
          }
        };
        ws.onclose = () => {
          if (closed) return;
          if (!gotMessage) {
            // Ingress or proxy blocked WS upgrade -> switch seamlessly to SSE
            startSse();
          } else {
            onStreamState('reconnecting');
            retryTimer = setTimeout(connectWs, 1500);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        startSse();
      }
    };

    connectWs();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
      es?.close();
    };
  },

  getDiagnostics: () => request<Record<string, unknown>>('diagnostics'),
  getFirmware: () => request<FirmwareStatus>('firmware'),
  checkFirmware: () => request<FirmwareStatus>('firmware/check', { method: 'POST' }),
  runSpeedtest: () => request<SpeedTestResult>('speedtest/run', { method: 'POST' }),

  getLogs: (lines = 120) =>
    request<{ lines: string[]; ssh_enabled: boolean }>(`logs?lines=${lines}`),

  setLed: (enabled: boolean) =>
    request<ActionResponse>('actions/led', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  setWlan: (id: string, enabled: boolean) =>
    request<ActionResponse>('actions/wlan', {
      method: 'POST',
      body: JSON.stringify({ id, enabled }),
    }),

  editWlan: (payload: {
    id: string;
    ssid: string;
    password?: string;
    hidden: boolean;
    channel?: number | null;
  }) =>
    request<ActionResponse>('actions/wlan-edit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setVpn: (id: string, enabled: boolean) =>
    request<ActionResponse>('actions/vpn', {
      method: 'POST',
      body: JSON.stringify({ id, enabled }),
    }),

  setClientBlock: (mac: string, blocked: boolean) =>
    request<ActionResponse>('actions/client-block', {
      method: 'POST',
      body: JSON.stringify({ mac, blocked }),
    }),

  renameClient: (mac: string, name: string) =>
    request<ActionResponse>('actions/client-rename', {
      method: 'POST',
      body: JSON.stringify({ mac, name }),
    }),

  wakeOnLan: (mac: string) =>
    request<ActionResponse>('actions/wol', {
      method: 'POST',
      body: JSON.stringify({ mac }),
    }),

  restartService: (service: 'wireless' | 'firewall' | 'httpd' | 'dnsmasq' | 'wan') =>
    request<ActionResponse>('actions/service-restart', {
      method: 'POST',
      body: JSON.stringify({ service }),
    }),

  rebootRouter: () => request<ActionResponse>('actions/reboot', { method: 'POST' }),

  saveDhcpDns: (payload: {
    dhcp_enabled: boolean;
    dhcp_start: string;
    dhcp_end: string;
    dhcp_lease: number;
    lan_domain: string;
    lan_dns1: string;
    lan_dns2: string;
    wan_dns_auto: boolean;
    wan_dns1: string;
    wan_dns2: string;
    dot_enabled: boolean;
  }) =>
    request<ActionResponse>('settings/dhcp-dns', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  addStaticLease: (mac: string, ip: string, name: string) =>
    request<ActionResponse>('settings/static-lease', {
      method: 'POST',
      body: JSON.stringify({ mac, ip, name }),
    }),

  deleteStaticLease: (mac: string) =>
    request<ActionResponse>('settings/static-lease/delete', {
      method: 'POST',
      body: JSON.stringify({ mac }),
    }),

  addPortForward: (payload: {
    name: string;
    protocol: 'TCP' | 'UDP' | 'BOTH';
    external_port: string;
    internal_ip: string;
    internal_port: string;
  }) =>
    request<ActionResponse>('settings/port-forward', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deletePortForward: (index: number) =>
    request<ActionResponse>('settings/port-forward/delete', {
      method: 'POST',
      body: JSON.stringify({ index }),
    }),

  editPortForward: (payload: {
    index: number;
    name: string;
    protocol: 'TCP' | 'UDP' | 'BOTH';
    external_port: string;
    internal_ip: string;
    internal_port: string;
  }) =>
    request<ActionResponse>('settings/port-forward/edit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveSecurity: (payload: {
    firewall_enabled: boolean;
    dos_protection: boolean;
    wan_ping_respond: boolean;
    upnp_enabled: boolean;
    wan_web_access: boolean;
    port_forwarding_enabled: boolean;
  }) =>
    request<ActionResponse>('settings/security', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveSystemConfig: (payload: {
    hostname: string;
    ntp_server: string;
    reboot_schedule_enabled: boolean;
    smart_connect: boolean;
  }) =>
    request<ActionResponse>('settings/system', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveVlanIptv: (payload: {
    wan_tag_profile: string;
    internet_vid: string;
    internet_prio: string;
    iptv_vid: string;
    iptv_prio: string;
    voip_vid: string;
    stb_port: string;
    wan_proto?: string;
    pppoe_username?: string;
    pppoe_password?: string;
    multicast_routing?: boolean;
    igmp_snooping?: boolean;
    restart_wan?: boolean;
  }) =>
    request<ActionResponse>('settings/vlan-iptv', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setFirewallLogging: (enabled: boolean) =>
    request<ActionResponse>('actions/firewall-logging', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  setAdGuardProtection: (enabled: boolean) =>
    request<ActionResponse>('actions/adguard-protection', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  resetSshHostKey: () =>
    request<ActionResponse>('actions/ssh-reset-host-key', {
      method: 'POST',
    }),

  saveVpn: (payload: VpnConfigUpsertPayload) =>
    request<ActionResponse>('vpn/save', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteVpn: (id: string) =>
    request<ActionResponse>(`vpn/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  exportVpn: (id: string) =>
    request<VpnExportResponse>(`vpn/${encodeURIComponent(id)}/export`),

  addVpnUser: (id: string, username: string, password: string) =>
    request<ActionResponse>(`vpn/${encodeURIComponent(id)}/users`, {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  deleteVpnUser: (id: string, username: string) =>
    request<ActionResponse>(
      `vpn/${encodeURIComponent(id)}/users/${encodeURIComponent(username)}`,
      { method: 'DELETE' }
    ),

  toggleDemo: (enabled?: boolean) =>
    request<RouterSnapshot>(
      enabled === undefined ? 'demo/toggle' : `demo/toggle?enabled=${enabled}`,
      { method: 'POST' }
    ),
};
