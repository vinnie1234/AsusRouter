import { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileUp,
  Pencil,
  Plus,
  QrCode,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';
import { Badge, Card, ToggleSwitch } from '../components/UiPrimitives';
import type {
  RouterSnapshot,
  VpnConfigUpsertPayload,
  VpnExportResponse,
  VpnItem,
} from '../types';

interface VpnViewProps {
  snapshot: RouterSnapshot;
  busyKey: string | null;
  onToggleVpn: (id: string, enabled: boolean) => void;
  onSaveVpn: (payload: VpnConfigUpsertPayload) => Promise<void> | void;
  onDeleteVpn: (id: string) => Promise<void> | void;
  onExportVpn: (id: string) => Promise<VpnExportResponse>;
  onAddVpnUser: (id: string, username: string, password: string) => Promise<void> | void;
  onDeleteVpnUser: (id: string, username: string) => Promise<void> | void;
}

const DEFAULT_FORM: VpnConfigUpsertPayload = {
  id: null,
  kind: 'openvpn_client',
  unit: undefined,
  enabled: true,
  description: '',
  remote: '',
  port: 1194,
  protocol: 'udp',
  username: '',
  password: '',
  routing_mode: 'vpndirector',
  subnet: '10.8.0.0',
  netmask: '255.255.255.0',
  client_to_client: true,
  push_lan: true,
  push_dns: true,
  raw_config: '',
};

export function VpnView({
  snapshot,
  busyKey,
  onToggleVpn,
  onSaveVpn,
  onDeleteVpn,
  onExportVpn,
  onAddVpnUser,
  onDeleteVpnUser,
}: VpnViewProps) {
  const { vpns, ssh, connection } = snapshot;
  const sshReady = snapshot.settings.loaded_via_ssh || connection.mode === 'demo';

  const [showUnconfigured, setShowUnconfigured] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
  const [form, setForm] = useState<VpnConfigUpsertPayload>(DEFAULT_FORM);
  const [exportPreview, setExportPreview] = useState<VpnExportResponse | null>(null);
  const [exportBusyId, setExportBusyId] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [usersModalVpnId, setUsersModalVpnId] = useState<string | null>(null);
  const [newVpnUser, setNewVpnUser] = useState('');
  const [newVpnPass, setNewVpnPass] = useState('');
  const usersModalVpn = usersModalVpnId ? vpns.find((v) => v.id === usersModalVpnId) ?? null : null;

  const isServer = (kind: VpnItem['kind']) =>
    kind === 'openvpn_server' || kind === 'wireguard_server';

  const allServers = useMemo(
    () => vpns.filter((v) => isServer(v.kind) && v.supported),
    [vpns]
  );
  const allClients = useMemo(
    () => vpns.filter((v) => !isServer(v.kind) && v.supported),
    [vpns]
  );

  const visibleServers = useMemo(
    () => (showUnconfigured ? allServers : allServers.filter((v) => v.configured)),
    [allServers, showUnconfigured]
  );
  const visibleClients = useMemo(
    () => (showUnconfigured ? allClients : allClients.filter((v) => v.configured)),
    [allClients, showUnconfigured]
  );
  const hiddenCount =
    allServers.filter((v) => !v.configured).length +
    allClients.filter((v) => !v.configured).length;

  const findNextFreeUnit = (kind: VpnItem['kind']) => {
    const same = vpns.filter((v) => v.kind === kind && v.supported);
    const firstEmpty = same.find((v) => !v.configured);
    if (firstEmpty) return firstEmpty.unit;
    const maxUnits = kind === 'openvpn_server' ? 2 : kind === 'wireguard_server' ? 1 : 5;
    for (let u = 1; u <= maxUnits; u += 1) {
      if (!same.some((v) => v.unit === u && v.configured)) return u;
    }
    return 1;
  };

  const openCreateModal = (role: 'server' | 'client') => {
    const kind: VpnItem['kind'] = role === 'server' ? 'openvpn_server' : 'openvpn_client';
    const nextUnit = findNextFreeUnit(kind);
    setModalMode('create');
    setForm({
      ...DEFAULT_FORM,
      kind,
      unit: nextUnit,
      port: role === 'server' ? 1194 : 1194,
      protocol: 'udp',
      enabled: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (vpn: VpnItem) => {
    const [hostOnly, portPart] = (vpn.remote || '').includes(':')
      ? [
          vpn.remote!.split(':')[0],
          Number(vpn.remote!.split(':')[1].replace(/[^0-9]/g, '')) || undefined,
        ]
      : [vpn.remote || '', undefined];
    const cleanHost = hostOnly.startsWith('UDP') || hostOnly.startsWith('TCP') ? '' : hostOnly;

    setModalMode('edit');
    setForm({
      ...DEFAULT_FORM,
      id: vpn.id,
      kind: vpn.kind,
      unit: vpn.unit,
      enabled: vpn.enabled,
      description: vpn.description || vpn.name,
      remote: cleanHost,
      port:
        vpn.port ??
        portPart ??
        (vpn.kind.includes('wireguard') ? 51820 : 1194),
      protocol: vpn.protocol || (vpn.kind.includes('wireguard') ? 'wireguard' : 'udp'),
      username: vpn.username || '',
      password: '',
      routing_mode: vpn.routing_mode || 'vpndirector',
      subnet: vpn.subnet ? vpn.subnet.split(' ')[0] : vpn.kind === 'wireguard_server' ? '10.6.0.1/24' : '10.8.0.0',
      netmask: '255.255.255.0',
      client_to_client: true,
      push_lan: true,
      push_dns: true,
      raw_config: '',
    });
    setModalOpen(true);
  };

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setForm((prev) => ({
        ...prev,
        raw_config: content,
        description: prev.description || file.name.replace(/\.(ovpn|conf)$/i, ''),
      }));
    };
    reader.readAsText(file);
  };

  const triggerDownload = (res: VpnExportResponse) => {
    const blob = new Blob([res.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExport = async (vpnId: string, openModalOnly = false) => {
    setExportBusyId(vpnId);
    setExportError(null);
    try {
      const res = await onExportVpn(vpnId);
      setExportPreview(res);
      if (!openModalOnly) {
        triggerDownload(res);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Exporteren mislukt.');
    } finally {
      setExportBusyId(null);
    }
  };

  const statusBadge = (vpn: VpnItem) => {
    const st = (vpn.state || '').toLowerCase();
    if (vpn.enabled) {
      return <Badge tone="emerald">{isServer(vpn.kind) ? 'Actief (Running)' : 'Verbonden'}</Badge>;
    }
    if (st === 'error' || st.includes('err')) {
      return <Badge tone="rose">Verbindingsfout</Badge>;
    }
    return <Badge tone="neutral">Uitgeschakeld</Badge>;
  };

  const protocolLabel = (vpn: VpnItem) => {
    if (vpn.kind.startsWith('wireguard')) return 'WireGuard';
    return vpn.protocol ? `OpenVPN (${vpn.protocol.toUpperCase()})` : 'OpenVPN';
  };

  const routingLabel = (mode: string | null) => {
    if (mode === 'all') return 'Alle internetverkeer';
    if (mode === 'none') return 'Handmatig';
    return 'VPN Director';
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">VPN Tunnels</h2>
          <p className="text-xs text-slate-400">
            Duidelijk onderscheid tussen inkomende VPN Servers (buitenshuis toegang) en uitgaande VPN Clients.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setShowUnconfigured((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              {showUnconfigured ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>
                {showUnconfigured
                  ? 'Verberg lege slots'
                  : `Toon lege slots (${hiddenCount})`}
              </span>
            </button>
          )}
          <button
            type="button"
            disabled={!sshReady}
            onClick={() => openCreateModal('server')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
            title={!sshReady ? 'Vereist actieve SSH-koppeling' : undefined}
          >
            <Plus className="h-3.5 w-3.5" />
            Nieuwe Server
          </button>
          <button
            type="button"
            disabled={!sshReady}
            onClick={() => openCreateModal('client')}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
            title={!sshReady ? 'Vereist actieve SSH-koppeling' : undefined}
          >
            <Plus className="h-3.5 w-3.5" />
            Nieuwe Client
          </button>
        </div>
      </div>

      {!sshReady && (
        <Card className="border-amber-500/30 bg-amber-500/5 p-3.5">
          <div className="flex items-center gap-2 text-xs text-amber-200">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              Aanpassen, toevoegen en <code>.ovpn</code>-export werken via SSH. Controleer links onderin je SSH-status (of klik op <strong>Nieuwe sleutel vertrouwen</strong> indien nodig).
            </span>
          </div>
        </Card>
      )}

      {exportError && (
        <Card className="border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {exportError}
        </Card>
      )}

      {/* SECTION 1: VPN SERVERS (INCOMING) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              VPN Servers — Inkomende Toegang Thuisnetwerk
            </h3>
          </div>
          <Badge tone={visibleServers.some((s) => s.enabled) ? 'emerald' : 'neutral'}>
            {visibleServers.filter((s) => s.enabled).length} / {visibleServers.length} actief
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {visibleServers.map((vpn) => (
            <Card
              key={vpn.id}
              className={`p-5 ${
                vpn.enabled ? 'border-emerald-500/30' : 'border-slate-800/80'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
                      vpn.enabled
                        ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400'
                        : 'border-slate-800 bg-slate-900 text-slate-500'
                    }`}
                  >
                    {vpn.enabled ? (
                      <ShieldCheck className="h-5 w-5" />
                    ) : (
                      <Server className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-semibold text-white">{vpn.name}</h4>
                      <Badge tone="emerald">Server · Inkomend</Badge>
                      {statusBadge(vpn)}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {protocolLabel(vpn)}
                      {vpn.description ? ` · ${vpn.description}` : ''}
                    </div>
                  </div>
                </div>

                <ToggleSwitch
                  checked={vpn.enabled}
                  disabled={busyKey === `vpn-${vpn.id}`}
                  onChange={(next) => onToggleVpn(vpn.id, next)}
                  label={vpn.name}
                />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[10px] text-slate-500">Poort / Protocol</div>
                  <div className="mt-0.5 font-medium tabular-nums text-slate-200">
                    {vpn.remote || (vpn.port ? `:${vpn.port}` : 'Standaard')}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Tunnel Subnet</div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-200">
                    {vpn.subnet || vpn.ip || '10.8.0.0'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Gebruikers</div>
                  <div className="mt-0.5 truncate text-slate-200">
                    {vpn.server_users.length > 0 ? vpn.server_users.join(', ') : 'Certificaat'}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!sshReady || exportBusyId === vpn.id}
                    onClick={() => handleExport(vpn.id, false)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {exportBusyId === vpn.id
                      ? 'Ophalen...'
                      : vpn.kind === 'wireguard_server'
                        ? 'Download .conf'
                        : 'Download .ovpn'}
                  </button>
                  {vpn.kind === 'openvpn_server' && (
                    <button
                      type="button"
                      disabled={!sshReady}
                      onClick={() => {
                        setNewVpnUser('');
                        setNewVpnPass('');
                        setUsersModalVpnId(vpn.id);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-40"
                    >
                      <Users className="h-3.5 w-3.5" />
                      Gebruikers ({vpn.server_users.length})
                    </button>
                  )}
                  {vpn.kind === 'wireguard_server' && (
                    <button
                      type="button"
                      disabled={!sshReady || exportBusyId === vpn.id}
                      onClick={() => handleExport(vpn.id, true)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/40 disabled:opacity-40"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      QR-code
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!sshReady}
                    onClick={() => openEditModal(vpn)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/40 disabled:opacity-40"
                  >
                    <Pencil className="h-3 w-3" />
                    Aanpassen
                  </button>
                  {vpn.configured && (
                    <button
                      type="button"
                      disabled={!sshReady || busyKey === `vpn-del-${vpn.id}`}
                      onClick={() => onDeleteVpn(vpn.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-40"
                      title="Server uitschakelen"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </Card>
          ))}

          {visibleServers.length === 0 && (
            <Card className="flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center lg:col-span-2">
              <div className="text-xs text-slate-400">
                Geen VPN Servers geconfigureerd. Maak een OpenVPN- of WireGuard-server aan om buitenshuis veilig bij je thuisnetwerk te kunnen.
              </div>
              <button
                type="button"
                disabled={!sshReady}
                onClick={() => openCreateModal('server')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> Server instellen
              </button>
            </Card>
          )}
        </div>
      </div>

      {/* SECTION 2: VPN CLIENTS (OUTGOING) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UploadCloud className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              VPN Clients — Uitgaand Verkeer via VPN
            </h3>
          </div>
          <Badge tone={visibleClients.some((c) => c.enabled) ? 'sky' : 'neutral'}>
            {visibleClients.filter((c) => c.enabled).length} / {visibleClients.length} actief
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {visibleClients.map((vpn) => (
            <Card
              key={vpn.id}
              className={`p-5 ${
                vpn.enabled ? 'border-sky-500/30' : 'border-slate-800/80'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
                      vpn.enabled
                        ? 'border-sky-500/30 bg-sky-500/15 text-sky-400'
                        : 'border-slate-800 bg-slate-900 text-slate-500'
                    }`}
                  >
                    <Shield className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-semibold text-white">{vpn.name}</h4>
                      <Badge tone="sky">Client · Uitgaand</Badge>
                      {statusBadge(vpn)}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {protocolLabel(vpn)}
                      {vpn.routing_mode ? ` · ${routingLabel(vpn.routing_mode)}` : ''}
                    </div>
                  </div>
                </div>

                <ToggleSwitch
                  checked={vpn.enabled}
                  disabled={busyKey === `vpn-${vpn.id}`}
                  onChange={(next) => onToggleVpn(vpn.id, next)}
                  label={vpn.name}
                />
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs text-slate-400">
                <span className="tabular-nums">
                  Endpoint: <strong className="text-slate-200">{vpn.remote || '—'}</strong>
                </span>
                <span className="tabular-nums">
                  Tunnel IP: <strong className="text-slate-200">{vpn.ip || '—'}</strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!sshReady}
                    onClick={() => openEditModal(vpn)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-sky-500/40 disabled:opacity-40"
                  >
                    <Pencil className="h-3 w-3" />
                    Aanpassen
                  </button>
                  {vpn.configured && (
                    <button
                      type="button"
                      disabled={!sshReady || busyKey === `vpn-del-${vpn.id}`}
                      onClick={() => onDeleteVpn(vpn.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-40"
                      title="Client-configuratie verwijderen"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </Card>
          ))}

          {visibleClients.length === 0 && (
            <Card className="flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center lg:col-span-2">
              <div className="text-xs text-slate-400">
                Geen actieve VPN Clients geconfigureerd. Voeg een NordVPN, ProtonVPN, Surfshark of eigen <code>.ovpn</code> / WireGuard <code>.conf</code> tunnel toe.
              </div>
              <button
                type="button"
                disabled={!sshReady}
                onClick={() => openCreateModal('client')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> Client toevoegen
              </button>
            </Card>
          )}
        </div>
      </div>

      {/* SECTION 3: MERLIN VPN DIRECTOR */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">
              Asuswrt-Merlin VPN Director
            </h3>
          </div>
          <Badge tone={ssh.connected ? 'emerald' : 'neutral'}>
            {ssh.connected ? 'Via LAN-only SSH' : 'SSH vereist'}
          </Badge>
        </div>

        {ssh.vpn_director_rules.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-4">Omschrijving</th>
                  <th className="py-2 pr-4">Lokaal IP</th>
                  <th className="py-2 pr-4">Bestemming</th>
                  <th className="py-2 pr-4">Interface</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {ssh.vpn_director_rules.map((r, idx) => (
                  <tr key={`${r.local_ip}-${idx}`}>
                    <td className="py-2.5 pr-4 font-medium text-slate-200">{r.description}</td>
                    <td className="py-2.5 pr-4 tabular-nums text-slate-300">{r.local_ip}</td>
                    <td className="py-2.5 pr-4 tabular-nums text-slate-400">{r.remote_ip || '*'}</td>
                    <td className="py-2.5 pr-4">
                      <Badge tone={r.iface === 'WAN' ? 'neutral' : 'sky'}>{r.iface}</Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <Badge tone={r.enabled ? 'emerald' : 'neutral'}>
                        {r.enabled ? 'Actief' : 'Uit'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            {ssh.enabled
              ? 'Geen VPN Director-regels gevonden op /jffs/openvpn/vpndirector_rulelist.'
              : 'Schakel optioneel LAN-only SSH in bij de Home Assistant App-instellingen om VPN Director-regels te tonen.'}
          </p>
        )}
      </Card>

      {/* MODAL 1: ADD / EDIT VPN CLIENT OR SERVER */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-[#0C1018] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  {modalMode === 'create' ? 'Nieuwe VPN instellen' : 'VPN aanpassen'}
                </h3>
                <p className="text-xs text-slate-400">
                  {isServer(form.kind)
                    ? 'Inkomende VPN Server op je ASUS router'
                    : 'Uitgaande VPN Client verbinding'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              {modalMode === 'create' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-slate-400">Type</label>
                    <select
                      value={form.kind}
                      onChange={(e) => {
                        const k = e.target.value as VpnItem['kind'];
                        const u = findNextFreeUnit(k);
                        setForm((prev) => ({
                          ...prev,
                          kind: k,
                          unit: u,
                          port: k.includes('wireguard') ? 51820 : 1194,
                          protocol: k.includes('wireguard') ? 'wireguard' : 'udp',
                        }));
                      }}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                    >
                      {isServer(form.kind) ? (
                        <>
                          <option value="openvpn_server">OpenVPN Server</option>
                          <option value="wireguard_server">WireGuard Server</option>
                        </>
                      ) : (
                        <>
                          <option value="openvpn_client">OpenVPN Client</option>
                          <option value="wireguard_client">WireGuard Client</option>
                        </>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Router Slot</label>
                    <select
                      value={form.unit || 1}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, unit: Number(e.target.value) }))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                    >
                      {Array.from(
                        {
                          length:
                            form.kind === 'openvpn_server'
                              ? 2
                              : form.kind === 'wireguard_server'
                                ? 1
                                : 5,
                        },
                        (_, idx) => idx + 1
                      ).map((u) => (
                        <option key={u} value={u}>
                          Slot {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {!isServer(form.kind) && (
                <>
                  <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-medium text-sky-300">
                        <FileUp className="h-3.5 w-3.5" />
                        Snel importeren ({form.kind === 'wireguard_client' ? '.conf' : '.ovpn'})
                      </span>
                      <label className="cursor-pointer rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25">
                        Bestand kiezen
                        <input
                          type="file"
                          accept=".ovpn,.conf,.txt"
                          className="hidden"
                          onChange={(e) => handleFileUpload(e.target.files?.[0])}
                        />
                      </label>
                    </div>
                    <textarea
                      rows={3}
                      value={form.raw_config}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, raw_config: e.target.value }))
                      }
                      placeholder={
                        form.kind === 'wireguard_client'
                          ? 'Plak hier optioneel je WireGuard .conf (PrivateKey, PublicKey, Endpoint...)'
                          : 'Plak hier optioneel je .ovpn bestand (<ca>, remote, proto...)'
                      }
                      className="w-full rounded-xl border border-slate-800 bg-slate-950/90 p-2 font-mono text-[11px] text-slate-200 placeholder:text-slate-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-slate-400">Naam / Omschrijving</label>
                      <input
                        type="text"
                        value={form.description}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, description: e.target.value }))
                        }
                        placeholder="bijv. ProtonVPN NL"
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-slate-400">
                        Server adres (optioneel bij import)
                      </label>
                      <input
                        type="text"
                        value={form.remote}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, remote: e.target.value }))
                        }
                        placeholder="vpn.provider.com"
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-slate-400">Poort</label>
                      <input
                        type="number"
                        value={form.port ?? 1194}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, port: Number(e.target.value) || 1194 }))
                        }
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-slate-400">Routering</label>
                      <select
                        value={form.routing_mode}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, routing_mode: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                      >
                        <option value="vpndirector">VPN Director (per apparaat)</option>
                        <option value="all">Al het internetverkeer</option>
                        <option value="none">Uit / handmatig</option>
                      </select>
                    </div>
                    {form.kind === 'openvpn_client' && (
                      <>
                        <div>
                          <label className="mb-1 block text-slate-400">Gebruikersnaam</label>
                          <input
                            type="text"
                            autoComplete="off"
                            value={form.username}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, username: e.target.value }))
                            }
                            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-slate-400">
                            Wachtwoord {modalMode === 'edit' ? '(leeg = behouden)' : ''}
                          </label>
                          <input
                            type="password"
                            autoComplete="new-password"
                            value={form.password}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, password: e.target.value }))
                            }
                            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </>
              )}

              {isServer(form.kind) && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-slate-400">Poort</label>
                    <input
                      type="number"
                      value={form.port ?? 1194}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, port: Number(e.target.value) || 1194 }))
                      }
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                    />
                  </div>
                  {form.kind === 'openvpn_server' && (
                    <>
                      <div>
                        <label className="mb-1 block text-slate-400">Protocol</label>
                        <select
                          value={form.protocol}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, protocol: e.target.value }))
                          }
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                        >
                          <option value="udp">UDP (aanbevolen)</option>
                          <option value="tcp">TCP</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-slate-400">Tunnel Subnet</label>
                        <input
                          type="text"
                          value={form.subnet}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, subnet: e.target.value }))
                          }
                          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-slate-400">
                          VPN-gebruikers
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const targetId = form.id || `ovpns_${form.unit || 1}`;
                            setModalOpen(false);
                            setNewVpnUser('');
                            setNewVpnPass('');
                            setUsersModalVpnId(targetId);
                          }}
                          className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/25"
                        >
                          <Users className="h-3.5 w-3.5" />
                          Meerdere gebruikers beheren
                        </button>
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 sm:col-span-2">
                    <span className="text-slate-300">LAN-apparaten bereikbaar maken voor VPN-clients</span>
                    <ToggleSwitch
                      checked={form.push_lan}
                      onChange={(next) => setForm((prev) => ({ ...prev, push_lan: next }))}
                      label="Push LAN"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2">
                <span className="text-slate-300">Direct inschakelen na opslaan</span>
                <ToggleSwitch
                  checked={form.enabled}
                  onChange={(next) => setForm((prev) => ({ ...prev, enabled: next }))}
                  label="Inschakelen"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="cursor-pointer rounded-xl border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:text-white"
                >
                  Annuleren
                </button>
                <button
                  type="button"
                  disabled={busyKey === 'vpn-save'}
                  onClick={async () => {
                    await onSaveVpn(form);
                    setModalOpen(false);
                  }}
                  className="cursor-pointer rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
                >
                  {busyKey === 'vpn-save' ? 'Opslaan...' : 'Opslaan & Toepassen'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: EXPORTED .OVPN / .CONF + QR CODE */}
      {exportPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setExportPreview(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-[#0C1018] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white">{exportPreview.filename}</h3>
                <p className="text-xs text-slate-400">
                  Clientconfiguratie gereed — je kunt dit bestand importeren in je OpenVPN- of WireGuard-app.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportPreview(null)}
                className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {exportPreview.format === 'conf' && (
              <div className="mb-4 flex justify-center rounded-xl bg-white p-4">
                <QRCodeSVG value={exportPreview.content} size={200} />
              </div>
            )}

            <pre className="max-h-56 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
              {exportPreview.content}
            </pre>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(exportPreview.content);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200 hover:text-white"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? 'Gekopieerd!' : 'Kopieer tekst'}
              </button>
              <button
                type="button"
                onClick={() => triggerDownload(exportPreview)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-400"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                Opnieuw downloaden
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: OPENVPN SERVER USERS MANAGER */}
      {usersModalVpn && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setUsersModalVpnId(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-800 bg-[#0C1018] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                  <Users className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Gebruikers · {usersModalVpn.name}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Voeg 1 of meerdere VPN-accounts toe of verwijder ze
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUsersModalVpnId(null)}
                className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 text-[11px] text-slate-300">
                Elke gebruiker gebruikt hetzelfde <strong className="text-white">.ovpn</strong>-bestand
                (via <em>Download .ovpn</em>) en logt bij het verbinden in met zijn of haar eigen
                gebruikersnaam &amp; wachtwoord.
              </div>

              {/* Existing users */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Huidige gebruikers ({usersModalVpn.server_users.length})
                </div>
                {usersModalVpn.server_users.length > 0 ? (
                  <div className="space-y-1.5">
                    {usersModalVpn.server_users.map((uname) => (
                      <div
                        key={uname}
                        className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2"
                      >
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-emerald-400" />
                          <span className="font-medium text-white">{uname}</span>
                        </div>
                        <button
                          type="button"
                          disabled={busyKey === `vpn-user-del-${uname}`}
                          onClick={() => onDeleteVpnUser(usersModalVpn.id, uname)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
                        >
                          <Trash2 className="h-3 w-3" />
                          Verwijder
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-3 text-slate-400">
                    Nog geen extra gebruikers ingesteld (standaard alleen certificaat of router-admin).
                  </div>
                )}
              </div>

              {/* Add user form */}
              <div className="space-y-2.5 border-t border-slate-800/80 pt-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Gebruiker toevoegen
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    name="vpn_new_username"
                    autoComplete="off"
                    value={newVpnUser}
                    onChange={(e) => setNewVpnUser(e.target.value)}
                    placeholder="Gebruikersnaam (bijv. telefoon)"
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white placeholder:text-slate-500"
                  />
                  <input
                    type="password"
                    name="vpn_new_password"
                    autoComplete="new-password"
                    value={newVpnPass}
                    onChange={(e) => setNewVpnPass(e.target.value)}
                    placeholder="Wachtwoord"
                    className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white placeholder:text-slate-500"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setUsersModalVpnId(null)}
                    className="cursor-pointer rounded-xl border border-slate-700 px-3 py-2 text-slate-300 hover:text-white"
                  >
                    Sluiten
                  </button>
                  <button
                    type="button"
                    disabled={
                      !newVpnUser.trim() ||
                      !newVpnPass.trim() ||
                      busyKey === 'vpn-user-add'
                    }
                    onClick={async () => {
                      const u = newVpnUser.trim();
                      const p = newVpnPass;
                      await onAddVpnUser(usersModalVpn.id, u, p);
                      setNewVpnUser('');
                      setNewVpnPass('');
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-semibold text-white hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {busyKey === 'vpn-user-add' ? 'Toevoegen...' : 'Toevoegen'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
