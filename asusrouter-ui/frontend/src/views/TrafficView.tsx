import { useMemo, useState } from 'react';
import { Activity, ArrowDownLeft, ArrowUpRight, Gauge, Play, Search } from 'lucide-react';
import { DonutChart } from '../components/DonutChart';
import { UniFiChart } from '../components/UniFiChart';
import { Badge, Card } from '../components/UiPrimitives';
import type { RouterSnapshot } from '../types';

const PALETTE = ['#38BDF8', '#10B981', '#F59E0B', '#A78BFA', '#FB7185', '#60A5FA'];

function formatTrafficBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export function TrafficView({
  snapshot,
  busyKey,
  onRunSpeedtest,
  onSelectClient,
}: {
  snapshot: RouterSnapshot;
  busyKey: string | null;
  onRunSpeedtest: () => void;
  onSelectClient: (mac: string) => void;
}) {
  const [query, setQuery] = useState('');
  const { traffic, telemetry, wan, clients, last_speedtest } = snapshot;

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return traffic.apps;
    return traffic.apps.filter(
      (a) => a.name.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)
    );
  }, [traffic.apps, query]);

  const segments = traffic.apps.slice(0, 6).map((app, i) => ({
    label: app.name,
    value: app.total_bytes > 0 ? app.total_bytes : Math.max(1, app.sessions),
    color: PALETTE[i % PALETTE.length],
  }));

  const labels = telemetry.map((t) => t.timestamp);

  return (
    <div className="space-y-5">
      {/* Top Row: Multi-provider Latency Graph + Speed Test */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-semibold text-white">
                Internet Health & Multi-Provider Latency
              </h2>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge tone="sky">Microsoft: {wan.microsoft_ms ?? '—'} ms</Badge>
              <Badge tone="emerald">Google: {wan.google_ms ?? '—'} ms</Badge>
              <Badge tone="amber">Cloudflare: {wan.latency_ms ?? '—'} ms</Badge>
            </div>
          </div>
          <UniFiChart
            height={210}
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
        </Card>

        <Card className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">WAN Speed Test</h3>
              <button
                type="button"
                disabled={busyKey === 'speedtest'}
                onClick={onRunSpeedtest}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                {busyKey === 'speedtest' ? 'Testen...' : 'Run Now'}
              </button>
            </div>
            <div className="mt-4 space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Download</span>
                <span className="tabular-nums text-lg font-bold text-sky-300">
                  {last_speedtest ? `${last_speedtest.download_mbps} Mbps` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Upload</span>
                <span className="tabular-nums text-lg font-bold text-emerald-300">
                  {last_speedtest ? `${last_speedtest.upload_mbps} Mbps` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Packet Loss</span>
                <span className="tabular-nums font-semibold text-emerald-400">
                  {(wan.packet_loss_pct ?? 0).toFixed(1)}%
                </span>
              </div>
            </div>
          </div>
          <div className="mt-3 text-[11px] text-slate-500">
            {last_speedtest
              ? `Gemeten op ${new Date(last_speedtest.timestamp).toLocaleString('nl-NL')} (${last_speedtest.server})`
              : 'Klik op Run Now om je echte WAN-snelheid te meten.'}
          </div>
        </Card>
      </div>

      {/* Full Traffic Identification Breakdown */}
      <Card className="p-5">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-400" />
            <h2 className="text-base font-semibold text-white">
              Traffic Identification — Alle Diensten & Apps
            </h2>
            <Badge tone={traffic.source === 'bwdpi' ? 'emerald' : 'sky'}>
              {traffic.source === 'bwdpi' ? 'ASUS DPI' : 'Live Conntrack'}
            </Badge>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter dienst of categorie..."
              className="w-full rounded-xl border border-slate-800 bg-slate-900 py-1.5 pr-3 pl-8 text-xs text-white placeholder:text-slate-500"
            />
          </div>
        </div>

        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <div className="flex shrink-0 flex-col items-center rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5">
            <DonutChart
              size={156}
              segments={segments}
              centerValue={
                traffic.total_down_bytes + traffic.total_up_bytes > 0
                  ? formatTrafficBytes(traffic.total_down_bytes + traffic.total_up_bytes)
                  : `${traffic.apps.reduce((a, b) => a + b.sessions, 0)}`
              }
              centerLabel="Totaal Verkeer"
            />
            <div className="mt-4 flex gap-4 tabular-nums text-xs">
              <span className="text-sky-300">
                <ArrowDownLeft className="inline h-3.5 w-3.5" />{' '}
                {formatTrafficBytes(traffic.total_down_bytes)}
              </span>
              <span className="text-purple-300">
                <ArrowUpRight className="inline h-3.5 w-3.5" />{' '}
                {formatTrafficBytes(traffic.total_up_bytes)}
              </span>
            </div>
          </div>

          <div className="min-w-0 flex-1 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="pb-2.5">Dienst / Aanbieder</th>
                  <th className="pb-2.5">Categorie</th>
                  <th className="pb-2.5 text-right">Download</th>
                  <th className="pb-2.5 text-right">Upload</th>
                  <th className="pb-2.5 text-right">Totaal</th>
                  <th className="pb-2.5 text-right">Sessies</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredApps.map((app, i) => (
                  <tr key={app.name} className="hover:bg-slate-900/40">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
                        />
                        <span className="font-medium text-slate-100">{app.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-400">{app.category}</td>
                    <td className="py-2.5 text-right tabular-nums text-sky-300">
                      {app.bytes_down > 0 ? formatTrafficBytes(app.bytes_down) : '—'}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-purple-300">
                      {app.bytes_up > 0 ? formatTrafficBytes(app.bytes_up) : '—'}
                    </td>
                    <td className="py-2.5 text-right tabular-nums font-semibold text-white">
                      {app.total_bytes > 0 ? formatTrafficBytes(app.total_bytes) : '—'}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-slate-300">
                      {app.sessions}×
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      {/* Active Clients Quick Jump */}
      <Card className="p-5">
        <h3 className="mb-3 text-sm font-semibold text-white">
          Apparaten inspecteren (klik voor individueel verkeer & geschiedenis)
        </h3>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {clients
            .filter((c) => c.online)
            .slice(0, 12)
            .map((c) => (
              <button
                key={c.mac}
                type="button"
                onClick={() => onSelectClient(c.mac)}
                className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-left transition hover:border-sky-500/50"
              >
                <div className="truncate text-xs font-semibold text-white">{c.name}</div>
                <div className="mt-0.5 tabular-nums text-[10px] text-slate-400">{c.ip}</div>
                <div className="mt-1 text-[10px] text-sky-300">
                  {c.connection_type} {c.wifi_standard ? `· ${c.wifi_standard}` : ''}
                </div>
              </button>
            ))}
        </div>
      </Card>
    </div>
  );
}
