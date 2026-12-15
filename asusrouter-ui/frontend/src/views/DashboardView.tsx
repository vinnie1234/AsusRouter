import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Cpu,
  EthernetPort,
  Gauge,
  Globe,
  HardDrive,
  Laptop,
  Lightbulb,
  Radio,
  Shield,
  ShieldCheck,
  Thermometer,
  Wifi,
} from 'lucide-react';
import { AreaChart } from '../components/AreaChart';
import {
  Badge,
  Card,
  SignalBars,
  ToggleSwitch,
  formatMbps,
  formatUptime,
} from '../components/UiPrimitives';
import type { FirmwareStatus, RouterSnapshot } from '../types';

export function DashboardView({
  snapshot,
  firmware,
  busyKey,
  onToggleLed,
  onToggleWlan,
  onToggleVpn,
  onNavigate,
  onSelectClient,
}: {
  snapshot: RouterSnapshot;
  firmware: FirmwareStatus | null;
  busyKey: string | null;
  onToggleLed: (enabled: boolean) => void;
  onToggleWlan: (id: string, enabled: boolean) => void;
  onToggleVpn: (id: string, enabled: boolean) => void;
  onNavigate: (tab: string) => void;
  onSelectClient: (mac: string) => void;
}) {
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
  } = snapshot;

  const onlineClients = clients.filter((c) => c.online && !c.blocked);
  const wiredCount = onlineClients.filter((c) => c.connection_type === 'wired').length;
  const wifiCount = onlineClients.length - wiredCount;

  const labels = telemetry.map((t) => t.timestamp);
  const guestWlan = wlans.find((w) => w.is_guest);
  const primaryVpn = vpns.find(
    (v) => v.kind === 'wireguard_client' || v.kind === 'openvpn_client'
  );

  const hasLatencyData = telemetry.some((t) => t.latency_ms !== null && t.latency_ms !== undefined);

  return (
    <div className="space-y-5">
      {/* Hero Gateway Status Strip */}
      <Card className="p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
              <Globe className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-white">
                  {system.model} Gateway
                </h2>
                <Badge tone={wan.connected ? 'emerald' : 'rose'}>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      wan.connected ? 'bg-emerald-400' : 'bg-rose-400'
                    }`}
                  />
                  {wan.connected ? 'Internet Online' : 'WAN Offline'}
                </Badge>
                <Badge tone="sky">Merlin {system.firmware}</Badge>
                {wan.latency_ms !== null && wan.latency_ms !== undefined && (
                  <Badge tone="emerald">Ping {wan.latency_ms} ms</Badge>
                )}
                {firmware?.update_available && (
                  <button
                    type="button"
                    onClick={() => onNavigate('system')}
                    className="cursor-pointer rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300 hover:bg-amber-500/25"
                  >
                    Update beschikbaar: {firmware.latest_version}
                  </button>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-400">
                <span>
                  Publiek IP:{' '}
                  <strong className="tabular-nums font-medium text-slate-200">{wan.ip}</strong>
                </span>
                <span>
                  Gateway:{' '}
                  <strong className="tabular-nums font-medium text-slate-200">{wan.gateway}</strong>
                </span>
                <span>
                  DNS:{' '}
                  <strong className="tabular-nums font-medium text-slate-200">
                    {wan.dns.length ? wan.dns.join(', ') : 'Auto'}
                  </strong>
                </span>
                <span>
                  Uptime:{' '}
                  <strong className="tabular-nums font-medium text-slate-200">
                    {formatUptime(system.uptime_seconds)}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-right">
              <div className="text-[11px] text-slate-400">AiMesh Nodes</div>
              <div className="tabular-nums text-sm font-semibold text-white">
                {mesh_nodes.filter((n) => n.online).length} / {mesh_nodes.length} online
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-right">
              <div className="text-[11px] text-slate-400">Packet Loss</div>
              <div
                className={`tabular-nums text-sm font-semibold ${
                  (wan.packet_loss_pct ?? 0) > 0 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {(wan.packet_loss_pct ?? 0).toFixed(1)}%
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Switch Ports Visual Faceplate (UniFi-style) */}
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

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Download (WAN)</span>
            <ArrowDownLeft className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 tabular-nums text-2xl font-bold text-white">
            {formatMbps(wan.rx_mbps)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Totaal: <span className="tabular-nums text-slate-300">{wan.total_rx_gb.toFixed(1)} GB</span>
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Upload (WAN)</span>
            <ArrowUpRight className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 tabular-nums text-2xl font-bold text-white">
            {formatMbps(wan.tx_mbps)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Totaal: <span className="tabular-nums text-slate-300">{wan.total_tx_gb.toFixed(1)} GB</span>
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Verbonden Apparaten</span>
            <Laptop className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-2 tabular-nums text-2xl font-bold text-white">
            {onlineClients.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {wifiCount} Wi-Fi · {wiredCount} Bekabeld
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>CPU & Temperatuur</span>
            <Thermometer className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="tabular-nums text-2xl font-bold text-white">
              {system.cpu_percent.toFixed(0)}%
            </span>
            <span className="tabular-nums text-sm font-medium text-amber-300">
              {system.temp_cpu !== null ? `${system.temp_cpu.toFixed(1)}°C` : '—'}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            RAM: <span className="tabular-nums text-slate-300">{system.ram_percent.toFixed(0)}%</span>{' '}
            ({system.ram_used_mb.toFixed(0)}/{system.ram_total_mb.toFixed(0)} MB)
          </div>
        </Card>
      </div>

      {/* Telemetry Charts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">WAN Bandbreedte (Live)</h3>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              Live stream
            </span>
          </div>
          <AreaChart
            labels={labels}
            unit=" Mbps"
            series={[
              { label: 'Download', color: '#38BDF8', values: telemetry.map((t) => t.rx_mbps) },
              { label: 'Upload', color: '#10B981', values: telemetry.map((t) => t.tx_mbps) },
            ]}
          />
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-white">Router Belasting (CPU & RAM)</h3>
            </div>
            <span className="tabular-nums text-xs text-slate-500">
              {system.load_avg.length
                ? `Load: ${system.load_avg.join(' / ')}`
                : system.cpu_cores.length
                  ? `${system.cpu_cores.length} cores`
                  : 'Quad-Core HND'}
            </span>
          </div>
          <AreaChart
            labels={labels}
            unit="%"
            maxOverride={100}
            series={[
              { label: 'CPU', color: '#F59E0B', values: telemetry.map((t) => t.cpu_percent) },
              { label: 'RAM', color: '#818CF8', values: telemetry.map((t) => t.ram_percent) },
            ]}
          />
        </Card>
      </div>

      {/* Latency + Radio Status Cards + Kernel Telemetry */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {hasLatencyData && (
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">Internet Latency (ms)</h3>
              </div>
              <span className="tabular-nums text-xs text-slate-400">
                1.1.1.1: {wan.latency_ms ?? '—'} ms
              </span>
            </div>
            <AreaChart
              height={150}
              labels={labels}
              unit=" ms"
              series={[
                {
                  label: 'Internet',
                  color: '#10B981',
                  values: telemetry.map((t) => t.latency_ms ?? 0),
                },
                {
                  label: 'Router LAN',
                  color: '#38BDF8',
                  values: telemetry.map((t) => t.gateway_ms ?? 0),
                },
              ]}
            />
          </Card>
        )}

        {/* Wi-Fi Radio Cards */}
        <Card className={`p-5 ${hasLatencyData ? '' : 'xl:col-span-2'}`}>
          <div className="mb-3 flex items-center gap-2">
            <Radio className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">Wi-Fi Radio Status</h3>
          </div>
          <div className="space-y-2.5">
            {radios.map((r) => (
              <div
                key={r.interface}
                className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">{r.band}</span>
                    <Badge tone={r.enabled ? 'emerald' : 'neutral'}>
                      {r.enabled ? 'Actief' : 'Uit'}
                    </Badge>
                    {r.ssid && <span className="text-slate-400">{r.ssid}</span>}
                  </div>
                  <div className="mt-1 tabular-nums text-[11px] text-slate-400">
                    {r.channel ? `Kanaal ${r.channel}` : 'Auto'}
                    {r.bandwidth_mhz ? ` (${r.bandwidth_mhz} MHz)` : ''}
                    {r.noise_dbm !== null ? ` · Noise ${r.noise_dbm} dBm` : ''}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="font-semibold text-slate-200">{r.clients_count} clients</div>
                  <div className="text-[11px] text-amber-300">
                    {r.temp_c !== null ? `${r.temp_c}°C` : r.interface}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Kernel / NAT / Hardware Acceleration */}
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Cpu className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-white">Kernel & Offload</h3>
          </div>
          <dl className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2">
              <dt className="text-slate-400">NAT Conntrack Sessies</dt>
              <dd className="tabular-nums font-semibold text-white">
                {kernel.conntrack_count !== null
                  ? `${kernel.conntrack_count} / ${kernel.conntrack_max ?? '—'}`
                  : 'SSH vereist'}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2">
              <dt className="text-slate-400">Load Average (1/5/15m)</dt>
              <dd className="tabular-nums font-semibold text-white">
                {system.load_avg.length ? system.load_avg.join(' · ') : '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2">
              <dt className="text-slate-400">Broadcom Flow Cache</dt>
              <dd>
                {kernel.flow_cache_enabled === null ? (
                  <span className="text-slate-500">—</span>
                ) : (
                  <Badge tone={kernel.flow_cache_enabled ? 'emerald' : 'amber'}>
                    {kernel.flow_cache_enabled ? 'Actief' : 'Uit'}
                  </Badge>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2">
              <dt className="text-slate-400">Runner HW Offload</dt>
              <dd>
                {kernel.runner_enabled === null ? (
                  <span className="text-slate-500">—</span>
                ) : (
                  <Badge tone={kernel.runner_enabled ? 'emerald' : 'amber'}>
                    {kernel.runner_enabled ? 'Actief' : 'Uit'}
                  </Badge>
                )}
              </dd>
            </div>
          </dl>
        </Card>
      </div>

      {/* Conditional Trend Micro AiProtection & Traffic Analyzer (ONLY shown when enabled!) */}
      {aiprotection.enabled && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">
                AiProtection & Traffic Analyzer (Trend Micro)
              </h3>
            </div>
            <Badge tone="emerald">Ingeschakeld op router</Badge>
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

      {/* Quick Controls + Top Clients */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold text-white">Snelle Bediening</h3>
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2.5">
              <div className="flex items-center gap-3">
                <Lightbulb className="h-4 w-4 text-amber-400" />
                <div>
                  <div className="text-sm font-medium text-slate-200">Router LEDs</div>
                  <div className="text-xs text-slate-500">Statuslampjes voorzijde</div>
                </div>
              </div>
              <ToggleSwitch
                checked={system.led_enabled}
                disabled={busyKey === 'led'}
                onChange={onToggleLed}
                label="Router LEDs"
              />
            </div>

            {guestWlan && (
              <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2.5">
                <div className="flex items-center gap-3">
                  <Wifi className="h-4 w-4 text-sky-400" />
                  <div>
                    <div className="text-sm font-medium text-slate-200">{guestWlan.ssid}</div>
                    <div className="text-xs text-slate-500">
                      Gastnetwerk · {guestWlan.band}
                    </div>
                  </div>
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
              <div className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-2.5">
                <div className="flex items-center gap-3">
                  <Shield className="h-4 w-4 text-emerald-400" />
                  <div>
                    <div className="text-sm font-medium text-slate-200">{primaryVpn.name}</div>
                    <div className="text-xs text-slate-500">{primaryVpn.state}</div>
                  </div>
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

        <Card className="p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">Actieve Top Apparaten</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('clients')}
              className="cursor-pointer text-xs font-medium text-sky-400 hover:text-sky-300"
            >
              Alle {clients.length} apparaten →
            </button>
          </div>
          <div className="divide-y divide-slate-800/70">
            {[...onlineClients]
              .sort((a, b) => b.rx_mbps + b.tx_mbps - (a.rx_mbps + a.tx_mbps))
              .slice(0, 5)
              .map((client) => (
                <div
                  key={client.mac}
                  onClick={() => onSelectClient(client.mac)}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-sm transition hover:bg-slate-900/60"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-200">{client.name}</div>
                    <div className="tabular-nums text-xs text-slate-500">
                      {client.ip} · {client.connection_type}
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="hidden sm:block">
                      {client.connection_type === 'wired' ? (
                        <Badge tone="neutral">Bekabeld</Badge>
                      ) : (
                        <SignalBars rssi={client.rssi} />
                      )}
                    </div>
                    <div className="tabular-nums text-right text-xs">
                      {client.rx_mbps > 0 || client.tx_mbps > 0 ? (
                        <>
                          <div className="font-medium text-sky-300">
                            ↓ {client.rx_mbps.toFixed(1)} Mbps
                          </div>
                          <div className="text-slate-500">
                            ↑ {client.tx_mbps.toFixed(1)} Mbps
                          </div>
                        </>
                      ) : client.tx_rate_mbps ? (
                        <div className="font-medium text-slate-300">
                          {client.tx_rate_mbps} Mbps link
                        </div>
                      ) : (
                        <div className="text-slate-500">Online</div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
