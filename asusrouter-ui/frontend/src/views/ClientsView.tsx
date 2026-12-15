import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Cable,
  ChevronRight,
  Laptop,
  Power,
  Search,
  Smartphone,
  Tv,
  Wifi,
} from 'lucide-react';
import { Badge, Card, SignalBars } from '../components/UiPrimitives';
import type { ClientDevice } from '../types';

export type ClientFilterType = 'all' | 'online' | 'wired' | '5GHz' | '2.4GHz' | 'guest' | 'blocked';

function DeviceIcon({ client }: { client: ClientDevice }) {
  const lower = `${client.name} ${client.vendor ?? ''}`.toLowerCase();
  if (lower.includes('iphone') || lower.includes('phone') || lower.includes('ipad') || lower.includes('a54')) {
    return <Smartphone className="h-4 w-4 text-sky-400" />;
  }
  if (lower.includes('tv') || lower.includes('oled') || lower.includes('sonos')) {
    return <Tv className="h-4 w-4 text-indigo-400" />;
  }
  if (client.connection_type === 'wired') {
    return <Cable className="h-4 w-4 text-emerald-400" />;
  }
  return <Laptop className="h-4 w-4 text-slate-300" />;
}

export function ClientsView({
  clients,
  initialFilter = 'online',
  busyKey,
  onToggleBlock,
  onWakeOnLan,
  onSelectClient,
}: {
  clients: ClientDevice[];
  initialFilter?: ClientFilterType;
  busyKey: string | null;
  onToggleBlock: (mac: string, blocked: boolean) => void;
  onWakeOnLan: (mac: string) => void;
  onSelectClient: (mac: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ClientFilterType>(initialFilter);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return clients.filter((c) => {
      if (filter === 'online' && !c.online) return false;
      if (filter === 'wired' && c.connection_type !== 'wired') return false;
      if (filter === '5GHz' && c.connection_type !== '5GHz') return false;
      if (filter === '2.4GHz' && c.connection_type !== '2.4GHz') return false;
      if (filter === 'guest' && !c.guest) return false;
      if (filter === 'blocked' && !c.blocked) return false;

      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.ip.toLowerCase().includes(q) ||
        c.mac.toLowerCase().includes(q) ||
        (c.vendor ?? '').toLowerCase().includes(q)
      );
    });
  }, [clients, query, filter]);

  const filters: { id: ClientFilterType; label: string }[] = [
    { id: 'online', label: `Online (${clients.filter((c) => c.online).length})` },
    { id: 'all', label: `Alles (${clients.length})` },
    { id: 'wired', label: 'Bekabeld' },
    { id: '5GHz', label: '5 GHz' },
    { id: '2.4GHz', label: '2.4 GHz' },
    { id: 'guest', label: 'Gasten' },
    { id: 'blocked', label: 'Geblokkeerd' },
  ];

  const renderConnectionBadge = (client: ClientDevice) => {
    if (client.connection_type === 'wired') {
      return (
        <Badge tone="emerald">
          <Cable className="h-3 w-3" /> Bekabeld
        </Badge>
      );
    }
    if (client.connection_type === 'offline' || !client.online) {
      return <Badge tone="neutral">Offline</Badge>;
    }
    if (client.connection_type === 'unknown') {
      return <Badge tone="sky">Online</Badge>;
    }
    return (
      <Badge tone={client.connection_type === '5GHz' ? 'sky' : 'amber'}>
        <Wifi className="h-3 w-3" /> {client.connection_type}
      </Badge>
    );
  };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Zoek op naam, IP, MAC-adres of fabrikant..."
              className="w-full rounded-xl border border-slate-800 bg-slate-900/80 py-2 pr-4 pl-10 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500/60 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  filter === f.id
                    ? 'bg-sky-500 text-white'
                    : 'border border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Desktop Table */}
      <Card className="hidden overflow-hidden lg:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800/80 bg-slate-900/60 text-xs uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3.5">Apparaat (klik voor live details)</th>
                <th className="px-4 py-3.5">IP / MAC</th>
                <th className="px-4 py-3.5">Verbinding</th>
                <th className="px-4 py-3.5">Signaal</th>
                <th className="px-4 py-3.5 text-right">Link / Verkeer</th>
                <th className="px-5 py-3.5 text-right">Acties</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filtered.map((client) => (
                <tr
                  key={client.mac}
                  onClick={() => onSelectClient(client.mac)}
                  className="cursor-pointer transition hover:bg-slate-900/60"
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900">
                        <DeviceIcon client={client} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 font-medium text-white">
                          <span>{client.name}</span>
                          {client.guest && <Badge tone="amber">Gast</Badge>}
                          {client.blocked && <Badge tone="rose">Geblokkeerd</Badge>}
                        </div>
                        <div className="text-xs text-slate-500">
                          {client.vendor || 'Onbekende fabrikant'}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 tabular-nums">
                    <div className="text-slate-200">{client.ip}</div>
                    <div className="text-xs text-slate-500">
                      {client.mac} · {client.ip_method}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">{renderConnectionBadge(client)}</td>
                  <td className="px-4 py-3.5">
                    {client.connection_type === 'wired' ? (
                      <span className="text-xs text-slate-400">Ethernet</span>
                    ) : (
                      <SignalBars rssi={client.rssi} />
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums text-xs">
                    {client.rx_mbps > 0 || client.tx_mbps > 0 ? (
                      <>
                        <div className="text-sky-300">↓ {client.rx_mbps.toFixed(1)} Mbps</div>
                        <div className="text-slate-500">↑ {client.tx_mbps.toFixed(1)} Mbps</div>
                      </>
                    ) : client.tx_rate_mbps ? (
                      <div className="font-medium text-slate-300">
                        {client.tx_rate_mbps} / {client.rx_rate_mbps ?? client.tx_rate_mbps} Mbps
                      </div>
                    ) : client.connection_type === 'wired' && client.online ? (
                      <span className="text-emerald-400">1 Gbps</span>
                    ) : (
                      <span className="text-slate-500">{client.online ? 'Actief' : '—'}</span>
                    )}
                  </td>
                  <td
                    className="px-5 py-3.5 text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyKey === `wol-${client.mac}`}
                        onClick={() => onWakeOnLan(client.mac)}
                        title="Wake-on-LAN"
                        className="cursor-pointer rounded-lg border border-slate-700/80 bg-slate-800/70 p-1.5 text-slate-300 hover:border-sky-500/50 hover:text-sky-300 disabled:opacity-50"
                      >
                        <Power className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `block-${client.mac}`}
                        onClick={() => onToggleBlock(client.mac, !client.blocked)}
                        className={`cursor-pointer inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:opacity-50 ${
                          client.blocked
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                            : 'border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                        }`}
                      >
                        <Ban className="h-3.5 w-3.5" />
                        {client.blocked ? 'Deblokkeer' : 'Pauzeer'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectClient(client.mac)}
                        className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:text-white"
                        title="Bekijk live details"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Mobile Cards */}
      <div className="grid grid-cols-1 gap-3 lg:hidden">
        {filtered.map((client) => (
          <Card key={client.mac} className="p-4">
            <div
              onClick={() => onSelectClient(client.mac)}
              className="flex cursor-pointer items-start justify-between gap-2"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-slate-900">
                  <DeviceIcon client={client} />
                </div>
                <div>
                  <div className="font-semibold text-white">{client.name}</div>
                  <div className="tabular-nums text-xs text-slate-400">
                    {client.ip} · {client.mac}
                  </div>
                </div>
              </div>
              {renderConnectionBadge(client)}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-800/70 pt-3">
              <SignalBars rssi={client.rssi} />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onSelectClient(client.mac)}
                  className="cursor-pointer rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs text-sky-300"
                >
                  Details
                </button>
                <button
                  type="button"
                  onClick={() => onWakeOnLan(client.mac)}
                  className="cursor-pointer rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300"
                >
                  WoL
                </button>
                <button
                  type="button"
                  onClick={() => onToggleBlock(client.mac, !client.blocked)}
                  className="cursor-pointer rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300"
                >
                  {client.blocked ? 'Hervat' : 'Pauzeer'}
                </button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
