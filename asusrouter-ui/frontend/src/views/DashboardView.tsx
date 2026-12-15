import { useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Cpu,
  EthernetPort,
  Gauge,
  Globe,
  Laptop,
  Lightbulb,
  Play,
  Radio,
  Shield,
  ShieldCheck,
  Smartphone,
  Thermometer,
  Tv,
  Wifi,
} from 'lucide-react';
import { AreaChart } from '../components/AreaChart';
import { DonutChart } from '../components/DonutChart';
import {
  Badge,
  Card,
  ToggleSwitch,
  formatMbps,
  formatUptime,
} from '../components/UiPrimitives';
import type { FirmwareStatus, RouterSnapshot } from '../types';

const PALETTE = ['#38BDF8', '#10B981', '#F59E0B', '#A78BFA', '#FB7185', '#60A5FA'];

function formatTrafficBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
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
  onSelectClient: (mac: string) => void;
}) {
  const [activityFilter, setActivityFilter] = useState<'all' | 'download' | 'upload'>('all');

  const {
    system,
    wan,
    clients,
    telemetry,
    wlans,
    vpns,
    mesh_nodes,
    ports,
    radios,
    kernel,
    aiprotection,
    traffic,
    wifi_tech,
    last_speedtest,
  } = snapshot;

  const onlineClients = clients.filter((c) => c.online && !c.blocked);
  const wiredCount = onlineClients.filter((c) => c.connection_type === 'wired').length;
  const wifiCount = onlineClients.length - wiredCount;

  const labels = telemetry.map((t) => t.timestamp);
  const guestWlan = wlans.find((w) => w.is_guest);
  const primaryVpn = vpns.find(
    (v) => v.kind === 'wireguard_client' || v.kind === 'openvpn_client'
  );

  // Traffic Identification Donut
  const totalIdentifiedBytes = traffic.total_down_bytes + traffic.total_up_bytes;
  const trafficSegments = traffic.apps.slice(0, 6).map((app, i) => ({
    label: app.name,
    value: app.total_bytes > 0 ? app.total_bytes : Math.max(1, app.sessions),
    color: PALETTE[i % PALETTE.length],
  }));

  // WiFi Tech Donut
  const totalWifiClients = wifi_tech.reduce((acc, w) => acc + w.clients_count, 0);
  const wifiSegments = wifi_tech.map((w, i) => ({
    label: `${w.standard} ${w.band}`,
    value: w.clients_count,
    color: PALETTE[i % PALETTE.length],
  }));

  // Internet Activity series
  const activitySeries = [
    ...(activityFilter !== 'upload'
      ? [{ label: 'Download', color: '#38BDF8', values: telemetry.map((t) => t.rx_mbps) }]
      : []),
    ...(activityFilter !== 'download'
      ? [{ label: 'Upload', color: '#A78BFA', values: telemetry.map((t) => t.tx_mbps) }]
      : []),
  ];

  // Internet Health blocks (last 36 points)
  const healthPoints = telemetry.slice(-36);

  return (
    <div className="space-y-5">
      {/* Top Gateway + Multi-Ping + Internet Health + Speed Test */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card className="p-5 xl:col-span-7">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
                <Globe className="h-6 w-6" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-white">{system.model} Gateway</h2>
                  <Badge tone={wan.connected ? 'emerald' : 'rose'}>
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        wan.connected ? 'bg-emerald-400' : 'bg-rose-400'
                      }`}
                    />
                    {wan.connected ? 'Online' : 'Offline'}
                  </Badge>
                  <Badge tone="sky">Merlin {system.firmware}</Badge>
                  {firmware?.update_available && (
                    <button
                      type="button"
                      onClick={() => onNavigate('system')}
                      className="cursor-pointer rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300"
                    >
                      Update: {firmware.latest_version}
                    </button>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                  <span>
                    WAN IP: <strong className="tabular-nums text-slate-200">{wan.ip}</strong>
                  </span>
                  <span>
                    Gateway: <strong className="tabular-nums text-slate-200">{wan.gateway}</strong>
                  </span>
                  <span>
                    Uptime:{' '}
                    <strong className="tabular-nums text-slate-200">
                      {formatUptime(system.uptime_seconds)}
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex gap-2">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-right">
                <div className="text-[10px] text-slate-400">Download</div>
                <div className="tabular-nums text-sm font-bold text-sky-300">
                  {formatMbps(wan.rx_mbps)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-right">
                <div className="text-[10px] text-slate-400">Upload</div>
                <div className="tabular-nums text-sm font-bold text-emerald-300">
                  {formatMbps(wan.tx_mbps)}
                </div>
              </div>
            </div>
          </div>

          {/* Multi-Provider Ping + Internet Health Bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-3.5">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-slate-300">
                <span className="h-2 w-2 rounded-xs bg-sky-400" />
                Microsoft:{' '}
                <strong className="tabular-nums text-white">
                  {wan.microsoft_ms !== null && wan.microsoft_ms !== undefined ? `${wan.microsoft_ms} ms` : '—'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-slate-300">
                <span className="h-2 w-2 rounded-xs bg-emerald-400" />
                Google:{' '}
                <strong className="tabular-nums text-white">
                  {wan.google_ms !== null && wan.google_ms !== undefined ? `${wan.google_ms} ms` : '—'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-slate-300">
                <span className="h-2 w-2 rounded-xs bg-amber-400" />
                Cloudflare:{' '}
                <strong className="tabular-nums text-white">
                  {wan.latency_ms !== null && wan.latency_ms !== undefined ? `${wan.latency_ms} ms` : '—'}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400">Internet Health</span>
              <div className="flex items-center gap-0.5">
                {(healthPoints.length ? healthPoints : [{ healthy: true, latency_ms: 0 }]).map((pt, i) => (
                  <span
                    key={i}
                    className={`h-3 w-1.5 rounded-xs ${
                      pt.healthy === false
                        ? 'bg-rose-500'
                        : (pt.latency_ms ?? 0) > 45
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                    }`}
                  />
                ))}
              </div>
              <span className="tabular-nums text-[11px] text-emerald-400">
                {(100 - (wan.packet_loss_pct ?? 0)).toFixed(0)}%
              </span>
            </div>
          </div>
        </Card>

        {/* Speed Test + KPI Summary Card */}
        <Card className="flex flex-col justify-between p-5 xl:col-span-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">Speed Test (WAN)</h3>
            </div>
            <button
              type="button"
              disabled={busyKey === 'speedtest'}
              onClick={onRunSpeedtest}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
            >
              <Play className={`h-3 w-3 ${busyKey === 'speedtest' ? 'animate-pulse' : ''}`} />
              {busyKey === 'speedtest' ? 'Testen...' : 'Run Now'}
            </button>
          </div>

          <div className="my-3 grid grid-cols-3 gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
            <div>
              <div className="text-[11px] text-slate-400">Download</div>
              <div className="tabular-nums text-lg font-bold text-sky-300">
                {last_speedtest ? `${last_speedtest.download_mbps} Mbps` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Upload</div>
              <div className="tabular-nums text-lg font-bold text-emerald-300">
                {last_speedtest ? `${last_speedtest.upload_mbps} Mbps` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Ping</div>
              <div className="tabular-nums text-lg font-bold text-white">
                {last_speedtest?.latency_ms ? `${last_speedtest.latency_ms} ms` : '—'}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>
              {last_speedtest
                ? `Laatste test: ${new Date(last_speedtest.timestamp).toLocaleString('nl-NL')} (${last_speedtest.server})`
                : 'Nog geen speedtest uitgevoerd'}
            </span>
            <span className="tabular-nums text-slate-300">
              {onlineClients.length} clients ({wifiCount} Wi-Fi · {wiredCount} LAN)
            </span>
          </div>
        </Card>
      </div>

      {/* UniFi Core Row: Traffic Identification + WiFi Technology */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Traffic Identification */}
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">Traffic Identification</h3>
              <Badge tone={traffic.source === 'bwdpi' ? 'emerald' : 'sky'}>
                {traffic.source === 'bwdpi' ? 'ASUS DPI' : traffic.source === 'demo' ? 'Demo' : 'Live Conntrack'}
              </Badge>
            </div>
            <div className="flex items-center gap-3 tabular-nums text-xs">
              <span className="text-sky-300">↓ {formatTrafficBytes(traffic.total_down_bytes)}</span>
              <span className="text-purple-300">↑ {formatTrafficBytes(traffic.total_up_bytes)}</span>
            </div>
          </div>

          {traffic.apps.length > 0 ? (
            <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
              <DonutChart
                segments={trafficSegments}
                centerValue={
                  totalIdentifiedBytes > 0
                    ? formatTrafficBytes(totalIdentifiedBytes)
                    : `${traffic.apps.reduce((a, b) => a + b.sessions, 0)}`
                }
                centerLabel={totalIdentifiedBytes > 0 ? 'Gemeten Verkeer' : 'Sessies'}
              />

              <div className="w-full min-w-0 flex-1 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-[11px] text-slate-500">
                    <tr>
                      <th className="pb-2">Dienst / App</th>
                      <th className="pb-2 text-right">Down</th>
                      <th className="pb-2 text-right">Up</th>
                      <th className="pb-2 text-right">Totaal / Hits</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {traffic.apps.slice(0, 6).map((app, i) => (
                      <tr key={app.name}>
                        <td className="py-2 pr-2">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
                            />
                            <span className="truncate font-medium text-slate-200">{app.name}</span>
                          </div>
                        </td>
                        <td className="py-2 text-right tabular-nums text-sky-300">
                          {app.bytes_down > 0 ? formatTrafficBytes(app.bytes_down) : '—'}
                        </td>
                        <td className="py-2 text-right tabular-nums text-purple-300">
                          {app.bytes_up > 0 ? formatTrafficBytes(app.bytes_up) : '—'}
                        </td>
                        <td className="py-2 text-right tabular-nums font-medium text-slate-200">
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
            <div className="py-8 text-center text-xs text-slate-500">
              Verkeer per dienst wordt verzameld... (vereist SSH of ASUS Traffic Analyzer)
            </div>
          )}
        </Card>

        {/* WiFi Technology Breakdown */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wifi className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">WiFi Technology</h3>
            </div>
            <span className="tabular-nums text-xs text-slate-400">
              {totalWifiClients} draadloze clients
            </span>
          </div>

          {wifi_tech.length > 0 ? (
            <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
              <DonutChart
                segments={wifiSegments}
                centerValue={String(totalWifiClients)}
                centerLabel="WiFi Clients"
              />

              <div className="w-full min-w-0 flex-1 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-[11px] text-slate-500">
                    <tr>
                      <th className="pb-2">Type</th>
                      <th className="pb-2">Aandeel</th>
                      <th className="pb-2">Experience</th>
                      <th className="pb-2 text-right">Clients</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {wifi_tech.map((w, i) => (
                      <tr key={`${w.standard}-${w.band}`}>
                        <td className="py-2 pr-2">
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
                        <td className="py-2 pr-3">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.max(8, w.activity_pct)}%`,
                                backgroundColor: PALETTE[i % PALETTE.length],
                              }}
                            />
                          </div>
                        </td>
                        <td className="py-2">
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
                        <td className="py-2 text-right tabular-nums font-semibold text-white">
                          {w.clients_count}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500">
              Geen draadloze clients gedetecteerd.
            </div>
          )}
        </Card>
      </div>

      {/* Most Active Clients Strip (clickable tiles like UniFi) */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Laptop className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">Meest Actieve Apparaten</h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('clients')}
            className="cursor-pointer text-xs font-medium text-sky-400 hover:text-sky-300"
          >
            Alle {clients.length} apparaten →
          </button>
        </div>
        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {onlineClients.slice(0, 10).map((c) => {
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
                className="flex min-w-[125px] shrink-0 cursor-pointer flex-col items-center rounded-xl border border-slate-800/80 bg-slate-900/60 p-3 text-center transition hover:border-sky-500/50 hover:bg-slate-900"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-sky-400">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="mt-2 w-full truncate text-xs font-medium text-slate-200">
                  {c.name}
                </div>
                <div className="mt-0.5 tabular-nums text-[10px] text-slate-400">
                  {c.connection_type === 'wired'
                    ? 'Bekabeld'
                    : `${c.connection_type}${c.rssi ? ` · ${c.rssi}dBm` : ''}`}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Switch Ports Visual Faceplate */}
      {ports.length > 0 && (
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <EthernetPort className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">
                Fysieke Switch-poorten ({ports.filter((p) => p.up).length}/{ports.length} actief)
              </h3>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> 1 Gbps+
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-400" /> 100 Mbps
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-slate-700" /> Leeg
              </span>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
            {ports.map((p) => {
              const colorCls = !p.up
                ? 'border-slate-800 bg-slate-900/50 text-slate-500'
                : p.speed_mbps >= 1000
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300';
              return (
                <div
                  key={p.id}
                  className={`flex flex-col items-center rounded-xl border px-2 py-2.5 text-center ${colorCls}`}
                >
                  <div className="text-[11px] font-semibold">{p.label}</div>
                  <div className="mt-1 tabular-nums text-[10px] opacity-85">
                    {p.up ? (p.speed_mbps >= 1000 ? `${p.speed_mbps / 1000} Gbps` : `${p.speed_mbps} Mbps`) : 'Leeg'}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Full-Width Internet Activity (UniFi style) */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ArrowDownLeft className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">Internet Activity</h3>
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              Live
            </span>
          </div>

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
                  {mode === 'all' ? 'Alles' : mode}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3 tabular-nums text-xs">
              <span className="text-sky-300">
                <ArrowDownLeft className="mr-0.5 inline h-3.5 w-3.5" />
                {wan.total_rx_gb.toFixed(1)} GB
              </span>
              <span className="text-purple-300">
                <ArrowUpRight className="mr-0.5 inline h-3.5 w-3.5" />
                {wan.total_tx_gb.toFixed(1)} GB
              </span>
            </div>
          </div>
        </div>
        <AreaChart height={220} labels={labels} unit=" Mbps" series={activitySeries} />
      </Card>

      {/* Bottom Telemetry Grid: CPU/RAM + Radio Status + Kernel/Offload + Quick Controls */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-white">Router Belasting & Temp</h3>
            </div>
            <span className="tabular-nums text-xs text-amber-300">
              {system.temp_cpu !== null ? `${system.temp_cpu.toFixed(1)}°C` : '—'}
            </span>
          </div>
          <AreaChart
            height={145}
            labels={labels}
            unit="%"
            maxOverride={100}
            series={[
              { label: 'CPU', color: '#F59E0B', values: telemetry.map((t) => t.cpu_percent) },
              { label: 'RAM', color: '#818CF8', values: telemetry.map((t) => t.ram_percent) },
            ]}
          />
          <div className="mt-2 flex justify-between text-[11px] text-slate-400">
            <span>
              RAM: {system.ram_used_mb.toFixed(0)}/{system.ram_total_mb.toFixed(0)} MB
            </span>
            <span>AiMesh: {mesh_nodes.filter((n) => n.online).length}/{mesh_nodes.length}</span>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Radio className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">Wi-Fi Radio's & Kernel</h3>
          </div>
          <div className="space-y-2">
            {radios.map((r) => (
              <div
                key={r.interface}
                className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-white">{r.band}</span>{' '}
                  <span className="text-slate-400">
                    · Ch {r.channel ?? 'Auto'}
                    {r.bandwidth_mhz ? ` (${r.bandwidth_mhz}MHz)` : ''}
                  </span>
                </div>
                <div className="tabular-nums text-slate-300">
                  {r.clients_count} clients {r.temp_c !== null ? `· ${r.temp_c}°C` : ''}
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2 text-xs">
              <span className="text-slate-400">NAT Conntrack</span>
              <span className="tabular-nums font-medium text-white">
                {kernel.conntrack_count !== null
                  ? `${kernel.conntrack_count} / ${kernel.conntrack_max ?? '—'}`
                  : 'SSH vereist'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2 text-xs">
              <span className="text-slate-400">Flow Cache / Runner</span>
              <Badge tone={kernel.flow_cache_enabled ? 'emerald' : 'neutral'}>
                {kernel.flow_cache_enabled === null
                  ? '—'
                  : kernel.flow_cache_enabled
                    ? 'HW Offload Actief'
                    : 'Uit'}
              </Badge>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Thermometer className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">Snelle Bediening</h3>
          </div>
          <div className="space-y-2.5">
            <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2">
              <div className="flex items-center gap-2.5">
                <Lightbulb className="h-4 w-4 text-amber-400" />
                <span className="text-xs font-medium text-slate-200">Router LEDs</span>
              </div>
              <ToggleSwitch
                checked={system.led_enabled}
                disabled={busyKey === 'led'}
                onChange={onToggleLed}
                label="Router LEDs"
              />
            </div>

            {guestWlan && (
              <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <Wifi className="h-4 w-4 text-sky-400" />
                  <span className="truncate text-xs font-medium text-slate-200">
                    {guestWlan.ssid}
                  </span>
                </div>
                <ToggleSwitch
                  checked={guestWlan.enabled}
                  disabled={busyKey === `wlan-${guestWlan.id}`}
                  onChange={(next) => onToggleWlan(guestWlan.id, next)}
                  label="Gastnetwerk"
                />
              </div>
            )}

            {primaryVpn && (
              <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <Shield className="h-4 w-4 text-emerald-400" />
                  <span className="truncate text-xs font-medium text-slate-200">
                    {primaryVpn.name}
                  </span>
                </div>
                <ToggleSwitch
                  checked={primaryVpn.enabled}
                  disabled={busyKey === `vpn-${primaryVpn.id}`}
                  onChange={(next) => onToggleVpn(primaryVpn.id, next)}
                  label="Primary VPN"
                />
              </div>
            )}
          </div>
        </Card>
      </div>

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
  );
}
