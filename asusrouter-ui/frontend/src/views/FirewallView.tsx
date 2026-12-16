import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  ExternalLink,
  Flame,
  Globe,
  Laptop,
  Lock,
  Pause,
  Play,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  fetchClientAdGuardViaIngress,
  getDemoClientAdGuardReport,
  type ClientAdGuardReport,
} from '../adguardClient';
import { classifyDomain, summarizeDeviceActivity } from '../domainIntel';
import type { RouterSnapshot } from '../types';
import { Badge, Card, ToggleSwitch } from '../components/UiPrimitives';

interface FirewallViewProps {
  snapshot: RouterSnapshot;
  busyKey: string | null;
  onSaveSecurity: (payload: {
    firewall_enabled: boolean;
    dos_protection: boolean;
    wan_ping_respond: boolean;
    upnp_enabled: boolean;
    wan_web_access: boolean;
    port_forwarding_enabled: boolean;
  }) => void;
  onToggleFirewallLogging: (enabled: boolean) => void;
  onToggleAdGuard: (enabled: boolean) => void;
  onSelectClient?: (mac: string) => void;
}

function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatNumber(val: number): string {
  return (val || 0).toLocaleString('nl-NL');
}

function formatShortTime(ts: string): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleTimeString('nl-NL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  return ts;
}

export function FirewallView({
  snapshot,
  busyKey,
  onSaveSecurity,
  onToggleFirewallLogging,
  onToggleAdGuard,
  onSelectClient,
}: FirewallViewProps) {
  const sec = snapshot.settings.security;
  const ov = snapshot.security_overview;
  const aip = snapshot.aiprotection;
  const adg = ov.adguard;

  const [fwEnabled, setFwEnabled] = useState(sec.firewall_enabled);
  const [dosEnabled, setDosEnabled] = useState(sec.dos_protection);
  const [wanPing, setWanPing] = useState(sec.wan_ping_respond);
  const [upnp, setUpnp] = useState(sec.upnp_enabled);
  const [wanWeb, setWanWeb] = useState(sec.wan_web_access);
  const [pfEnabled, setPfEnabled] = useState(sec.port_forwarding_enabled);

  const deviceOptions = useMemo(() => {
    const map = new Map<string, { ip: string; name: string; mac?: string; queries?: number }>();
    for (const c of adg.top_clients) {
      if (c.ip) {
        map.set(c.ip, { ip: c.ip, name: c.name || c.ip, queries: c.queries });
      }
    }
    for (const cl of snapshot.clients) {
      if (!cl.ip || cl.ip === '—') continue;
      const prev = map.get(cl.ip);
      map.set(cl.ip, {
        ip: cl.ip,
        name: cl.name || prev?.name || cl.ip,
        mac: cl.mac,
        queries: prev?.queries,
      });
    }
    return Array.from(map.values());
  }, [adg.top_clients, snapshot.clients]);

  const [selectedIp, setSelectedIp] = useState<string>('');
  const [deviceReport, setDeviceReport] = useState<ClientAdGuardReport | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceBlockedOnly, setDeviceBlockedOnly] = useState(false);
  const [selectedService, setSelectedService] = useState<string | null>(null);

  useEffect(() => {
    setSelectedService(null);
  }, [selectedIp]);

  const deviceActivity = useMemo(
    () => (deviceReport ? summarizeDeviceActivity(deviceReport.logs) : null),
    [deviceReport]
  );

  const filteredDeviceLogs = useMemo(() => {
    if (!deviceReport) return [];
    return deviceReport.logs.filter((log) => {
      if (deviceBlockedOnly && !log.blocked) return false;
      if (selectedService && classifyDomain(log.domain).service !== selectedService) {
        return false;
      }
      return true;
    });
  }, [deviceReport, deviceBlockedOnly, selectedService]);

  useEffect(() => {
    if (!selectedIp && deviceOptions.length > 0) {
      setSelectedIp(deviceOptions[0].ip);
    }
  }, [selectedIp, deviceOptions]);

  useEffect(() => {
    if (!adg.available || !selectedIp) {
      setDeviceReport(null);
      return;
    }
    if (snapshot.connection.mode === 'demo') {
      setDeviceReport(getDemoClientAdGuardReport(selectedIp));
      setDeviceError(null);
      return;
    }
    const entry = adg.ingress_entry;
    if (!entry || !window.location.pathname.includes('/api/hassio_ingress/')) {
      setDeviceError(
        'Open ASUS Router Studio via Home Assistant om live per-apparaat logs uit AdGuard op te halen.'
      );
      return;
    }

    let cancelled = false;
    const loadDevice = async () => {
      try {
        const res = await fetchClientAdGuardViaIngress(entry, selectedIp);
        if (!cancelled) {
          setDeviceReport(res);
          setDeviceError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setDeviceError(
            err instanceof Error ? err.message : 'Apparaat-logs ophalen mislukt.'
          );
        }
      }
    };
    void loadDevice();
    const timer = window.setInterval(() => void loadDevice(), 8000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [adg.available, adg.ingress_entry, selectedIp, snapshot.connection.mode]);

  const selectedDeviceOption = deviceOptions.find((d) => d.ip === selectedIp);

  useEffect(() => {
    setFwEnabled(sec.firewall_enabled);
    setDosEnabled(sec.dos_protection);
    setWanPing(sec.wan_ping_respond);
    setUpnp(sec.upnp_enabled);
    setWanWeb(sec.wan_web_access);
    setPfEnabled(sec.port_forwarding_enabled);
  }, [
    sec.firewall_enabled,
    sec.dos_protection,
    sec.wan_ping_respond,
    sec.upnp_enabled,
    sec.wan_web_access,
    sec.port_forwarding_enabled,
  ]);

  const totalAiProtectionEvents =
    ov.aiprotection_malicious_count +
    ov.aiprotection_ips_count +
    ov.aiprotection_infected_count;

  const maxHourlyQueries = Math.max(
    1,
    ...adg.hourly_queries,
    ...adg.hourly_blocked
  );
  const maxTopDomain = Math.max(
    1,
    ...adg.top_blocked_domains.map((item) => item.count)
  );

  return (
    <div className="space-y-4">
      {/* Security KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Firewall & DDoS Drops */}
        <Card className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-slate-400">
                Firewall &amp; DDoS Blokkades
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-white">
                {formatNumber(ov.firewall_dropped_packets)}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {formatBytesCompact(ov.firewall_dropped_bytes)} geblokkeerd verkeer
              </div>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400">
              <Flame className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Badge tone={ov.dos_dropped_packets > 0 ? 'amber' : 'neutral'}>
              DoS drops: {formatNumber(ov.dos_dropped_packets)}
            </Badge>
            {ov.skynet_blocked_total > 0 && (
              <Badge tone="sky">
                Skynet IPs: {formatNumber(ov.skynet_blocked_total)}
              </Badge>
            )}
          </div>
        </Card>

        {/* Card 2: AiProtection */}
        <Card className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-slate-400">
                AiProtection (Router)
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-white">
                {formatNumber(totalAiProtectionEvents)}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Malicious, IPS &amp; geïnfecteerd
              </div>
            </div>
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
                aip.enabled
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : 'border-slate-700 bg-slate-800/80 text-slate-400'
              }`}
            >
              <ShieldCheck className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Badge tone={aip.enabled ? 'emerald' : 'rose'}>
              {aip.enabled ? 'Bescherming Actief' : 'Uitgeschakeld'}
            </Badge>
            <Badge tone="neutral">
              IPS: {formatNumber(ov.aiprotection_ips_count)}
            </Badge>
            <Badge tone="neutral">
              Web: {formatNumber(ov.aiprotection_malicious_count)}
            </Badge>
          </div>
        </Card>

        {/* Card 3: AdGuard Home Ads & Trackers */}
        <Card className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-slate-400">
                AdGuard Geblokkeerde Ads
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-white">
                {adg.available ? formatNumber(adg.blocked_total) : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {adg.available
                  ? `${adg.blocked_ratio_pct.toFixed(1)}% van ${formatNumber(adg.total_queries)} DNS-queries`
                  : 'AdGuard nog niet verbonden'}
              </div>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
              <Ban className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <Badge
              tone={
                !adg.available
                  ? 'neutral'
                  : adg.protection_enabled
                    ? 'emerald'
                    : 'amber'
              }
            >
              {!adg.available
                ? 'Offline'
                : adg.protection_enabled
                  ? 'Ad-Block Actief'
                  : 'Gepauzeerd'}
            </Badge>
            {adg.available && (
              <button
                type="button"
                disabled={busyKey === 'adguard'}
                onClick={() => onToggleAdGuard(!adg.protection_enabled)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-sky-500/50 hover:text-white disabled:opacity-50"
              >
                {adg.protection_enabled ? (
                  <>
                    <Pause className="h-3 w-3 text-amber-400" /> Pauzeer
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3 text-emerald-400" /> Hervat
                  </>
                )}
              </button>
            )}
          </div>
        </Card>

        {/* Card 4: Filter Rules & Safe Browsing */}
        <Card className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-slate-400">
                Filterregels &amp; DNS Snelheid
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-white">
                {adg.available ? formatNumber(adg.rules_count) : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {adg.available
                  ? `Gem. ${adg.avg_processing_ms.toFixed(1)} ms reactietijd`
                  : 'DNS filterlijsten'}
              </div>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-purple-500/30 bg-purple-500/10 text-purple-400">
              <Shield className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Badge tone={adg.safebrowsing_enabled ? 'emerald' : 'neutral'}>
              Safe Browsing: {adg.safebrowsing_enabled ? 'Aan' : 'Uit'}
            </Badge>
            {adg.version && <Badge tone="sky">{adg.version}</Badge>}
          </div>
        </Card>
      </div>

      {/* WAN / UPnP Security Alerts */}
      {(sec.wan_web_access || sec.upnp_enabled) && (
        <Card className="border-amber-500/30 bg-amber-500/5 p-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="space-y-0.5">
                {sec.wan_web_access && (
                  <div>
                    <span className="font-semibold">WAN Webtoegang staat ingeschakeld:</span>{' '}
                    het beheerpaneel van de router is vanaf internet bereikbaar. Schakel dit onderaan bij voorkeur uit en gebruik VPN voor extern beheer.
                  </div>
                )}
                {sec.upnp_enabled && (
                  <div className="text-amber-300/90">
                    <span className="font-semibold">UPnP is actief:</span> apparaten op je LAN kunnen automatisch poorten openen.
                  </div>
                )}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* AdGuard 24h Traffic + Top Lists */}
      {adg.available ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* 24-hour Bar Chart */}
          <Card className="p-5 xl:col-span-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-sky-400" />
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    AdGuard DNS Activiteit (24u)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Totaal queries vs. geblokkeerde advertenties &amp; trackers
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="flex items-center gap-1 text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-sky-500/60" /> Queries
                </span>
                <span className="flex items-center gap-1 text-rose-300">
                  <span className="h-2 w-2 rounded-full bg-rose-400" /> Geblokkeerd
                </span>
              </div>
            </div>

            {adg.hourly_queries.length > 0 ? (
              <div className="space-y-2">
                <div className="flex h-36 items-end gap-1 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
                  {adg.hourly_queries.map((qCount, idx) => {
                    const bCount = adg.hourly_blocked[idx] ?? 0;
                    const qPct = Math.max(4, Math.round((qCount / maxHourlyQueries) * 100));
                    const bPct = qCount > 0 ? Math.min(100, Math.round((bCount / maxHourlyQueries) * 100)) : 0;
                    return (
                      <div
                        key={idx}
                        title={`Uur ${idx + 1}: ${formatNumber(bCount)} geblokkeerd van ${formatNumber(qCount)} queries`}
                        className="group relative flex h-full flex-1 flex-col justify-end"
                      >
                        <div
                          style={{ height: `${qPct}%` }}
                          className="relative w-full overflow-hidden rounded-t-sm bg-sky-500/35 transition group-hover:bg-sky-400/50"
                        >
                          {bPct > 0 && (
                            <div
                              style={{
                                height: `${Math.max(12, Math.round((bCount / Math.max(1, qCount)) * 100))}%`,
                              }}
                              className="absolute inset-x-0 bottom-0 rounded-t-sm bg-rose-400/90"
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>24 uur geleden</span>
                  <span>
                    SafeBrowsing: {formatNumber(adg.blocked_safebrowsing)} · Parental:{' '}
                    {formatNumber(adg.blocked_parental)}
                  </span>
                  <span>Nu</span>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-6 text-center text-xs text-slate-400">
                Nog onvoldoende uurlijkse statistieken verzameld.
              </div>
            )}
          </Card>

          {/* Top Blocked Domains */}
          <Card className="p-5 xl:col-span-3">
            <div className="mb-3 flex items-center gap-2">
              <Globe className="h-4 w-4 text-rose-400" />
              <h3 className="text-sm font-semibold text-white">
                Top Geblokkeerde Domeinen
              </h3>
            </div>
            {adg.top_blocked_domains.length > 0 ? (
              <div className="space-y-2.5">
                {adg.top_blocked_domains.slice(0, 7).map((item) => {
                  const widthPct = Math.max(6, Math.round((item.count / maxTopDomain) * 100));
                  const intel = classifyDomain(item.domain);
                  return (
                    <div key={item.domain} className="space-y-1" title={intel.explanation}>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="truncate font-mono text-[11px] text-slate-200">
                            {item.domain}
                          </div>
                          <div className="truncate text-[10px] text-slate-400">
                            {intel.service} · {intel.categoryLabel}
                          </div>
                        </div>
                        <span className="shrink-0 tabular-nums font-medium text-rose-300">
                          {formatNumber(item.count)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          style={{ width: `${widthPct}%` }}
                          className="h-full rounded-full bg-gradient-to-r from-rose-500/80 to-amber-400/80"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500">
                Nog geen geblokkeerde domeinen gemeld.
              </div>
            )}
          </Card>

          {/* Top Protected Clients */}
          <Card className="p-5 xl:col-span-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Laptop className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">
                  Top Beschermde Apparaten
                </h3>
              </div>
              <span className="text-[10px] text-slate-500">Klik voor details</span>
            </div>
            {adg.top_clients.length > 0 ? (
              <div className="space-y-2">
                {adg.top_clients.slice(0, 7).map((cl) => {
                  const pct =
                    cl.queries > 0 ? ((cl.blocked / cl.queries) * 100).toFixed(0) : '0';
                  const active = selectedIp === cl.ip;
                  return (
                    <button
                      type="button"
                      key={`${cl.ip}-${cl.name}`}
                      onClick={() => setSelectedIp(cl.ip)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                        active
                          ? 'border-sky-500/60 bg-sky-500/10'
                          : 'border-slate-800/80 bg-slate-950/50 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-200">
                          {cl.name || cl.ip}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {cl.ip}
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="font-semibold text-sky-300">
                          {formatNumber(cl.queries)} queries
                        </div>
                        {cl.blocked > 0 && (
                          <div className="text-[10px] text-rose-300">
                            {formatNumber(cl.blocked)} ads ({pct}%)
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500">
                Wacht op DNS-verkeer van apparaten...
              </div>
            )}
          </Card>

          {/* Per-Device AdGuard DNS Inspector */}
          <Card className="p-5 xl:col-span-12">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Laptop className="h-4 w-4 text-sky-400" />
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Per Apparaat: DNS, Ads &amp; Trackers
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Bekijk exact welke domeinen en reclames één apparaat aanvraagt
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedIp}
                  onChange={(e) => setSelectedIp(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-sky-500 focus:outline-none"
                >
                  {deviceOptions.map((d) => (
                    <option key={d.ip} value={d.ip}>
                      {d.name !== d.ip ? `${d.name} (${d.ip})` : d.ip}
                      {d.queries ? ` — ${formatNumber(d.queries)} queries` : ''}
                    </option>
                  ))}
                </select>

                <div className="flex gap-1 rounded-xl border border-slate-800 bg-slate-900 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDeviceBlockedOnly(false)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 ${
                      !deviceBlockedOnly ? 'bg-sky-500 text-white' : 'text-slate-400'
                    }`}
                  >
                    Alles
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeviceBlockedOnly(true)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 ${
                      deviceBlockedOnly ? 'bg-rose-500 text-white' : 'text-slate-400'
                    }`}
                  >
                    Alleen Geblokkeerd
                  </button>
                </div>

                {selectedDeviceOption?.mac && onSelectClient && (
                  <button
                    type="button"
                    onClick={() => onSelectClient(selectedDeviceOption.mac!)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-500/20"
                  >
                    <span>Open Apparaatdetails</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {deviceError ? (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
                {deviceError}
              </div>
            ) : !deviceReport ? (
              <div className="py-6 text-center text-xs text-slate-400">
                DNS-log voor {selectedDeviceOption?.name || selectedIp} ophalen...
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-400">Opgehaalde queries</div>
                    <div className="mt-0.5 text-lg font-bold tabular-nums text-white">
                      {formatNumber(deviceReport.totalLoaded)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 px-3.5 py-2.5">
                    <div className="text-[11px] text-rose-300">Geblokkeerde ads/trackers</div>
                    <div className="mt-0.5 text-lg font-bold tabular-nums text-rose-300">
                      {formatNumber(deviceReport.blockedCount)} (
                      {deviceReport.totalLoaded > 0
                        ? Math.round((deviceReport.blockedCount / deviceReport.totalLoaded) * 100)
                        : 0}
                      %)
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-2.5">
                    <div className="text-[11px] text-emerald-300">Toegestane aanvragen</div>
                    <div className="mt-0.5 text-lg font-bold tabular-nums text-emerald-300">
                      {formatNumber(deviceReport.allowedCount)}
                    </div>
                  </div>
                </div>

                {deviceActivity && deviceActivity.services.length > 0 && (
                  <div className="space-y-2.5 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        Wat gebeurt er op dit apparaat?
                      </span>
                      {selectedService && (
                        <button
                          type="button"
                          onClick={() => setSelectedService(null)}
                          className="cursor-pointer text-[11px] font-medium text-sky-300 hover:underline"
                        >
                          Filter wissen ({selectedService})
                        </button>
                      )}
                    </div>

                    {deviceActivity.insights.length > 0 && (
                      <ul className="space-y-1 text-xs text-slate-300">
                        {deviceActivity.insights.map((line, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" />
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {deviceActivity.services.slice(0, 12).map((svc) => {
                        const active = selectedService === svc.service;
                        return (
                          <button
                            key={svc.service}
                            type="button"
                            title={svc.explanation}
                            onClick={() =>
                              setSelectedService(active ? null : svc.service)
                            }
                            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition ${
                              active
                                ? 'border-sky-400 bg-sky-500/25 text-white'
                                : svc.blocked > 0
                                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-200 hover:border-rose-400/60'
                                  : 'border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            <span className="font-medium">{svc.service}</span>
                            <span className="tabular-nums opacity-75">
                              {svc.blocked > 0
                                ? `${svc.blocked}× blok`
                                : `${svc.total}×`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="max-h-80 overflow-y-auto pr-1">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-800 bg-[#111622] text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="pb-2">Tijd</th>
                        <th className="pb-2">Domein &amp; Herkomst</th>
                        <th className="pb-2">Type / Regel</th>
                        <th className="pb-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {filteredDeviceLogs.slice(0, 100).map((log, idx) => {
                        const intel = classifyDomain(log.domain);
                        return (
                          <tr key={`${log.timestamp}-${log.domain}-${idx}`}>
                            <td className="py-2 pr-2 align-top tabular-nums text-[11px] text-slate-400">
                              {formatShortTime(log.timestamp)}
                            </td>
                            <td className="max-w-[300px] py-2 pr-2">
                              <div className="truncate font-mono text-[11px] text-slate-100">
                                {log.domain}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                                <Badge tone={intel.tone}>{intel.service}</Badge>
                                <span className="truncate text-slate-400" title={intel.explanation}>
                                  {intel.explanation}
                                </span>
                              </div>
                            </td>
                            <td className="max-w-[180px] truncate py-2 pr-2 align-top text-[11px] text-slate-400">
                              {log.queryType}
                              {log.rule ? ` · ${log.rule}` : ''}
                              {log.cached ? ' · Cache' : ''} · {log.elapsedMs}
                            </td>
                            <td className="py-2 text-right align-top">
                              <Badge tone={log.blocked ? 'rose' : 'emerald'}>
                                {log.blocked ? 'Geblokkeerd' : 'Toegestaan'}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {filteredDeviceLogs.length === 0 && (
                    <div className="py-6 text-center text-xs text-slate-500">
                      Geen overeenkomende DNS-aanvragen voor dit apparaat gevonden.
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>
        </div>
      ) : (
        <Card className="p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  AdGuard Home koppeling
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  {adg.error
                    ? adg.error
                    : 'Zorg dat de AdGuard Home add-on draait in Home Assistant. De statistieken verschijnen automatisch via de Supervisor Ingress API.'}
                </p>
              </div>
            </div>
            <Badge tone="amber">Wacht op AdGuard API</Badge>
          </div>
        </Card>
      )}

      {/* Live Threat & Ad-Block Feeds */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Recent AdGuard Blocked Logs */}
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ban className="h-4 w-4 text-rose-400" />
              <h3 className="text-sm font-semibold text-white">
                Recente Geblokkeerde Ads &amp; Trackers
              </h3>
            </div>
            <Badge tone="neutral">{adg.recent_blocked.length} recent</Badge>
          </div>

          {adg.recent_blocked.length > 0 ? (
            <div className="max-h-72 overflow-y-auto pr-1">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-800 bg-[#111622] text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="pb-2">Tijd</th>
                    <th className="pb-2">Domein</th>
                    <th className="pb-2">Apparaat</th>
                    <th className="pb-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {adg.recent_blocked.map((log, idx) => {
                    const intel = classifyDomain(log.domain);
                    return (
                      <tr key={`${log.timestamp}-${log.domain}-${idx}`} title={intel.explanation}>
                        <td className="py-2 pr-2 align-top tabular-nums text-[11px] text-slate-400">
                          {formatShortTime(log.timestamp)}
                        </td>
                        <td className="max-w-[220px] py-2 pr-2">
                          <div className="truncate font-mono text-[11px] text-slate-200">
                            {log.domain}
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {intel.service} · {intel.categoryLabel}
                          </div>
                        </td>
                        <td className="max-w-[120px] truncate py-2 pr-2 align-top text-slate-400">
                          {log.client || '—'}
                        </td>
                        <td className="py-2 text-right align-top">
                          <Badge tone="rose">
                            {log.reason.includes('SafeBrowsing') ? 'Malware' : 'AdBlock'}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-6 text-center text-xs text-slate-400">
              Nog geen recente geblokkeerde DNS-verzoeken gevonden.
            </div>
          )}
        </Card>

        {/* Firewall & DDoS Attack Drops + Log Toggle */}
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Firewall &amp; DDoS Aanvallen (Router Log)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Geblokkeerde externe poortscans &amp; DDoS-pakketten
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400">Drop-logging</span>
              <ToggleSwitch
                checked={ov.fw_log_drops}
                disabled={busyKey === 'fw-log'}
                onChange={onToggleFirewallLogging}
                label="Firewall drop-logging"
              />
            </div>
          </div>

          {ov.recent_firewall_drops.length > 0 ? (
            <div className="max-h-72 overflow-y-auto pr-1">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-800 bg-[#111622] text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="pb-2">Tijd</th>
                    <th className="pb-2">Bron IP</th>
                    <th className="pb-2">Doelpoort</th>
                    <th className="pb-2 text-right">Actie</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {ov.recent_firewall_drops.map((ev, idx) => (
                    <tr key={`${ev.timestamp}-${ev.src_ip}-${idx}`}>
                      <td className="py-2 pr-2 tabular-nums text-[11px] text-slate-400">
                        {ev.timestamp}
                      </td>
                      <td className="py-2 pr-2 font-mono text-[11px] text-slate-200">
                        {ev.src_ip}
                      </td>
                      <td className="py-2 pr-2 tabular-nums text-slate-300">
                        {ev.protocol ? `${ev.protocol} ` : ''}
                        {ev.dst_port ? `:${ev.dst_port}` : '—'}
                      </td>
                      <td className="py-2 text-right">
                        <Badge tone="amber">{ev.chain || 'DROP'}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-5 text-xs text-slate-400">
              {ov.fw_log_drops ? (
                <span>Geen recente geblokkeerde aanvallen in de syslog gevonden.</span>
              ) : (
                <span>
                  De router telt al automatisch alle geblokkeerde pakketten (
                  <strong className="text-slate-200">
                    {formatNumber(ov.firewall_dropped_packets)}
                  </strong>
                  ). Zet <strong className="text-slate-200">Drop-logging</strong>{' '}
                  rechtsboven aan als je ook individuele bron-IP’s en doelpoorten in deze log wilt zien.
                </span>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* AiProtection Recent Events */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">
                AiProtection Gebeurtenissen
              </h3>
              <p className="text-[11px] text-slate-400">
                Malicious Site Blocking, Two-Way IPS &amp; Geïnfecteerde apparaten
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={aip.malicious_blocking ? 'emerald' : 'neutral'}>
              Malicious Web: {aip.malicious_blocking ? 'Aan' : 'Uit'}
            </Badge>
            <Badge tone={aip.ips_enabled ? 'emerald' : 'neutral'}>
              Two-Way IPS: {aip.ips_enabled ? 'Aan' : 'Uit'}
            </Badge>
            <Badge tone={aip.infected_blocking ? 'emerald' : 'neutral'}>
              Infected Preventie: {aip.infected_blocking ? 'Aan' : 'Uit'}
            </Badge>
          </div>
        </div>

        {ov.recent_aiprotection_events.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="pb-2">Tijd</th>
                  <th className="pb-2">Categorie</th>
                  <th className="pb-2">Doel / Host</th>
                  <th className="pb-2">Apparaat</th>
                  <th className="pb-2">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {ov.recent_aiprotection_events.map((ev, idx) => (
                  <tr key={`${ev.timestamp}-${ev.target}-${idx}`}>
                    <td className="py-2 pr-3 tabular-nums text-[11px] text-slate-400">
                      {ev.timestamp}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge tone="rose">{ev.category}</Badge>
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-200">
                      {ev.target || '—'}
                    </td>
                    <td className="py-2 pr-3 text-slate-300">
                      {ev.client || '—'}
                    </td>
                    <td className="py-2 text-slate-400">{ev.detail || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-slate-800/80 bg-slate-950/50 px-4 py-3 text-xs text-slate-400">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Geen recente gevaarlijke websites of IPS-aanvallen gedetecteerd door AiProtection.
            </span>
          </div>
        )}
      </Card>

      {/* Existing Firewall & Security Controls */}
      <Card className="p-5">
        <div className="mb-4 flex items-center gap-2">
          <Flame className="h-4 w-4 text-rose-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">
              Firewall &amp; Router Beveiligingsinstellingen
            </h3>
            <p className="text-xs text-slate-400">
              Routerbescherming, DoS-preventie, UPnP en WAN-toegangsbeleid
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <div>
              <div className="text-sm font-medium text-white">
                Firewall ingeschakeld
              </div>
              <div className="text-xs text-slate-400">
                Bescherm je LAN tegen ongeautoriseerd inkomend verkeer
              </div>
            </div>
            <ToggleSwitch
              checked={fwEnabled}
              onChange={setFwEnabled}
              label="Firewall"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <div>
              <div className="text-sm font-medium text-white">
                DoS bescherming
              </div>
              <div className="text-xs text-slate-400">
                Blokkeer SYN floods en denial-of-service aanvallen
              </div>
            </div>
            <ToggleSwitch
              checked={dosEnabled}
              onChange={setDosEnabled}
              label="DoS"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <div>
              <div className="text-sm font-medium text-white">
                WAN Ping beantwoorden
              </div>
              <div className="text-xs text-slate-400">
                Laat internet hosts je router pingen (ICMP)
              </div>
            </div>
            <ToggleSwitch
              checked={wanPing}
              onChange={setWanPing}
              label="WAN Ping"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <div>
              <div className="text-sm font-medium text-white">
                UPnP ingeschakeld
              </div>
              <div className="text-xs text-slate-400">
                Apparaten automatisch poorten laten openen
              </div>
            </div>
            <ToggleSwitch checked={upnp} onChange={setUpnp} label="UPnP" />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <div>
              <div className="text-sm font-medium text-white">
                WAN Webtoegang
              </div>
              <div className="text-xs text-slate-400">
                Externe toegang tot ASUS Web UI vanaf internet
              </div>
            </div>
            <ToggleSwitch
              checked={wanWeb}
              onChange={setWanWeb}
              label="WAN Web"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <div>
              <div className="text-sm font-medium text-white">
                Port Forwarding geactiveerd
              </div>
              <div className="text-xs text-slate-400">
                Actieve virtual server / vts regels toepassen
              </div>
            </div>
            <ToggleSwitch
              checked={pfEnabled}
              onChange={setPfEnabled}
              label="Port Forwarding"
            />
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            disabled={busyKey === 'security'}
            onClick={() =>
              onSaveSecurity({
                firewall_enabled: fwEnabled,
                dos_protection: dosEnabled,
                wan_ping_respond: wanPing,
                upnp_enabled: upnp,
                wan_web_access: wanWeb,
                port_forwarding_enabled: pfEnabled,
              })
            }
            className="cursor-pointer rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:opacity-50"
          >
            {busyKey === 'security' ? 'Toepassen...' : 'Beveiliging opslaan'}
          </button>
        </div>
      </Card>
    </div>
  );
}
