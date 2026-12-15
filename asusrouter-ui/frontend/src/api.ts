import type { ActionResponse, FirmwareStatus, RouterSnapshot } from './types';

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

  getDiagnostics: () => request<Record<string, unknown>>('diagnostics'),
  getFirmware: () => request<FirmwareStatus>('firmware'),
  checkFirmware: () => request<FirmwareStatus>('firmware/check', { method: 'POST' }),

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

  toggleDemo: (enabled?: boolean) =>
    request<RouterSnapshot>(
      enabled === undefined ? 'demo/toggle' : `demo/toggle?enabled=${enabled}`,
      { method: 'POST' }
    ),
};
