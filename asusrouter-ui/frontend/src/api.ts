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

  toggleDemo: (enabled?: boolean) =>
    request<RouterSnapshot>(
      enabled === undefined ? 'demo/toggle' : `demo/toggle?enabled=${enabled}`,
      { method: 'POST' }
    ),
};
