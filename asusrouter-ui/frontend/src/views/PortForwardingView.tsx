import { useState } from 'react';
import { ArrowRightLeft, Check, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import { Badge, Card } from '../components/UiPrimitives';
import type { PortForwardRule, RouterSnapshot } from '../types';

export function PortForwardingView({
  snapshot,
  busyKey,
  onAddPortForward,
  onEditPortForward,
  onDeletePortForward,
  onToggleMaster,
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
  onToggleMaster: (enabled: boolean) => void;
}) {
  const { settings, port_forwards, connection, clients } = snapshot;
  const sshReady = settings.loaded_via_ssh || connection.mode === 'demo';
  const masterEnabled = settings.security.port_forwarding_enabled;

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

  const startEdit = (idx: number, pf: PortForwardRule) => {
    const p = pf.protocol.toUpperCase();
    const proto: 'TCP' | 'UDP' | 'BOTH' =
      p === 'UDP' ? 'UDP' : p === 'BOTH' || p === 'TCP/UDP' ? 'BOTH' : 'TCP';
    setEditingIndex(idx);
    setEditRule({
      name: pf.name,
      protocol: proto,
      external_port: pf.external_port === '—' ? '' : pf.external_port,
      internal_ip: pf.internal_ip === '—' ? '' : pf.internal_ip,
      internal_port: pf.internal_port === '—' ? pf.external_port : pf.internal_port,
    });
  };

  const lanClients = clients.filter((c) => c.ip && c.ip !== '—');

  return (
    <div className="space-y-6">
      {!sshReady && (
        <Card className="border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <strong>LAN-only SSH vereist:</strong> Schakel in de Home Assistant App-configuratie{' '}
          <code>ssh_enabled</code> in om Port Forwarding regels direct toe te voegen, te bewerken
          of te verwijderen.
        </Card>
      )}

      {/* Header & Master Switch */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/15 text-amber-400">
              <ArrowRightLeft className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-white">
                  Port Forwarding (Virtual Server)
                </h2>
                <Badge tone={masterEnabled ? 'emerald' : 'neutral'}>
                  {masterEnabled ? 'Ingeschakeld' : 'Uitgeschakeld'}
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                Beheer inkomende WAN-poorten en stuur verkeer door naar een lokaal apparaat.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!sshReady || busyKey === 'security'}
            onClick={() => onToggleMaster(!masterEnabled)}
            className={`cursor-pointer inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition disabled:opacity-40 ${
              masterEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-sky-500/40'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            {masterEnabled ? 'Port Forwarding Uitzetten' : 'Port Forwarding Aanzetten'}
          </button>
        </div>
      </Card>

      {/* Add New Rule */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Nieuwe Port Forwarding Regel</h3>
          {lanClients.length > 0 && (
            <select
              disabled={!sshReady}
              value=""
              onChange={(e) => {
                if (e.target.value) setPfIp(e.target.value);
              }}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200"
            >
              <option value="">Kies apparaat uit netwerk...</option>
              {lanClients.map((c) => (
                <option key={c.mac} value={c.ip}>
                  {c.name} ({c.ip})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6 text-xs">
          <input
            type="text"
            disabled={!sshReady}
            placeholder="Naam (bijv. Home Assistant)"
            value={pfName}
            onChange={(e) => setPfName(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-white placeholder:text-slate-500"
          />
          <select
            disabled={!sshReady}
            value={pfProto}
            onChange={(e) => setPfProto(e.target.value as 'TCP' | 'UDP' | 'BOTH')}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-white"
          >
            <option value="TCP">TCP</option>
            <option value="UDP">UDP</option>
            <option value="BOTH">TCP + UDP</option>
          </select>
          <input
            type="text"
            disabled={!sshReady}
            placeholder="Externe poort (bijv. 8123)"
            value={pfExt}
            onChange={(e) => setPfExt(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            disabled={!sshReady}
            placeholder="Intern IP (192.168.50.x)"
            value={pfIp}
            onChange={(e) => setPfIp(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            disabled={!sshReady}
            placeholder="Interne poort (optioneel)"
            value={pfInt}
            onChange={(e) => setPfInt(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-white placeholder:text-slate-500"
          />
          <button
            type="button"
            disabled={!sshReady || !pfName.trim() || !pfExt.trim() || !pfIp.trim() || busyKey === 'pf-add'}
            onClick={() => {
              onAddPortForward({
                name: pfName.trim(),
                protocol: pfProto,
                external_port: pfExt.trim(),
                internal_ip: pfIp.trim(),
                internal_port: pfInt.trim() || pfExt.trim(),
              });
              setPfName('');
              setPfExt('');
              setPfIp('');
              setPfInt('');
            }}
            className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> Toevoegen
          </button>
        </div>
      </Card>

      {/* Active Rules Table */}
      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">
            Ingestelde Regels ({port_forwards.length})
          </h3>
          <span className="text-[11px] text-slate-400">
            Klik op <strong>Bewerken</strong> om poort, IP of protocol aan te passen
          </span>
        </div>

        <div className="divide-y divide-slate-800/70 text-xs">
          {port_forwards.map((pf, idx) => {
            const isEditing = editingIndex === idx;
            if (isEditing) {
              return (
                <div
                  key={`edit-${idx}`}
                  className="space-y-2.5 rounded-xl border border-sky-500/40 bg-sky-500/5 p-3 my-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-sky-300 font-semibold">
                    <span>Regel #{idx + 1} bewerken: {pf.name}</span>
                    {lanClients.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) setEditRule({ ...editRule, internal_ip: e.target.value });
                        }}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
                      >
                        <option value="">Kies apparaat...</option>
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
                      value={editRule.name}
                      onChange={(e) => setEditRule({ ...editRule, name: e.target.value })}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                      placeholder="Naam"
                    />
                    <select
                      value={editRule.protocol}
                      onChange={(e) =>
                        setEditRule({
                          ...editRule,
                          protocol: e.target.value as 'TCP' | 'UDP' | 'BOTH',
                        })
                      }
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    >
                      <option value="TCP">TCP</option>
                      <option value="UDP">UDP</option>
                      <option value="BOTH">TCP + UDP</option>
                    </select>
                    <input
                      type="text"
                      value={editRule.external_port}
                      onChange={(e) => setEditRule({ ...editRule, external_port: e.target.value })}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 tabular-nums text-xs text-white"
                      placeholder="Externe poort"
                    />
                    <input
                      type="text"
                      value={editRule.internal_ip}
                      onChange={(e) => setEditRule({ ...editRule, internal_ip: e.target.value })}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 tabular-nums text-xs text-white"
                      placeholder="Intern IP"
                    />
                    <input
                      type="text"
                      value={editRule.internal_port}
                      onChange={(e) => setEditRule({ ...editRule, internal_port: e.target.value })}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 tabular-nums text-xs text-white"
                      placeholder="Interne poort"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={
                          !sshReady ||
                          !editRule.name.trim() ||
                          !editRule.external_port.trim() ||
                          !editRule.internal_ip.trim() ||
                          busyKey === `pf-edit-${idx}`
                        }
                        onClick={() => {
                          onEditPortForward({
                            index: idx,
                            name: editRule.name.trim(),
                            protocol: editRule.protocol,
                            external_port: editRule.external_port.trim(),
                            internal_ip: editRule.internal_ip.trim(),
                            internal_port: editRule.internal_port.trim() || editRule.external_port.trim(),
                          });
                          setEditingIndex(null);
                        }}
                        className="cursor-pointer inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-400 disabled:opacity-40"
                      >
                        <Check className="h-3.5 w-3.5" /> Opslaan
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingIndex(null)}
                        className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800 p-2 text-slate-300 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={`${pf.name}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-white">{pf.name}</span>
                  <Badge tone="neutral">{pf.protocol}</Badge>
                  <span className="tabular-nums text-slate-300">
                    WAN:{pf.external_port} → <strong className="text-sky-300">{pf.internal_ip}</strong>:
                    {pf.internal_port}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!sshReady}
                    onClick={() => startEdit(idx, pf)}
                    className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-300 disabled:opacity-40"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Bewerken
                  </button>
                  <button
                    type="button"
                    disabled={!sshReady}
                    onClick={() => onDeletePortForward(idx)}
                    title="Regel verwijderen"
                    className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
          {port_forwards.length === 0 && (
            <div className="py-4 text-center text-slate-500">
              Nog geen port-forwarding regels ingesteld.
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
