import { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  Cable,
  Clock,
  History,
  Network,
  Pencil,
  Pin,
  Power,
  Radio,
  Wifi,
  X,
} from 'lucide-react';
import {
  fetchClientAdGuardViaIngress,
  getDemoClientAdGuardReport,
  type ClientAdGuardReport,
} from '../adguardClient';
import { classifyDomain, summarizeDeviceActivity } from '../domainIntel';
import { api } from '../api';
import { AreaChart } from './AreaChart';
import { TimeRangePicker } from './TimeRangePicker';
import { Badge, Card, SignalBars } from './UiPrimitives';
import type { ClientDevice, ClientLiveDetail, TimeRangeKey } from '../types';

function formatBytes(bytes: number | null | undefined): string | null {
  if (bytes === null || bytes === undefined || bytes <= 0) return null;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function ClientDetailDrawer({
  client,
  sshReady,
  busyKey,
  adguardIngressEntry,
  isDemoMode = false,
  onClose,
  onToggleBlock,
  onWakeOnLan,
  onRenameClient,
  onReserveIp,
}: {
  client: ClientDevice;
  sshReady: boolean;
  busyKey: string | null;
  adguardIngressEntry?: string | null;
  isDemoMode?: boolean;
  onClose: () => void;
  onToggleBlock: (mac: string, blocked: boolean) => void;
  onWakeOnLan: (mac: string) => void;
  onRenameClient: (mac: string, name: string) => void;
  onReserveIp: (mac: string, ip: string, name: string) => void;
}) {
  const [live, setLive] = useState<ClientLiveDetail | null>(null);
  const [subTab, setSubTab] = useState<'sessions' | 'destinations' | 'timeline' | 'adguard'>('sessions');
  const [range, setRange] = useState<TimeRangeKey>('24h');
  const [editName, setEditName] = useState(client.name);
  const [editIp, setEditIp] = useState(client.ip !== '—' ? client.ip : '');
  const [dnsReport, setDnsReport] = useState<ClientAdGuardReport | null>(null);
  const [dnsError, setDnsError] = useState<string | null>(null);
  const [dnsBlockedOnly, setDnsBlockedOnly] = useState(false);
  const [dnsServiceFilter, setDnsServiceFilter] = useState<string | null>(null);

  useEffect(() => {
    setEditName(client.name);
    setEditIp(client.ip !== '—' ? client.ip : '');
    setDnsReport(null);
    setDnsError(null);
    setDnsServiceFilter(null);
  }, [client.mac]);

  useEffect(() => {
    if (subTab !== 'adguard') return;
    if (!client.ip || client.ip === '—') {
      setDnsError('Geen IP-adres bekend voor dit apparaat.');
      return;
    }
    if (isDemoMode) {
      setDnsReport(getDemoClientAdGuardReport(client.ip));
      setDnsError(null);
      return;
    }
    if (!adguardIngressEntry || !window.location.pathname.includes('/api/hassio_ingress/')) {
      setDnsError('Open ASUS Router Studio via Home Assistant om per-apparaat AdGuard DNS-logs op te halen.');
      return;
    }

    let cancelled = false;
    const loadDns = async () => {
      try {
        const res = await fetchClientAdGuardViaIngress(adguardIngressEntry, client.ip);
        if (!cancelled) {
          setDnsReport(res);
          setDnsError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setDnsError(err instanceof Error ? err.message : 'Kon AdGuard gegevens niet laden.');
        }
      }
    };
    void loadDns();
    const timer = window.setInterval(() => void loadDns(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [subTab, client.ip, adguardIngressEntry, isDemoMode]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      api
        .getClientLive(client.mac, range)
        .then((res) => {
          if (!cancelled) setLive(res);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [client.mac, range]);

  const phyLabel =
    client.tx_rate_mbps || client.rx_rate_mbps
      ? `Tx ${client.tx_rate_mbps ?? '—'} / Rx ${client.rx_rate_mbps ?? '—'} Mbps`
      : client.rx_mbps > 0 || client.tx_mbps > 0
        ? `↓ ${client.rx_mbps.toFixed(1)} · ↑ ${client.tx_mbps.toFixed(1)} Mbps`
        : client.connection_type === 'wired'
          ? '1000 Mbps Full'
          : '—';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-slate-800 bg-[#0C1018] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
              {client.connection_type === 'wired' ? (
                <Cable className="h-5 w-5" />
              ) : (
                <Wifi className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-white">{client.name}</h2>
                <Badge tone={client.online ? 'emerald' : 'neutral'}>
                  {client.online ? 'Live Online' : 'Offline'}
                </Badge>
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {client.vendor || 'Onbekende fabrikant'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {/* Live Telemetry Grid */}
          <div className="grid grid-cols-2 gap-3">
            <Card className="p-3.5">
              <div className="text-[11px] text-slate-400">Verbinding & Band</div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                <span>
                  {client.connection_type === 'wired' ? 'Bekabeld LAN' : client.connection_type}
                </span>
                {live?.wifi_standard && <Badge tone="sky">{live.wifi_standard}</Badge>}
              </div>
              {live?.wifi_interface && (
                <div className="mt-1 text-[11px] text-slate-500">
                  Interface: {live.wifi_interface}
                </div>
              )}
            </Card>

            <Card className="p-3.5">
              <div className="text-[11px] text-slate-400">Signaalsterkte (Live)</div>
              <div className="mt-1.5">
                {client.connection_type === 'wired' ? (
                  <span className="text-sm font-semibold text-emerald-400">Ethernet Direct</span>
                ) : (
                  <SignalBars rssi={client.rssi} />
                )}
              </div>
              {live?.noise_dbm !== null && live?.noise_dbm !== undefined && (
                <div className="mt-1 tabular-nums text-[11px] text-slate-500">
                  Noise floor: {live.noise_dbm} dBm
                </div>
              )}
            </Card>

            <Card className="p-3.5">
              <div className="text-[11px] text-slate-400">Link / Snelheid</div>
              <div className="mt-1 tabular-nums text-sm font-semibold text-white">{phyLabel}</div>
            </Card>

            <Card className="p-3.5">
              <div className="text-[11px] text-slate-400">Totaal Radio Verkeer</div>
              <div className="mt-1 tabular-nums text-sm font-semibold text-white">
                {live?.rx_total_mb !== null && live?.rx_total_mb !== undefined
                  ? `↓ ${live.rx_total_mb} MB · ↑ ${live.tx_total_mb ?? 0} MB`
                  : '—'}
              </div>
              {live?.idle_seconds !== null && live?.idle_seconds !== undefined && (
                <div className="mt-1 tabular-nums text-[11px] text-slate-500">
                  Idle: {live.idle_seconds}s
                </div>
              )}
            </Card>
          </div>

          {/* Address & Metadata */}
          <Card className="p-4">
            <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Radio className="h-3.5 w-3.5 text-sky-400" /> Netwerkgegevens
            </h3>
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-slate-500">IP-adres</dt>
              <dd className="tabular-nums font-medium text-slate-200">
                {client.ip} ({client.ip_method})
              </dd>

              <dt className="text-slate-500">MAC-adres</dt>
              <dd className="tabular-nums font-mono text-slate-200">{client.mac}</dd>

              <dt className="text-slate-500">Internettoegang</dt>
              <dd>
                <Badge tone={client.blocked ? 'rose' : 'emerald'}>
                  {client.blocked ? 'Geblokkeerd' : client.internet_mode || 'Toegestaan'}
                </Badge>
              </dd>

              {client.online_since && (
                <>
                  <dt className="flex items-center gap-1 text-slate-500">
                    <Clock className="h-3 w-3" /> Online sinds
                  </dt>
                  <dd className="tabular-nums text-slate-300">
                    {new Date(client.online_since).toLocaleString('nl-NL')}
                  </dd>
                </>
              )}

              {live?.dhcp_expires && (
                <>
                  <dt className="text-slate-500">DHCP Lease verloopt</dt>
                  <dd className="tabular-nums text-slate-300">
                    {new Date(live.dhcp_expires).toLocaleString('nl-NL')}
                  </dd>
                </>
              )}
            </dl>
          </Card>

          {/* Activity & History Tabs */}
          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1 rounded-xl border border-slate-800 bg-slate-900/70 p-1">
                <button
                  type="button"
                  onClick={() => setSubTab('sessions')}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    subTab === 'sessions'
                      ? 'bg-sky-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" />
                  Live ({live?.active_connections.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('destinations')}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    subTab === 'destinations'
                      ? 'bg-sky-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  Diensten ({live?.destination_history.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('timeline')}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    subTab === 'timeline'
                      ? 'bg-sky-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  Tijdlijn ({live?.events.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('adguard')}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    subTab === 'adguard'
                      ? 'bg-rose-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Ban className="h-3.5 w-3.5" />
                  DNS &amp; Ads
                </button>
              </div>
              <div className="flex items-center gap-2">
                <TimeRangePicker value={range} onChange={setRange} includeLive={false} compact />
                <Badge tone={live?.ssh_used ? 'emerald' : 'neutral'}>
                  {live?.ssh_used ? 'Live Conntrack' : 'SSH vereist'}
                </Badge>
              </div>
            </div>

            {live?.note && <p className="mb-2 text-xs text-slate-400">{live.note}</p>}

            {/* Tab 1: Live Active Sessions */}
            {subTab === 'sessions' && (
              <>
                {live && live.active_connections.length > 0 ? (
                  <div className="space-y-2.5">
                    {(() => {
                      const counts = new Map<string, number>();
                      for (const c of live.active_connections) {
                        const key = c.org_hint || c.service_label;
                        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
                      }
                      const summary = Array.from(counts.entries()).slice(0, 6);
                      if (summary.length === 0) return null;
                      return (
                        <div className="flex flex-wrap gap-1.5">
                          {summary.map(([label, count]) => (
                            <Badge key={label} tone="sky">
                              {label} ({count})
                            </Badge>
                          ))}
                        </div>
                      );
                    })()}

                    <div className="max-h-60 space-y-1.5 overflow-auto text-[11px]">
                      {live.active_connections.map((conn, i) => {
                        const downStr = formatBytes(conn.bytes_down);
                        const upStr = formatBytes(conn.bytes_up);
                        return (
                          <div
                            key={i}
                            className="rounded-xl border border-slate-800/70 bg-slate-900/70 px-3 py-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {conn.org_hint && (
                                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                      {conn.org_hint}
                                    </span>
                                  )}
                                  {conn.service_label && (
                                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                      {conn.service_label}
                                    </span>
                                  )}
                                  <span className="truncate font-medium text-slate-100">
                                    {conn.hostname || conn.dst_ip}
                                  </span>
                                </div>
                                <div className="mt-0.5 tabular-nums font-mono text-[10px] text-slate-400">
                                  {conn.protocol} · {conn.dst_ip}:{conn.dst_port}
                                  {conn.src_port ? ` (van :${conn.src_port})` : ''}
                                </div>
                              </div>
                              <div className="shrink-0 text-right">
                                {conn.state && (
                                  <div className="text-[10px] font-medium text-slate-400">
                                    {conn.state}
                                  </div>
                                )}
                                {(downStr || upStr) && (
                                  <div className="tabular-nums text-[10px] text-sky-300">
                                    {downStr ? `↓ ${downStr}` : ''}
                                    {downStr && upStr ? ' · ' : ''}
                                    {upStr ? `↑ ${upStr}` : ''}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : live?.ssh_used ? (
                  <p className="text-xs text-slate-500">
                    Geen actieve CPU-tracked sessies (of verkeer loopt via HND Flow Cache).
                  </p>
                ) : null}
              </>
            )}

            {/* Tab 2: Historical Destinations & Services */}
            {subTab === 'destinations' && (
              <div className="max-h-64 space-y-1.5 overflow-auto text-[11px]">
                {live && live.destination_history.length > 0 ? (
                  live.destination_history.map((d, i) => {
                    const downStr = formatBytes(d.bytes_down);
                    return (
                      <div
                        key={`${d.dst_ip}-${d.dst_port}-${i}`}
                        className="flex items-start justify-between gap-2 rounded-xl border border-slate-800/70 bg-slate-900/70 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {d.org_hint && (
                              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                {d.org_hint}
                              </span>
                            )}
                            {d.service_label && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                {d.service_label}
                              </span>
                            )}
                            <span className="truncate font-medium text-slate-100">
                              {d.hostname || d.dst_ip}
                            </span>
                          </div>
                          <div className="mt-0.5 tabular-nums text-[10px] text-slate-400">
                            {d.protocol}:{d.dst_port} · {d.dst_ip} · {d.hit_count}× gezien
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums text-[10px] text-slate-400">
                          <div>{new Date(d.last_seen).toLocaleTimeString('nl-NL')}</div>
                          {downStr && <div className="text-sky-300">↓ {downStr}</div>}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-slate-500">
                    Nog geen bestemmingsgeschiedenis opgeslagen. Dit wordt automatisch elke 30 seconden opgebouwd.
                  </p>
                )}
              </div>
            )}

            {/* Tab 3: Status Timeline & Signal Graph */}
            {subTab === 'timeline' && (
              <div className="space-y-4">
                {live && live.samples.length >= 2 && (
                  <AreaChart
                    height={130}
                    labels={live.samples.map((s) => s.timestamp)}
                    unit=" Mbps"
                    series={[
                      {
                        label: 'Link',
                        color: '#38BDF8',
                        values: live.samples.map((s) => s.link_mbps ?? s.rx_mbps ?? 0),
                      },
                    ]}
                  />
                )}
                <div className="max-h-52 space-y-1.5 overflow-auto text-xs">
                  {live && live.events.length > 0 ? (
                    live.events.map((ev, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-800/70 bg-slate-900/70 px-3 py-2"
                      >
                        <span className="text-slate-200">{ev.summary}</span>
                        <span className="shrink-0 tabular-nums text-[11px] text-slate-500">
                          {new Date(ev.timestamp).toLocaleString('nl-NL', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-500">
                      Nog geen statuswijzigingen vastgelegd sinds het starten van de app.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Tab 4: Per-Device AdGuard DNS & Ads */}
            {subTab === 'adguard' && (
              <div className="space-y-3">
                {dnsError ? (
                  <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                    {dnsError}
                  </p>
                ) : !dnsReport ? (
                  <p className="py-4 text-center text-xs text-slate-400">
                    DNS-aanvragen en advertentieblokkades voor {client.ip} ophalen...
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-2.5">
                        <div className="text-[10px] text-slate-400">Opgehaalde queries</div>
                        <div className="mt-0.5 text-sm font-bold tabular-nums text-white">
                          {dnsReport.totalLoaded}
                        </div>
                      </div>
                      <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-2.5">
                        <div className="text-[10px] text-rose-300">Ads geblokkeerd</div>
                        <div className="mt-0.5 text-sm font-bold tabular-nums text-rose-300">
                          {dnsReport.blockedCount} (
                          {dnsReport.totalLoaded > 0
                            ? Math.round((dnsReport.blockedCount / dnsReport.totalLoaded) * 100)
                            : 0}
                          %)
                        </div>
                      </div>
                      <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-2.5">
                        <div className="text-[10px] text-emerald-300">Toegestaan</div>
                        <div className="mt-0.5 text-sm font-bold tabular-nums text-emerald-300">
                          {dnsReport.allowedCount}
                        </div>
                      </div>
                    </div>

                    {(() => {
                      const summary = summarizeDeviceActivity(dnsReport.logs);
                      if (summary.services.length === 0) return null;
                      return (
                        <div className="space-y-2 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-white">
                              Wat draait er op dit apparaat?
                            </span>
                            {dnsServiceFilter && (
                              <button
                                type="button"
                                onClick={() => setDnsServiceFilter(null)}
                                className="cursor-pointer text-[10px] text-sky-300 hover:underline"
                              >
                                Filter wissen
                              </button>
                            )}
                          </div>
                          {summary.insights.length > 0 && (
                            <ul className="space-y-1 text-[11px] text-slate-300">
                              {summary.insights.map((line, i) => (
                                <li key={i} className="flex items-start gap-1.5">
                                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-sky-400" />
                                  <span>{line}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="flex flex-wrap gap-1">
                            {summary.services.slice(0, 8).map((svc) => {
                              const active = dnsServiceFilter === svc.service;
                              return (
                                <button
                                  key={svc.service}
                                  type="button"
                                  title={svc.explanation}
                                  onClick={() =>
                                    setDnsServiceFilter(active ? null : svc.service)
                                  }
                                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition ${
                                    active
                                      ? 'border-sky-400 bg-sky-500/25 text-white'
                                      : svc.blocked > 0
                                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                                        : 'border-slate-700 bg-slate-900 text-slate-300'
                                  }`}
                                >
                                  <span>{svc.service}</span>
                                  <span className="opacity-75">
                                    {svc.blocked > 0 ? `${svc.blocked}×` : `${svc.total}×`}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-400">
                        DNS-aanvragen van {client.ip}
                      </span>
                      <div className="flex gap-1 rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setDnsBlockedOnly(false)}
                          className={`cursor-pointer rounded-md px-2 py-0.5 ${
                            !dnsBlockedOnly ? 'bg-sky-500 text-white' : 'text-slate-400'
                          }`}
                        >
                          Alles
                        </button>
                        <button
                          type="button"
                          onClick={() => setDnsBlockedOnly(true)}
                          className={`cursor-pointer rounded-md px-2 py-0.5 ${
                            dnsBlockedOnly ? 'bg-rose-500 text-white' : 'text-slate-400'
                          }`}
                        >
                          Geblokkeerd
                        </button>
                      </div>
                    </div>

                    <div className="max-h-64 space-y-1.5 overflow-auto text-[11px]">
                      {dnsReport.logs
                        .filter((l) => {
                          if (dnsBlockedOnly && !l.blocked) return false;
                          if (
                            dnsServiceFilter &&
                            classifyDomain(l.domain).service !== dnsServiceFilter
                          ) {
                            return false;
                          }
                          return true;
                        })
                        .slice(0, 80)
                        .map((log, idx) => {
                          const intel = classifyDomain(log.domain);
                          return (
                            <div
                              key={`${log.timestamp}-${log.domain}-${idx}`}
                              className="flex items-start justify-between gap-2 rounded-xl border border-slate-800/70 bg-slate-900/70 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                      log.blocked ? 'bg-rose-400' : 'bg-emerald-400'
                                    }`}
                                  />
                                  <span className="truncate font-mono text-slate-100">
                                    {log.domain}
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                                  <Badge tone={intel.tone}>{intel.service}</Badge>
                                  <span className="text-slate-400">{intel.explanation}</span>
                                </div>
                                <div className="mt-0.5 truncate text-[10px] text-slate-500">
                                  {log.queryType}
                                  {log.rule ? ` · Regel: ${log.rule}` : ''}
                                  {log.cached ? ' · Cache' : ''} · {log.elapsedMs}
                                </div>
                              </div>
                              <div className="shrink-0 text-right">
                                <Badge tone={log.blocked ? 'rose' : 'emerald'}>
                                  {log.blocked ? 'Geblokkeerd' : 'OK'}
                                </Badge>
                                <div className="mt-0.5 tabular-nums text-[10px] text-slate-500">
                                  {new Date(log.timestamp).toLocaleTimeString('nl-NL')}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      {dnsReport.logs.filter((l) => {
                        if (dnsBlockedOnly && !l.blocked) return false;
                        if (
                          dnsServiceFilter &&
                          classifyDomain(l.domain).service !== dnsServiceFilter
                        ) {
                          return false;
                        }
                        return true;
                      }).length === 0 && (
                        <p className="py-4 text-center text-xs text-slate-500">
                          Geen overeenkomende DNS-aanvragen voor dit apparaat gevonden.
                        </p>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </Card>

          {/* Actions & Quick Config */}
          <Card className="space-y-3 p-4">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Network className="h-3.5 w-3.5 text-amber-400" /> Snelle Acties & Instellingen
            </h3>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyKey === `wol-${client.mac}`}
                onClick={() => onWakeOnLan(client.mac)}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 hover:border-sky-500/40"
              >
                <Power className="h-3.5 w-3.5" /> Wake-on-LAN
              </button>
              <button
                type="button"
                disabled={busyKey === `block-${client.mac}`}
                onClick={() => onToggleBlock(client.mac, !client.blocked)}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                  client.blocked
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                }`}
              >
                <Ban className="h-3.5 w-3.5" />
                {client.blocked ? 'Internet Hervatten' : 'Internet Pauzeren'}
              </button>
            </div>

            <div className="space-y-2 border-t border-slate-800/80 pt-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  placeholder="Apparaatnaam"
                />
                <button
                  type="button"
                  disabled={!sshReady}
                  onClick={() => onRenameClient(client.mac, editName)}
                  className="cursor-pointer inline-flex items-center gap-1 rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                >
                  <Pencil className="h-3 w-3" /> Hernoem
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={editIp}
                  onChange={(e) => setEditIp(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 tabular-nums text-xs text-white"
                  placeholder="Vast IP (192.168.50.x)"
                />
                <button
                  type="button"
                  disabled={!sshReady || !editIp}
                  onClick={() => onReserveIp(client.mac, editIp, editName)}
                  className="cursor-pointer inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                >
                  <Pin className="h-3 w-3" /> Vast IP
                </button>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
