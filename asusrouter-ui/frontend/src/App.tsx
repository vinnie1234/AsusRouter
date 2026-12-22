import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRightLeft,
  BarChart3,
  ExternalLink,
  Flame,
  Laptop,
  Network,
  RefreshCw,
  Router,
  Server,
  Settings2,
  Shield,
  Wifi,
} from 'lucide-react';
import { fetchAdGuardViaIngress, toggleAdGuardViaIngress } from './adguardClient';
import { api } from './api';
import { ClientDetailDrawer } from './components/ClientDetailDrawer';
import { Badge } from './components/UiPrimitives';
import type { AdGuardSummary, FirmwareStatus, RouterSnapshot } from './types';
import { ClientsView, type ClientFilterType } from './views/ClientsView';
import { DashboardView } from './views/DashboardView';
import { FirewallView } from './views/FirewallView';
import { NetworkSettingsView } from './views/NetworkSettingsView';
import { PortForwardingView } from './views/PortForwardingView';
import { SystemView } from './views/SystemView';
import { TopologyView } from './views/TopologyView';
import { TrafficView } from './views/TrafficView';
import { VpnView } from './views/VpnView';
import { WifiView } from './views/WifiView';

type TabId =
  | 'dashboard'
  | 'traffic'
  | 'topology'
  | 'clients'
  | 'wifi'
  | 'network'
  | 'port_forwarding'
  | 'firewall'
  | 'vpn'
  | 'system';

const NAV_ITEMS: { id: TabId; label: string; icon: typeof Activity }[] = [
  { id: 'dashboard', label: 'Overzicht', icon: Activity },
  { id: 'traffic', label: 'Verkeer', icon: BarChart3 },
  { id: 'topology', label: 'Topologie', icon: Network },
  { id: 'clients', label: 'Apparaten', icon: Laptop },
  { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
  { id: 'network', label: 'LAN & DHCP', icon: Server },
  { id: 'port_forwarding', label: 'Port Forwarding', icon: ArrowRightLeft },
  { id: 'firewall', label: 'Beveiliging', icon: Flame },
  { id: 'vpn', label: 'VPN', icon: Shield },
  { id: 'system', label: 'Systeem', icon: Settings2 },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('dashboard');
  const [clientFilter, setClientFilter] = useState<ClientFilterType>('online');
  const [snapshot, setSnapshot] = useState<RouterSnapshot | null>(null);
  const [firmware, setFirmware] = useState<FirmwareStatus | null>(null);
  const [streamState, setStreamState] = useState<'ws' | 'sse' | 'reconnecting'>('reconnecting');
  const [selectedClientMac, setSelectedClientMac] = useState<string | null>(null);
  const [browserAdguard, setBrowserAdguard] = useState<AdGuardSummary | null>(null);
  const clientsRef = useRef(snapshot?.clients ?? []);
  clientsRef.current = snapshot?.clients ?? [];
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const showToast = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ text, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3800);
  }, []);

  const fetchSnapshot = useCallback(async (forceRefresh = false) => {
    try {
      const data = await api.getSnapshot(forceRefresh);
      setSnapshot(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Verbinding met backend mislukt');
    }
  }, []);

  useEffect(() => {
    fetchSnapshot(false);
    api.getFirmware().then(setFirmware).catch(() => {});
    const unsubscribe = api.subscribeLive(
      (liveSnap) => {
        setSnapshot(liveSnap);
        setLoadError(null);
      },
      (state) => setStreamState(state)
    );
    return unsubscribe;
  }, [fetchSnapshot]);

  const runAction = async (key: string, fn: () => Promise<{ message: string }>) => {
    setBusyKey(key);
    try {
      const res = await fn();
      showToast(res.message, 'ok');
      await fetchSnapshot(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Actie mislukt', 'err');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCheckFirmware = async () => {
    setBusyKey('firmware');
    try {
      const fw = await api.checkFirmware();
      setFirmware(fw);
      showToast(
        fw.update_available
          ? `Nieuwe Merlin release gevonden: ${fw.latest_version}`
          : 'Firmware is up-to-date',
        'ok'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update check mislukt', 'err');
    } finally {
      setBusyKey(null);
    }
  };

  const adgIngressEntry = snapshot?.security_overview?.adguard?.ingress_entry ?? null;
  const adgBackendAvailable = Boolean(snapshot?.security_overview?.adguard?.available);
  const isLiveMode = snapshot?.connection.mode === 'live';

  useEffect(() => {
    if (!isLiveMode || adgBackendAvailable || !adgIngressEntry) {
      if (adgBackendAvailable) setBrowserAdguard(null);
      return;
    }
    if (!window.location.pathname.includes('/api/hassio_ingress/')) {
      return;
    }

    let cancelled = false;
    const syncAdguard = async () => {
      try {
        const res = await fetchAdGuardViaIngress(adgIngressEntry, clientsRef.current);
        if (!cancelled) setBrowserAdguard(res);
      } catch {
        // Keep backend status message if Ingress session isn't active
      }
    };

    void syncAdguard();
    const timer = window.setInterval(() => void syncAdguard(), 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isLiveMode, adgBackendAvailable, adgIngressEntry]);

  const effectiveSnapshot = useMemo(() => {
    if (!snapshot) return null;
    if (snapshot.security_overview.adguard.available || !browserAdguard?.available) {
      return snapshot;
    }
    return {
      ...snapshot,
      security_overview: {
        ...snapshot.security_overview,
        adguard: browserAdguard,
      },
    };
  }, [snapshot, browserAdguard]);

  if (!snapshot || !effectiveSnapshot) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#090C12] p-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/10 text-sky-400">
          <Router className="h-7 w-7 animate-pulse" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-white">ASUS Router Studio</h1>
        <p className="mt-1 text-xs text-slate-400">
          {loadError ? `Fout: ${loadError}` : 'Live stream verbinden met ASUS router...'}
        </p>
        {loadError && (
          <button
            type="button"
            onClick={() => fetchSnapshot(true)}
            className="mt-4 cursor-pointer rounded-xl bg-sky-500 px-4 py-2 text-xs font-medium text-white"
          >
            Opnieuw proberen
          </button>
        )}
      </div>
    );
  }

  const sshReady = snapshot.settings.loaded_via_ssh || snapshot.connection.mode === 'demo';
  const selectedClient = selectedClientMac
    ? snapshot.clients.find((c) => c.mac.toUpperCase() === selectedClientMac.toUpperCase()) ?? null
    : null;

  return (
    <div className="min-h-screen bg-[#090C12] pb-20 text-slate-100 md:pb-0">
      <div className="mx-auto flex min-h-screen max-w-[1600px]">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-slate-800/80 bg-[#0C1018] p-4 md:flex">
          <div>
            <div className="flex items-center gap-3 px-2 py-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-lg shadow-sky-500/20">
                <Router className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-white">
                  ASUS Studio
                </div>
                <div className="text-[11px] text-slate-400">
                  {snapshot.system.model} · Merlin
                </div>
              </div>
            </div>

            <nav className="mt-6 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm font-medium transition ${
                      active
                        ? 'border-sky-500/30 bg-sky-500/15 text-sky-300'
                        : 'border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                    {item.id === 'clients' && (
                      <span className="tabular-nums rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                        {snapshot.clients.filter((c) => c.online).length}
                      </span>
                    )}
                    {item.id === 'system' && firmware?.update_available && (
                      <span className="h-2 w-2 rounded-full bg-amber-400" />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="space-y-3 border-t border-slate-800/80 pt-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Stream</span>
                <Badge tone={streamState === 'reconnecting' ? 'amber' : 'emerald'}>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      streamState === 'reconnecting'
                        ? 'bg-amber-400'
                        : 'animate-pulse bg-emerald-400'
                    }`}
                  />
                  {snapshot.connection.mode === 'demo'
                    ? 'DEMO LIVE'
                    : streamState === 'ws'
                      ? 'LIVE WS'
                      : streamState === 'sse'
                        ? 'LIVE STREAM'
                        : 'VERBINDEN'}
                </Badge>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                <span>SSH</span>
                <span
                  className={
                    snapshot.ssh.connected || snapshot.connection.mode === 'demo'
                      ? 'text-emerald-400'
                      : snapshot.ssh.enabled
                        ? 'text-rose-400'
                        : 'text-slate-500'
                  }
                  title={snapshot.ssh.error || undefined}
                >
                  {snapshot.ssh.connected || snapshot.connection.mode === 'demo'
                    ? 'Verbonden'
                    : snapshot.ssh.enabled
                      ? 'Fout'
                      : 'Uit'}
                </span>
              </div>
              {snapshot.ssh.enabled && !snapshot.ssh.connected && snapshot.ssh.error && (
                <div className="mt-1 space-y-1.5">
                  <div className="text-[10px] leading-snug text-rose-400" title={snapshot.ssh.error}>
                    {snapshot.ssh.error}
                  </div>
                  {snapshot.ssh.error.toLowerCase().includes('host key') && (
                    <button
                      type="button"
                      disabled={busyKey === 'ssh-trust'}
                      onClick={() => runAction('ssh-trust', () => api.resetSshHostKey())}
                      className="w-full cursor-pointer rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[10px] font-medium text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
                    >
                      {busyKey === 'ssh-trust' ? 'Bevestigen...' : 'Nieuwe sleutel vertrouwen'}
                    </button>
                  )}
                </div>
              )}
              <div className="mt-1 tabular-nums text-[11px] text-slate-500">
                Host: {snapshot.connection.router_host}
              </div>
            </div>

            <a
              href={snapshot.connection.web_ui_url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-xl border border-slate-800/80 px-3 py-2 text-xs text-slate-400 transition hover:border-slate-700 hover:text-slate-200"
            >
              <span>Originele ASUS WebGUI</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-800/80 bg-[#090C12]/90 px-4 py-3 backdrop-blur-md sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400 md:hidden">
                <Router className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-base font-semibold text-white">
                  {NAV_ITEMS.find((n) => n.id === tab)?.label}
                </h1>
                <p className="hidden items-center gap-1.5 text-[11px] text-slate-500 sm:flex">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Live · {new Date(snapshot.connection.last_updated).toLocaleTimeString('nl-NL')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {snapshot.connection.mode === 'demo' ? (
                <Badge tone="amber">Demo-modus</Badge>
              ) : (
                <Badge tone={streamState === 'reconnecting' ? 'amber' : 'emerald'}>
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  LIVE
                </Badge>
              )}
              <button
                type="button"
                onClick={() => fetchSnapshot(true)}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sync</span>
              </button>
            </div>
          </header>

          {/* Banners */}
          <div className="space-y-3 px-4 pt-4 sm:px-6">
            {snapshot.connection.mode === 'demo' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                <span>
                  <strong>Preview / Demo-modus:</strong>{' '}
                  {snapshot.connection.demo_reason || 'Gesimuleerde ASUS Merlin gegevens.'}
                </span>
                <button
                  type="button"
                  onClick={() => api.toggleDemo(false).then(setSnapshot)}
                  className="cursor-pointer rounded-lg border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/30"
                >
                  Probeer live verbinding
                </button>
              </div>
            )}

            {snapshot.connection.last_error && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                <span>
                  <strong>Verbindingsfout met router ({snapshot.connection.router_host}):</strong>{' '}
                  {snapshot.connection.last_error}
                </span>
                <button
                  type="button"
                  onClick={() => api.toggleDemo(true).then(setSnapshot)}
                  className="cursor-pointer rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 font-medium"
                >
                  Terug naar Demo
                </button>
              </div>
            )}
          </div>

          {/* Active Page */}
          <main className="flex-1 p-4 sm:p-6">
            {tab === 'dashboard' && (
              <DashboardView
                snapshot={effectiveSnapshot}
                firmware={firmware}
                busyKey={busyKey}
                onToggleLed={(enabled) => runAction('led', () => api.setLed(enabled))}
                onToggleWlan={(id, enabled) =>
                  runAction(`wlan-${id}`, () => api.setWlan(id, enabled))
                }
                onToggleVpn={(id, enabled) =>
                  runAction(`vpn-${id}`, () => api.setVpn(id, enabled))
                }
                onRunSpeedtest={() =>
                  runAction('speedtest', async () => {
                    const res = await api.runSpeedtest();
                    return {
                      message: `Speedtest voltooid: ↓ ${res.download_mbps} Mbps · ↑ ${res.upload_mbps} Mbps`,
                    };
                  })
                }
                onNavigate={(next) => setTab(next as TabId)}
                onNavigateClients={(filter) => {
                  setClientFilter(filter);
                  setTab('clients');
                }}
                onSelectClient={(mac) => setSelectedClientMac(mac)}
              />
            )}
            {tab === 'traffic' && (
              <TrafficView
                snapshot={snapshot}
                busyKey={busyKey}
                onRunSpeedtest={() =>
                  runAction('speedtest', async () => {
                    const res = await api.runSpeedtest();
                    return {
                      message: `Speedtest voltooid: ↓ ${res.download_mbps} Mbps · ↑ ${res.upload_mbps} Mbps`,
                    };
                  })
                }
                onSelectClient={(mac) => setSelectedClientMac(mac)}
              />
            )}
            {tab === 'topology' && <TopologyView snapshot={snapshot} />}
            {tab === 'clients' && (
              <ClientsView
                clients={snapshot.clients}
                initialFilter={clientFilter}
                busyKey={busyKey}
                onToggleBlock={(mac, blocked) =>
                  runAction(`block-${mac}`, () => api.setClientBlock(mac, blocked))
                }
                onWakeOnLan={(mac) =>
                  runAction(`wol-${mac}`, () => api.wakeOnLan(mac))
                }
                onSelectClient={(mac) => setSelectedClientMac(mac)}
              />
            )}
            {tab === 'wifi' && (
              <WifiView
                wlans={snapshot.wlans}
                radios={snapshot.radios}
                sshReady={sshReady}
                busyKey={busyKey}
                onToggleWlan={(id, enabled) =>
                  runAction(`wlan-${id}`, () => api.setWlan(id, enabled))
                }
                onEditWlan={(payload) =>
                  runAction(`wlan-edit-${payload.id}`, () => api.editWlan(payload))
                }
                onAutoFixChannels={() =>
                  runAction('wifi-autofix', () => api.autoFixWifiChannels())
                }
              />
            )}
            {tab === 'network' && (
              <NetworkSettingsView
                snapshot={snapshot}
                busyKey={busyKey}
                onSaveDhcpDns={(payload) =>
                  runAction('dhcp-dns', () => api.saveDhcpDns(payload))
                }
                onAddStaticLease={(mac, ip, name) =>
                  runAction('static-add', () => api.addStaticLease(mac, ip, name))
                }
                onDeleteStaticLease={(mac) =>
                  runAction(`static-del-${mac}`, () => api.deleteStaticLease(mac))
                }
                onSaveVlanIptv={(payload) =>
                  runAction('vlan-iptv', () => api.saveVlanIptv(payload))
                }
              />
            )}
            {tab === 'port_forwarding' && (
              <PortForwardingView
                snapshot={snapshot}
                busyKey={busyKey}
                onAddPortForward={(payload) =>
                  runAction('pf-add', () => api.addPortForward(payload))
                }
                onEditPortForward={(payload) =>
                  runAction(`pf-edit-${payload.index}`, () => api.editPortForward(payload))
                }
                onDeletePortForward={(index) =>
                  runAction(`pf-del-${index}`, () => api.deletePortForward(index))
                }
                onToggleMaster={(enabled) =>
                  runAction('security', () =>
                    api.saveSecurity({ ...snapshot.settings.security, port_forwarding_enabled: enabled })
                  )
                }
              />
            )}
            {tab === 'firewall' && (
              <FirewallView
                snapshot={effectiveSnapshot}
                busyKey={busyKey}
                onSelectClient={(mac) => setSelectedClientMac(mac)}
                onSaveSecurity={(payload) =>
                  runAction('security', () => api.saveSecurity(payload))
                }
                onToggleFirewallLogging={(enabled) =>
                  runAction('fw-log', () => api.setFirewallLogging(enabled))
                }
                onToggleAdGuard={(enabled) =>
                  runAction('adguard', async () => {
                    if (snapshot.security_overview.adguard.available || !adgIngressEntry) {
                      return api.setAdGuardProtection(enabled);
                    }
                    await toggleAdGuardViaIngress(adgIngressEntry, enabled);
                    const updated = await fetchAdGuardViaIngress(adgIngressEntry, snapshot.clients);
                    setBrowserAdguard(updated);
                    return {
                      ok: true,
                      message: `AdGuard Home ${enabled ? 'ingeschakeld' : 'gepauzeerd'}.`,
                    };
                  })
                }
              />
            )}
            {tab === 'vpn' && (
              <VpnView
                snapshot={snapshot}
                busyKey={busyKey}
                onToggleVpn={(id, enabled) =>
                  runAction(`vpn-${id}`, () => api.setVpn(id, enabled))
                }
                onSaveVpn={(payload) =>
                  runAction('vpn-save', () => api.saveVpn(payload))
                }
                onDeleteVpn={(id) =>
                  runAction(`vpn-del-${id}`, () => api.deleteVpn(id))
                }
                onExportVpn={(id) => api.exportVpn(id)}
                onAddVpnUser={(id, username, password) =>
                  runAction('vpn-user-add', () => api.addVpnUser(id, username, password))
                }
                onDeleteVpnUser={(id, username) =>
                  runAction(`vpn-user-del-${username}`, () => api.deleteVpnUser(id, username))
                }
              />
            )}
            {tab === 'system' && (
              <SystemView
                snapshot={snapshot}
                firmware={firmware}
                busyKey={busyKey}
                onCheckFirmware={handleCheckFirmware}
                onRestartService={(svc) =>
                  runAction(`svc-${svc}`, () => api.restartService(svc))
                }
                onReboot={() => runAction('reboot', () => api.rebootRouter())}
                onSaveSystemConfig={(payload) =>
                  runAction('sys-config', () => api.saveSystemConfig(payload))
                }
                onResetSshHostKey={() =>
                  runAction('ssh-trust', () => api.resetSshHostKey())
                }
              />
            )}
          </main>
        </div>
      </div>

      {/* Live Client Detail Drawer */}
      {selectedClient && (
        <ClientDetailDrawer
          client={selectedClient}
          sshReady={sshReady}
          busyKey={busyKey}
          adguardIngressEntry={adgIngressEntry}
          isDemoMode={snapshot.connection.mode === 'demo'}
          onClose={() => setSelectedClientMac(null)}
          onToggleBlock={(mac, blocked) =>
            runAction(`block-${mac}`, () => api.setClientBlock(mac, blocked))
          }
          onWakeOnLan={(mac) => runAction(`wol-${mac}`, () => api.wakeOnLan(mac))}
          onRenameClient={(mac, name) =>
            runAction(`rename-${mac}`, () => api.renameClient(mac, name))
          }
          onReserveIp={(mac, ip, name) =>
            runAction(`lease-${mac}`, () => api.addStaticLease(mac, ip, name))
          }
        />
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed right-0 bottom-0 left-0 z-30 flex items-center justify-around border-t border-slate-800 bg-[#0C1018]/95 px-1 py-2 backdrop-blur-md md:hidden">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex cursor-pointer flex-col items-center gap-0.5 rounded-xl px-1.5 py-1 text-[10px] font-medium ${
                active ? 'text-sky-400' : 'text-slate-500'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Action Toast */}
      {toast && (
        <div
          className={`fixed right-4 bottom-20 z-50 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl md:bottom-5 ${
            toast.tone === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/90 text-rose-200'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
