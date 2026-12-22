import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Cpu,
  Laptop,
  Lightbulb,
  Play,
  Router,
  Shield,
  ShieldCheck,
  Smartphone,
  Tv,
  Wifi,
} from 'lucide-react';
import { api } from '../api';
import { DonutChart } from '../components/DonutChart';
import { RouterFaceplateSvg } from '../components/RouterFaceplateSvg';
import { TimeRangePicker } from '../components/TimeRangePicker';
import { UniFiChart } from '../components/UniFiChart';
import {
  Badge,
  Card,
  ToggleSwitch,
  formatMbps,
  formatUptime,
} from '../components/UiPrimitives';
import type { FirmwareStatus, HistoryOverviewResponse, RouterSnapshot, TimeRangeKey } from '../types';
import type { ClientFilterType } from './ClientsView';

const PALETTE = ['#38BDF8', '#10B981', '#F59E0B', '#A78BFA', '#FB7185', '#60A5FA'];

function formatTrafficBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function integrateTelemetryBytes(points: { timestamp: string; rx_mbps: number; tx_mbps: number }[]): {
  down: number;
  up: number;
} {
  if (!points.length) return { down: 0, up: 0 };
  let down = 0;
  let up = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    const t0 = Date.parse(prev.timestamp);
    const t1 = Date.parse(cur.timestamp);
    const dt = Number.isFinite(t0) && Number.isFinite(t1) ? Math.min(60, Math.max(1, (t1 - t0) / 1000)) : 2;
    down += ((Math.max(0, prev.rx_mbps) + Math.max(0, cur.rx_mbps)) * 0.5) * 125_000 * dt;
    up += ((Math.max(0, prev.tx_mbps) + Math.max(0, cur.tx_mbps)) * 0.5) * 125_000 * dt;
  }
  return { down: Math.round(down), up: Math.round(up) };
}

export function DashboardView({
  snapshot,
  firmware,
  busyKey,
  onToggleLed,
  onToggleWlan,
  onToggleVpn,
  onRunSpeedtest,
  onNavigate,
  onNavigateClients,
  onSelectClient,
}: {
  snapshot: RouterSnapshot;
  firmware: FirmwareStatus | null;
  busyKey: string | null;
  onToggleLed: (enabled: boolean) => void;
  onToggleWlan: (id: string, enabled: boolean) => void;
  onToggleVpn: (id: string, enabled: boolean) => void;
  onRunSpeedtest: () => void;
  onNavigate: (tab: string) => void;
  onNavigateClients: (filter: ClientFilterType) => void;
  onSelectClient: (mac: string) => void;
}) {
  const [chartTab, setChartTab] = useState<'activity' | 'system' | 'latency'>('activity');
  const [activityFilter, setActivityFilter] = useState<'all' | 'download' | 'upload'>('all');
  const [clientMode, setClientMode] = useState<'wifi' | 'types'>('wifi');
  const [timeRange, setTimeRange] = useState<TimeRangeKey>('live');
  const [historyData, setHistoryData] = useState<HistoryOverviewResponse | null>(null);

  useEffect(() => {
    if (timeRange === 'live') {
      setHistoryData(null);
      return;
    }
    let cancelled = false;
    const load = () => {
      api
        .getHistoryOverview(timeRange)
        .then((res) => {
          if (!cancelled) setHistoryData(res);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [timeRange]);

  const {
    system,
    wan,
    clients,
    telemetry: liveTelemetry,
    wlans,
    vpns,
    mesh_nodes,
    ports,
    radios,
    kernel,
    aiprotection,
    traffic: liveTraffic,
    wifi_tech,
    last_speedtest,
  } = snapshot;

  const telemetry =
    timeRange !== 'live' && historyData && historyData.telemetry.length > 0
      ? historyData.telemetry
      : liveTelemetry;
  const chartVolume =
    timeRange !== 'live' && historyData
      ? {
          down: historyData.total_down_bytes ?? integrateTelemetryBytes(telemetry).down,
          up: historyData.total_up_bytes ?? integrateTelemetryBytes(telemetry).up,
        }
      : integrateTelemetryBytes(telemetry);
  const traffic =
    timeRange !== 'live' && historyData && historyData.traffic.apps.length > 0
      ? historyData.traffic
      : liveTraffic;

  const onlineClients = clients.filter((c) => c.online && !c.blocked);
  const wiredClients = onlineClients.filter((c) => c.connection_type === 'wired');
  const band5Clients = onlineClients.filter((c) => c.connection_type === '5GHz');
  const band24Clients = onlineClients.filter((c) => c.connection_type === '2.4GHz');
  const guestClients = onlineClients.filter((c) => c.guest);

  const labels = telemetry.map((t) => t.timestamp);
  const guestWlan = wlans.find((w) => w.is_guest);
  const primaryVpn =
    vpns.find(
      (v) =>
        v.configured &&
        (v.kind === 'wireguard_client' || v.kind === 'openvpn_client')
    ) ?? vpns.find((v) => v.configured);

  // Traffic Identification Donut
  const totalIdentifiedBytes = traffic.total_down_bytes + traffic.total_up_bytes;
  const trafficSegments = traffic.apps.slice(0, 6).map((app, i) => ({
    label: app.name,
    value: app.total_bytes > 0 ? app.total_bytes : Math.max(1, app.sessions),
    color: PALETTE[i % PALETTE.length],
  }));

  // WiFi Tech vs Client Types Donut
  const totalWifiClients = wifi_tech.reduce((acc, w) => acc + w.clients_count, 0);
  const clientTypeRows: {
    label: string;
    count: number;
    pct: number;
    filter: ClientFilterType;
    exp: string;
  }[] = [
    {
      label: 'Wi-Fi 5 GHz',
      count: band5Clients.length,
      pct: onlineClients.length ? (band5Clients.length / onlineClients.length) * 100 : 0,
      filter: '5GHz',
      exp: 'Excellent',
    },
    {
      label: 'Wi-Fi 2.4 GHz',
      count: band24Clients.length,
      pct: onlineClients.length ? (band24Clients.length / onlineClients.length) * 100 : 0,
      filter: '2.4GHz',
      exp: 'Good',
    },
    {
      label: 'Bekabeld LAN',
      count: wiredClients.length,
      pct: onlineClients.length ? (wiredClients.length / onlineClients.length) * 100 : 0,
      filter: 'wired',
      exp: '100%',
    },
    ...(guestClients.length > 0
      ? [
          {
            label: 'Gastnetwerk',
            count: guestClients.length,
            pct: onlineClients.length ? (guestClients.length / onlineClients.length) * 100 : 0,
            filter: 'guest' as ClientFilterType,
            exp: 'Actief',
          },
        ]
      : []),
  ];

  const wifiSegments =
    clientMode === 'wifi'
      ? wifi_tech.map((w, i) => ({
          label: `${w.standard} ${w.band}`,
          value: w.clients_count,
          color: PALETTE[i % PALETTE.length],
        }))
      : clientTypeRows
          .filter((r) => r.count > 0)
          .map((r, i) => ({
            label: r.label,
            value: r.count,
            color: PALETTE[i % PALETTE.length],
          }));

  const healthPoints = telemetry.slice(-28);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT UNIFI HARDWARE & HEALTH COLUMN */}
        <div className="space-y-4 xl:col-span-3">
          <Card className="p-4">
            <RouterFaceplateSvg
              model={system.model}
              ports={ports}
              ledEnabled={system.led_enabled}
            />

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">{system.hostname}</span>
                <Badge tone="sky">Merlin {system.firmware}</Badge>
              </div>

              {firmware?.update_available && (
                <button
                  type="button"
                  onClick={() => onNavigate('system')}
                  className="w-full cursor-pointer rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-left text-[11px] font-medium text-amber-300 hover:bg-amber-500/25"
                >
                  Firmware update: {firmware.latest_version} →
                </button>
              )}

              <dl className="space-y-1.5 border-t border-slate-800/80 pt-2.5">
                <div className="flex justify-between">
                  <dt className="text-slate-500">WAN IP</dt>
                  <dd className="tabular-nums font-medium text-slate-200">{wan.ip}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Gateway IP</dt>
                  <dd className="tabular-nums text-slate-300">{wan.gateway}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">System Uptime</dt>
                  <dd className="tabular-nums text-slate-200">
                    {formatUptime(system.uptime_seconds)}
                  </dd>
                </div>
              </dl>

              {/* Internet & Multi-Ping */}
              <div className="space-y-2 border-t border-slate-800/80 pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Internet</span>
                  <Badge tone={wan.connected ? 'emerald' : 'rose'}>
                    {wan.connected ? 'Online (100%)' : 'Offline'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Activity</span>
                  <span className="tabular-nums font-medium">
                    <span className="text-sky-300">↓ {formatMbps(wan.rx_mbps)}</span>{' '}
                    <span className="text-purple-300">↑ {formatMbps(wan.tx_mbps)}</span>
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 pt-1 text-center text-[10px]">
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 py-1.5">
                    <div className="text-slate-500">Microsoft</div>
                    <div className="tabular-nums font-semibold text-sky-300">
                      {wan.microsoft_ms !== null && wan.microsoft_ms !== undefined
                        ? `${wan.microsoft_ms} ms`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 py-1.5">
                    <div className="text-slate-500">Google</div>
                    <div className="tabular-nums font-semibold text-emerald-300">
                      {wan.google_ms !== null && wan.google_ms !== undefined
                        ? `${wan.google_ms} ms`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-900/70 py-1.5">
                    <div className="text-slate-500">Cloudflare</div>
                    <div className="tabular-nums font-semibold text-amber-300">
                      {wan.latency_ms !== null && wan.latency_ms !== undefined
                        ? `${wan.latency_ms} ms`
                        : '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Internet Health Bar */}
              <div className="border-t border-slate-800/80 pt-2.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-slate-400">
                    Internet Health{' '}
                    <span className="text-[10px] text-slate-500">
                      ({timeRange === 'live' ? 'Live' : timeRange})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('traffic')}
                    className="cursor-pointer text-[11px] font-medium text-sky-400 hover:text-sky-300"
                  >
                    See All →
                  </button>
                </div>
                <div className="flex gap-0.5">
                  {(healthPoints.length
                    ? healthPoints
                    : [{ healthy: true, latency_ms: 0 }]
                  ).map((pt, i) => (
                    <span
                      key={i}
                      className={`h-2 flex-1 rounded-xs ${
                        pt.healthy === false
                          ? 'bg-rose-500'
                          : (pt.latency_ms ?? 0) > 45
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                      }`}
                    />
                  ))}
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                  <span>
                    {historyData && timeRange !== 'live'
                      ? `Uptime ${historyData.uptime_pct}% (${historyData.samples_count} metingen)`
                      : 'Historie'}
                  </span>
                  <span>Loss {(wan.packet_loss_pct ?? 0).toFixed(0)}%</span>
                </div>
              </div>

              {/* Speed Test */}
              <div className="border-t border-slate-800/80 pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Speed Test</span>
                  <button
                    type="button"
                    disabled={busyKey === 'speedtest'}
                    onClick={onRunSpeedtest}
                    className="cursor-pointer inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:text-sky-300 disabled:opacity-50"
                  >
                    <Play className="h-3 w-3" />
                    {busyKey === 'speedtest' ? 'Testen...' : 'Run Now'}
                  </button>
                </div>
                {last_speedtest ? (
                  <div className="mt-1 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">
                      {new Date(last_speedtest.timestamp).toLocaleTimeString('nl-NL', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span className="tabular-nums font-medium">
                      <span className="text-sky-300">↓ {last_speedtest.download_mbps} Mbps</span>{' '}
                      <span className="text-purple-300">↑ {last_speedtest.upload_mbps} Mbps</span>
                    </span>
                  </div>
                ) : (
                  <div className="mt-1 text-[11px] text-slate-500">Klik Run Now om te testen</div>
                )}
              </div>
            </div>
          </Card>

          {/* Quick Controls */}
          <Card className="space-y-2 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-300">
                <Lightbulb className="h-3.5 w-3.5 text-amber-400" /> Router LEDs
              </span>
              <ToggleSwitch
                checked={system.led_enabled}
                disabled={busyKey === 'led'}
                onChange={onToggleLed}
                label="Router LEDs"
              />
            </div>
            {guestWlan && (
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 truncate text-slate-300">
                  <Wifi className="h-3.5 w-3.5 text-sky-400" /> {guestWlan.ssid}
                </span>
                <ToggleSwitch
                  checked={guestWlan.enabled}
                  disabled={busyKey === `wlan-${guestWlan.id}`}
                  onChange={(next) => onToggleWlan(guestWlan.id, next)}
                  label="Gastnetwerk"
                />
              </div>
            )}
            {primaryVpn && (
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 truncate text-slate-300">
                  <Shield className="h-3.5 w-3.5 text-emerald-400" /> {primaryVpn.name}
                </span>
                <ToggleSwitch
                  checked={primaryVpn.enabled}
                  disabled={busyKey === `vpn-${primaryVpn.id}`}
                  onChange={(next) => onToggleVpn(primaryVpn.id, next)}
                  label="Primary VPN"
                />
              </div>
            )}
          </Card>

          {/* Security & Ad-Block Summary */}
          <Card className="p-4">
            <button
              type="button"
              onClick={() => onNavigate('firewall')}
              className="group mb-2.5 flex w-full cursor-pointer items-center justify-between text-xs font-semibold text-white hover:text-sky-300"
            >
              <span className="flex items-center gap-2">
                <Shield className="h-3.5 w-3.5 text-sky-400" />
                Beveiliging &amp; Ad-Block
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-sky-300" />
            </button>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Firewall / DDoS drops</span>
                <span className="tabular-nums font-medium text-rose-300">
                  {snapshot.security_overview.firewall_dropped_packets.toLocaleString('nl-NL')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">AiProtection</span>
                <span
                  className={`font-medium ${
                    snapshot.aiprotection.enabled ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {snapshot.aiprotection.enabled ? 'Actief' : 'Uit'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">AdGuard geblokkeerd</span>
                <span className="tabular-nums font-medium text-sky-300">
                  {snapshot.security_overview.adguard.available
                    ? `${snapshot.security_overview.adguard.blocked_total.toLocaleString('nl-NL')} (${snapshot.security_overview.adguard.blocked_ratio_pct.toFixed(1)}%)`
                    : 'Offline'}
                </span>
              </div>
            </div>
          </Card>
        </div>

        {/* RIGHT MAIN UNIFI BENTO CANVAS */}
        <div className="space-y-4 xl:col-span-9">
          {/* Top 2x2 Bento Row */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Card 1: Traffic Identification */}
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('traffic')}
                  className="group flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-white hover:text-sky-300"
                >
                  <span>Traffic Identification</span>
                  <ChevronRight className="h-4 w-4 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-sky-300" />
                </button>
                <div className="flex items-center gap-2.5 tabular-nums text-xs">
                  <span className="text-sky-300">↓ {formatTrafficBytes(traffic.total_down_bytes)}</span>
                  <span className="text-purple-300">↑ {formatTrafficBytes(traffic.total_up_bytes)}</span>
                </div>
              </div>

              {traffic.apps.length > 0 ? (
                <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                  <button
                    type="button"
                    onClick={() => onNavigate('traffic')}
                    className="cursor-pointer transition hover:scale-[1.03]"
                  >
                    <DonutChart
                      size={122}
                      segments={trafficSegments}
                      centerValue={
                        totalIdentifiedBytes > 0
                          ? formatTrafficBytes(totalIdentifiedBytes)
                          : `${traffic.apps.reduce((a, b) => a + b.sessions, 0)}`
                      }
                      centerLabel={totalIdentifiedBytes > 0 ? 'Identified' : 'Sessies'}
                    />
                  </button>

                  <div className="w-full min-w-0 flex-1">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-500">
                        <tr>
                          <th className="pb-1.5">Name</th>
                          <th className="pb-1.5 text-right">Down</th>
                          <th className="pb-1.5 text-right">Up</th>
                          <th className="pb-1.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {traffic.apps.slice(0, 5).map((app, i) => (
                          <tr
                            key={app.name}
                            onClick={() => onNavigate('traffic')}
                            className="cursor-pointer hover:bg-slate-900/60"
                          >
                            <td className="py-1.5 pr-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
                                />
                                <span className="truncate font-medium text-slate-200">{app.name}</span>
                              </div>
                            </td>
                            <td className="py-1.5 text-right tabular-nums text-sky-300">
                              {app.bytes_down > 0 ? formatTrafficBytes(app.bytes_down) : '—'}
                            </td>
                            <td className="py-1.5 text-right tabular-nums text-purple-300">
                              {app.bytes_up > 0 ? formatTrafficBytes(app.bytes_up) : '—'}
                            </td>
                            <td className="py-1.5 text-right tabular-nums font-medium text-slate-200">
                              {app.total_bytes > 0
                                ? formatTrafficBytes(app.total_bytes)
                                : `${app.sessions}×`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="py-7 text-center text-xs text-slate-500">
                  Verkeer wordt verzameld... Klik op Traffic Identification voor details.
                </div>
              )}
            </Card>

            {/* Card 2: WiFi Technology / Client Types */}
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onNavigateClients('online')}
                  className="group flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-white hover:text-sky-300"
                >
                  <span>{clientMode === 'wifi' ? 'WiFi Technology' : 'Client Device Types'}</span>
                  <ChevronRight className="h-4 w-4 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-sky-300" />
                </button>
                <div className="flex rounded-lg border border-slate-800 bg-slate-900/70 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setClientMode('wifi')}
                    className={`cursor-pointer rounded-md px-2 py-0.5 ${
                      clientMode === 'wifi' ? 'bg-sky-500 text-white' : 'text-slate-400'
                    }`}
                  >
                    WiFi Tech
                  </button>
                  <button
                    type="button"
                    onClick={() => setClientMode('types')}
                    className={`cursor-pointer rounded-md px-2 py-0.5 ${
                      clientMode === 'types' ? 'bg-sky-500 text-white' : 'text-slate-400'
                    }`}
                  >
                    Alles
                  </button>
                </div>
              </div>

              <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                <DonutChart
                  size={122}
                  segments={wifiSegments}
                  centerValue={String(
                    clientMode === 'wifi' ? totalWifiClients : onlineClients.length
                  )}
                  centerLabel={clientMode === 'wifi' ? 'WiFi Clients' : 'Total Clients'}
                />

                <div className="w-full min-w-0 flex-1">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="pb-1.5">Type</th>
                        <th className="pb-1.5">Activity</th>
                        <th className="pb-1.5">Experience</th>
                        <th className="pb-1.5 text-right">Clients</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50">
                      {clientMode === 'wifi'
                        ? wifi_tech.map((w, i) => (
                            <tr
                              key={`${w.standard}-${w.band}`}
                              onClick={() =>
                                onNavigateClients(w.band === '5GHz' ? '5GHz' : '2.4GHz')
                              }
                              className="cursor-pointer hover:bg-slate-900/60"
                            >
                              <td className="py-1.5 pr-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
                                  />
                                  <span className="font-medium text-slate-200">
                                    {w.standard} · {w.band}
                                  </span>
                                </div>
                              </td>
                              <td className="py-1.5 pr-2">
                                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${Math.max(10, w.activity_pct)}%`,
                                      backgroundColor: PALETTE[i % PALETTE.length],
                                    }}
                                  />
                                </div>
                              </td>
                              <td className="py-1.5">
                                <span
                                  className={`font-medium ${
                                    w.experience === 'Excellent'
                                      ? 'text-emerald-400'
                                      : w.experience === 'Good'
                                        ? 'text-sky-300'
                                        : 'text-amber-300'
                                  }`}
                                >
                                  {w.experience}
                                </span>
                              </td>
                              <td className="py-1.5 text-right tabular-nums font-semibold text-white">
                                {w.clients_count}
                              </td>
                            </tr>
                          ))
                        : clientTypeRows.map((row, i) => (
                            <tr
                              key={row.label}
                              onClick={() => onNavigateClients(row.filter)}
                              className="cursor-pointer hover:bg-slate-900/60"
                            >
                              <td className="py-1.5 pr-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="h-2 w-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
                                  />
                                  <span className="font-medium text-slate-200">{row.label}</span>
                                </div>
                              </td>
                              <td className="py-1.5 pr-2">
                                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${Math.max(8, row.pct)}%`,
                                      backgroundColor: PALETTE[i % PALETTE.length],
                                    }}
                                  />
                                </div>
                              </td>
                              <td className="py-1.5 text-emerald-400">{row.exp}</td>
                              <td className="py-1.5 text-right tabular-nums font-semibold text-white">
                                {row.count}
                              </td>
                            </tr>
                          ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Card>

            {/* Card 3: Most Active Clients */}
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => onNavigateClients('online')}
                  className="group flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-white hover:text-sky-300"
                >
                  <span>Most Active Clients</span>
                  <ChevronRight className="h-4 w-4 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-sky-300" />
                </button>
                <span className="tabular-nums text-xs text-slate-400">
                  {onlineClients.length} online
                </span>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {onlineClients.slice(0, 8).map((c) => {
                  const lower = `${c.name} ${c.vendor ?? ''}`.toLowerCase();
                  const Icon =
                    lower.includes('iphone') || lower.includes('phone') || lower.includes('a54')
                      ? Smartphone
                      : lower.includes('tv') || lower.includes('oled') || lower.includes('sonos')
                        ? Tv
                        : Laptop;
                  return (
                    <button
                      key={c.mac}
                      type="button"
                      onClick={() => onSelectClient(c.mac)}
                      className="flex min-w-[104px] shrink-0 cursor-pointer flex-col items-center rounded-xl border border-slate-800/80 bg-slate-900/60 p-2.5 text-center transition hover:border-sky-500/50 hover:bg-slate-900"
                    >
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-sky-400">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="mt-1.5 w-full truncate text-[11px] font-medium text-slate-200">
                        {c.name}
                      </div>
                      <div className="mt-0.5 tabular-nums text-[10px] text-slate-400">
                        {c.connection_type === 'wired' ? 'LAN' : c.connection_type}
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>

            {/* Card 4: Access Points, Radios & Kernel */}
            <Card className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => onNavigate('topology')}
                  className="group flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-white hover:text-sky-300"
                >
                  <span>Access Points & Radios</span>
                  <ChevronRight className="h-4 w-4 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-sky-300" />
                </button>
                <span className="tabular-nums text-xs text-slate-400">
                  {kernel.conntrack_count !== null
                    ? `NAT ${kernel.conntrack_count} sessies`
                    : `${mesh_nodes.length} node(s)`}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {mesh_nodes.slice(0, 2).map((n) => (
                  <button
                    key={n.mac}
                    type="button"
                    onClick={() => onNavigate('topology')}
                    className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2 text-left transition hover:border-sky-500/40"
                  >
                    <Router className="h-5 w-5 shrink-0 text-sky-400" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-white">{n.name}</div>
                      <div className="tabular-nums text-[10px] text-slate-400">
                        {n.clients_count} clients · {n.backhaul_type}
                      </div>
                    </div>
                  </button>
                ))}
                {radios.map((r) => (
                  <button
                    key={r.interface}
                    type="button"
                    onClick={() => onNavigate('wifi')}
                    className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2 text-left text-xs transition hover:border-sky-500/40"
                  >
                    <div>
                      <div className="font-semibold text-white">{r.band}</div>
                      <div className="text-[10px] text-slate-400">
                        Ch {r.channel ?? 'Auto'}
                        {r.bandwidth_mhz ? ` · ${r.bandwidth_mhz}MHz` : ''}
                      </div>
                    </div>
                    <div className="text-right tabular-nums text-[10px] text-amber-300">
                      {r.temp_c ? `${r.temp_c}°C` : `${r.clients_count}x`}
                    </div>
                  </button>
                ))}
              </div>
            </Card>
          </div>

          {/* FULL-WIDTH UNIFI CHART CARD */}
          <Card className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-xl border border-slate-800 bg-slate-900/70 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setChartTab('activity')}
                    className={`cursor-pointer rounded-lg px-3 py-1 font-medium transition ${
                      chartTab === 'activity'
                        ? 'bg-sky-500 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Internet Activity
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartTab('system')}
                    className={`cursor-pointer rounded-lg px-3 py-1 font-medium transition ${
                      chartTab === 'system'
                        ? 'bg-sky-500 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    CPU & RAM
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartTab('latency')}
                    className={`cursor-pointer rounded-lg px-3 py-1 font-medium transition ${
                      chartTab === 'latency'
                        ? 'bg-sky-500 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Latency (ms)
                  </button>
                </div>

                {timeRange === 'live' ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    Live
                  </span>
                ) : (
                  <span className="text-xs text-sky-300">
                    Tijdvak: {timeRange} ({historyData?.samples_count ?? telemetry.length} metingen)
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <TimeRangePicker value={timeRange} onChange={setTimeRange} compact />

              {chartTab === 'activity' && (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex rounded-xl border border-slate-800 bg-slate-900/70 p-0.5 text-xs">
                    {(['all', 'download', 'upload'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setActivityFilter(mode)}
                        className={`cursor-pointer rounded-lg px-2.5 py-1 capitalize transition ${
                          activityFilter === mode
                            ? 'bg-sky-500 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {mode === 'all' ? 'All' : mode}
                      </button>
                    ))}
                  </div>
                  <div
                    className="flex items-center gap-3 tabular-nums text-xs"
                    title={`Totaal in dit grafiekvenster (${timeRange === 'live' ? 'Live' : timeRange})`}
                  >
                    <span className="text-sky-300">
                      <ArrowDownLeft className="mr-0.5 inline h-3.5 w-3.5" />
                      {formatTrafficBytes(chartVolume.down)}
                    </span>
                    <span className="text-purple-300">
                      <ArrowUpRight className="mr-0.5 inline h-3.5 w-3.5" />
                      {formatTrafficBytes(chartVolume.up)}
                    </span>
                  </div>
                </div>
              )}

              {chartTab === 'system' && (
                <div className="flex items-center gap-3 tabular-nums text-xs text-slate-400">
                  <span>
                    <Cpu className="mr-1 inline h-3.5 w-3.5 text-amber-400" />
                    CPU {system.cpu_percent.toFixed(0)}% ({system.temp_cpu ?? '—'}°C)
                  </span>
                  <span>
                    RAM {system.ram_percent.toFixed(0)}% ({system.ram_used_mb.toFixed(0)} MB)
                  </span>
                  {kernel.flow_cache_enabled !== null && (
                    <Badge tone={kernel.flow_cache_enabled ? 'emerald' : 'neutral'}>
                      HW Offload {kernel.flow_cache_enabled ? 'Aan' : 'Uit'}
                    </Badge>
                  )}
                </div>
              )}
              </div>
            </div>

            {chartTab === 'activity' && (
              <UniFiChart
                height={255}
                labels={labels}
                unit=" Mbps"
                barValues={telemetry.map((t) => t.clients_online)}
                barLabel="Clients"
                series={[
                  ...(activityFilter !== 'upload'
                    ? [
                        {
                          label: 'Download',
                          color: '#38BDF8',
                          values: telemetry.map((t) => t.rx_mbps),
                        },
                      ]
                    : []),
                  ...(activityFilter !== 'download'
                    ? [
                        {
                          label: 'Upload',
                          color: '#A78BFA',
                          values: telemetry.map((t) => t.tx_mbps),
                        },
                      ]
                    : []),
                ]}
              />
            )}

            {chartTab === 'system' && (
              <UniFiChart
                height={255}
                labels={labels}
                unit="%"
                maxOverride={100}
                barValues={telemetry.map((t) => t.clients_online)}
                barLabel="Clients"
                series={[
                  { label: 'CPU', color: '#F59E0B', values: telemetry.map((t) => t.cpu_percent) },
                  { label: 'RAM', color: '#818CF8', values: telemetry.map((t) => t.ram_percent) },
                ]}
              />
            )}

            {chartTab === 'latency' && (
              <UniFiChart
                height={255}
                labels={labels}
                unit=" ms"
                series={[
                  {
                    label: 'Cloudflare',
                    color: '#F59E0B',
                    values: telemetry.map((t) => t.latency_ms ?? 0),
                  },
                  {
                    label: 'Google',
                    color: '#10B981',
                    values: telemetry.map((t) => t.google_ms ?? 0),
                  },
                  {
                    label: 'Microsoft',
                    color: '#38BDF8',
                    values: telemetry.map((t) => t.microsoft_ms ?? 0),
                  },
                ]}
              />
            )}
          </Card>

          {/* Conditional AiProtection (ONLY rendered when enabled on router) */}
          {aiprotection.enabled && (
            <Card className="p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">
                    AiProtection & Traffic Analyzer (Trend Micro)
                  </h3>
                </div>
                <Badge tone="emerald">Actief op router</Badge>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
                  <div className="text-slate-400">Kwaadaardige sites</div>
                  <div className="mt-1 font-semibold text-emerald-300">
                    {aiprotection.malicious_blocking ? 'Geblokkeerd' : 'Uit'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
                  <div className="text-slate-400">Two-Way IPS</div>
                  <div className="mt-1 font-semibold text-emerald-300">
                    {aiprotection.ips_enabled ? 'Actief' : 'Uit'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
                  <div className="text-slate-400">Geïnfecteerde apparaten</div>
                  <div className="mt-1 font-semibold text-emerald-300">
                    {aiprotection.infected_blocking ? 'Beschermd' : 'Uit'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
                  <div className="text-slate-400">Traffic Analyzer / QoS</div>
                  <div className="mt-1 font-semibold text-sky-300">
                    {aiprotection.traffic_analyzer_enabled ? 'Aan' : 'Uit'}
                    {aiprotection.qos_enabled ? ' · QoS Aan' : ''}
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
