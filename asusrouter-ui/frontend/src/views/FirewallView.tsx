import { useEffect, useState } from 'react';
import { Check, Network, Pencil, Plus, Save, Shield, Trash2, X } from 'lucide-react';
import { Badge, Card, ToggleSwitch } from '../components/UiPrimitives';
import type { PortForwardRule, RouterSnapshot } from '../types';

export function FirewallView({
  snapshot,
  busyKey,
  onAddPortForward,
  onEditPortForward,
  onDeletePortForward,
  onSaveSecurity,
}: {
  snapshot: RouterSnapshot;
  busyKey: string | null;
  onAddPortForward: (payload: {
    name: string;
    protocol: 'TCP' | 'UDP' | 'BOTH';
    external_port: string;
    internal_ip: string;
    internal_port: string;
  }) => void;
  onEditPortForward: (payload: {
    index: number;
    name: string;
    protocol: 'TCP' | 'UDP' | 'BOTH';
    external_port: string;
    internal_ip: string;
    internal_port: string;
  }) => void;
  onDeletePortForward: (index: number) => void;
  onSaveSecurity: (payload: {
    firewall_enabled: boolean;
    dos_protection: boolean;
    wan_ping_respond: boolean;
    upnp_enabled: boolean;
    wan_web_access: boolean;
    port_forwarding_enabled: boolean;
  }) => void;
}) {
  const { settings, port_forwards, connection, clients } = snapshot;
  const sshReady = settings.loaded_via_ssh || connection.mode === 'demo';
  const [secForm, setSecForm] = useState(settings.security);

  const [pfName, setPfName] = useState('');
  const [pfProto, setPfProto] = useState<'TCP' | 'UDP' | 'BOTH'>('TCP');
  const [pfExt, setPfExt] = useState('');
  const [pfIp, setPfIp] = useState('');
  const [pfInt, setPfInt] = useState('');

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editRule, setEditRule] = useState<{
    name: string;
    protocol: 'TCP' | 'UDP' | 'BOTH';
    external_port: string;
    internal_ip: string;
    internal_port: string;
  }>({
    name: '',
    protocol: 'TCP',
    external_port: '',
    internal_ip: '',
    internal_port: '',
  });

  const secSig = JSON.stringify(settings.security);
  useEffect(() => {
    setSecForm(settings.security);
  }, [secSig]);

  const startEdit = (idx: number, pf: PortForwardRule) => {
    const p = pf.protocol.toUpperCase();
    const proto: 'TCP' | 'UDP' | 'BOTH' =
      p === 'UDP' ? 'UDP' : p === 'BOTH' || p === 'TCP/UDP' ? 'BOTH' : 'TCP';
    setEditingIndex(idx);
    setEditRule({
      name: pf.name,
      protocol: proto,
      external_port: pf.external_port,
      internal_ip: pf.internal_ip,
      internal_port: pf.internal_port,
    });
  };

  const lanClients = clients.filter((c) => c.ip && c.ip !== '—');

  return (
    <div className="space-y-6">
      {!sshReady && (
        <Card className="border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <strong>LAN-only SSH vereist:</strong> Schakel in de Home Assistant App-configuratie{' '}
          <code>ssh_enabled</code> in om Port Forwarding-regels en Firewall-instellingen direct aan
          te passen en op te slaan.
        </Card>
      )}

      {/* Port Forwarding (Virtual Server) */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-amber-400" />
            <h2 className="text-base font-semibold text-white">
              Port Forwarding / Virtual Server ({port_forwards.length})
            </h2>
            <Badge tone={secForm.port_forwarding_enabled ? 'emerald' : 'neutral'}>
              {secForm.port_forwarding_enabled ? 'Actief' : 'Uitgeschakeld'}
            </Badge>
          </div>
          <span className="text-xs text-slate-400">
            Voeg regels toe of klik op bewerken om bestaande poorten aan te passen
          </span>
        </div>

        {/* Add Form */}
        <div className="mb-5 rounded-xl border border-slate-800 bg-slate-900/50 p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>Nieuwe regel toevoegen</span>
            {lanClients.length > 0 && (
              <select
                disabled={!sshReady}
                value=""
                onChange={(e) => {
                  if (e.target.value) setPfIp(e.target.value);
                }}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200"
              >
                <option value="">Kies doelapparaat (optioneel)...</option>
                {lanClients.map((c) => (
                  <option key={c.mac} value={c.ip}>
                    {c.name} ({c.ip})
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
            <input
              type="text"
              disabled={!sshReady}
              placeholder="Naam (bijv. Plex)"
              value={pfName}
              onChange={(e) => setPfName(e.target.value)}
              className="rounded-xl border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-white placeholder:text-slate-500"
            />
            <select
              disabled={!sshReady}
              value={pfProto}
              onChange={(e) => setPfProto(e.target.value as 'TCP' | 'UDP' | 'BOTH')}
              className="rounded-xl border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-white"
            >
              <option value="TCP">TCP</option>
              <option value="UDP">UDP</option>
              <option value="BOTH">TCP + UDP</option>
            </select>
            <input
              type="text"
              disabled={!sshReady}
              placeholder="Externe poort"
              value={pfExt}
              onChange={(e) => setPfExt(e.target.value)}
              className="rounded-xl border border-slate-800 bg-[#0B0F17] px-3 py-2 tabular-nums text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              disabled={!sshReady}
              placeholder="Intern IP (192.168.50.x)"
              value={pfIp}
              onChange={(e) => setPfIp(e.target.value)}
              className="rounded-xl border border-slate-800 bg-[#0B0F17] px-3 py-2 tabular-nums text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              disabled={!sshReady}
              placeholder="Interne poort"
              value={pfInt}
              onChange={(e) => setPfInt(e.target.value)}
              className="rounded-xl border border-slate-800 bg-[#0B0F17] px-3 py-2 tabular-nums text-xs text-white placeholder:text-slate-500"
            />
            <button
              type="button"
              disabled={!sshReady || !pfName || !pfExt || !pfIp || !pfInt || busyKey === 'pf-add'}
              onClick={() => {
                onAddPortForward({
                  name: pfName,
                  protocol: pfProto,
                  external_port: pfExt,
                  internal_ip: pfIp,
                  internal_port: pfInt,
                });
                setPfName('');
                setPfExt('');
                setPfIp('');
                setPfInt('');
              }}
              className="cursor-pointer inline-flex items-center justify-center gap-1 rounded-xl bg-sky-500 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" /> Toevoegen
            </button>
          </div>
        </div>

        {/* Rules List */}
        <div className="divide-y divide-slate-800/70 text-xs">
          {port_forwards.map((pf, idx) => {
            const isEditing = editingIndex === idx;
            if (isEditing) {
              return (
                <div key={`edit-${idx}`} className="grid grid-cols-2 gap-2 py-3 sm:grid-cols-6">
                  <input
                    type="text"
                    value={editRule.name}
                    onChange={(e) => setEditRule({ ...editRule, name: e.target.value })}
                    className="rounded-xl border border-sky-500/50 bg-slate-900 px-3 py-1.5 text-xs text-white"
                    placeholder="Naam"
                  />
                  <select
                    value={editRule.protocol}
                    onChange={(e) =>
                      setEditRule({ ...editRule, protocol: e.target.value as 'TCP' | 'UDP' | 'BOTH' })
                    }
                    className="rounded-xl border border-sky-500/50 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  >
                    <option value="TCP">TCP</option>
                    <option value="UDP">UDP</option>
                    <option value="BOTH">TCP + UDP</option>
                  </select>
                  <input
                    type="text"
                    value={editRule.external_port}
                    onChange={(e) => setEditRule({ ...editRule, external_port: e.target.value })}
                    className="rounded-xl border border-sky-500/50 bg-slate-900 px-3 py-1.5 tabular-nums text-xs text-white"
                    placeholder="Ext. poort"
                  />
                  <input
                    type="text"
                    value={editRule.internal_ip}
                    onChange={(e) => setEditRule({ ...editRule, internal_ip: e.target.value })}
                    className="rounded-xl border border-sky-500/50 bg-slate-900 px-3 py-1.5 tabular-nums text-xs text-white"
                    placeholder="Intern IP"
                  />
                  <input
                    type="text"
                    value={editRule.internal_port}
                    onChange={(e) => setEditRule({ ...editRule, internal_port: e.target.value })}
                    className="rounded-xl border border-sky-500/50 bg-slate-900 px-3 py-1.5 tabular-nums text-xs text-white"
                    placeholder="Int. poort"
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={
                        !sshReady ||
                        !editRule.name ||
                        !editRule.external_port ||
                        !editRule.internal_ip ||
                        !editRule.internal_port
                      }
                      onClick={() => {
                        onEditPortForward({ index: idx, ...editRule });
                        setEditingIndex(null);
                      }}
                      className="cursor-pointer inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-400 disabled:opacity-40"
                    >
                      <Check className="h-3.5 w-3.5" /> Opslaan
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingIndex(null)}
                      className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div key={`${pf.name}-${idx}`} className="flex items-center justify-between py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-white">{pf.name}</span>
                  <Badge tone="neutral">{pf.protocol}</Badge>
                  <span className="tabular-nums text-slate-300">
                    WAN:{pf.external_port} → <strong className="text-sky-300">{pf.internal_ip}</strong>:
                    {pf.internal_port}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={!sshReady}
                    onClick={() => startEdit(idx, pf)}
                    title="Regel bewerken"
                    className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-sky-500/15 hover:text-sky-300 disabled:opacity-40"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!sshReady}
                    onClick={() => onDeletePortForward(idx)}
                    title="Regel verwijderen"
                    className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
          {port_forwards.length === 0 && (
            <div className="py-3 text-slate-500">Geen port-forwarding regels actief.</div>
          )}
        </div>
      </Card>

      {/* Firewall & Security Toggles */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-rose-400" />
            <h3 className="text-sm font-semibold text-white">Firewall & Beveiliging</h3>
          </div>
          <button
            type="button"
            disabled={!sshReady || busyKey === 'security'}
            onClick={() => onSaveSecurity(secForm)}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            Beveiliging Opslaan
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {[
            { key: 'firewall_enabled' as const, label: 'SPI Firewall', desc: 'Standaard router-firewall' },
            { key: 'dos_protection' as const, label: 'DoS Bescherming', desc: 'Blokkeer flood-aanvallen' },
            { key: 'wan_ping_respond' as const, label: 'Reageer op WAN Ping', desc: 'Uit is veiliger (stealth)' },
            { key: 'upnp_enabled' as const, label: 'UPnP inschakelen', desc: 'Automatisch poorten openen' },
            { key: 'wan_web_access' as const, label: 'WebUI vanaf WAN', desc: 'Zet bij voorkeur altijd UIT' },
            { key: 'port_forwarding_enabled' as const, label: 'Port Forwarding actief', desc: 'Hoofdschakelaar Virtual Server' },
          ].map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5"
            >
              <div>
                <div className="text-xs font-medium text-white">{item.label}</div>
                <div className="text-[11px] text-slate-400">{item.desc}</div>
              </div>
              <ToggleSwitch
                checked={secForm[item.key]}
                disabled={!sshReady}
                onChange={(v) => setSecForm({ ...secForm, [item.key]: v })}
              />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
