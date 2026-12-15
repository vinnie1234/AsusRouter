import { ArrowLeftRight, Lock, Network, Shield, ShieldCheck } from 'lucide-react';
import { Badge, Card, ToggleSwitch } from '../components/UiPrimitives';
import type { RouterSnapshot } from '../types';

export function VpnView({
  snapshot,
  busyKey,
  onToggleVpn,
}: {
  snapshot: RouterSnapshot;
  busyKey: string | null;
  onToggleVpn: (id: string, enabled: boolean) => void;
}) {
  const { vpns, port_forwards, ssh } = snapshot;

  const kindLabel = (kind: string) => {
    switch (kind) {
      case 'wireguard_client':
        return 'WireGuard Client';
      case 'wireguard_server':
        return 'WireGuard Server';
      case 'openvpn_client':
        return 'OpenVPN Client';
      default:
        return 'OpenVPN Server';
    }
  };

  return (
    <div className="space-y-6">
      {/* VPN Tunnels */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
            VPN Clients & Servers
          </h2>
          <Badge tone="sky">
            {vpns.filter((v) => v.enabled).length} actief
          </Badge>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {vpns.map((vpn) => (
            <Card key={vpn.id} className="p-5">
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
                      <Shield className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-white">{vpn.name}</h3>
                      <Badge tone={vpn.enabled ? 'emerald' : 'neutral'}>
                        {kindLabel(vpn.kind)}
                      </Badge>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {vpn.description || vpn.remote || 'Geconfigureerde tunnel'}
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
                  Tunnel IP: <strong className="text-slate-200">{vpn.ip || '—'}</strong>
                </span>
                <span className="tabular-nums">
                  Endpoint: <strong className="text-slate-200">{vpn.remote || '—'}</strong>
                </span>
                <span className="tabular-nums">
                  ↓ {vpn.rx_mbps.toFixed(1)} · ↑ {vpn.tx_mbps.toFixed(1)} Mbps
                </span>
              </div>
            </Card>
          ))}
          {vpns.length === 0 && (
            <Card className="p-5 text-sm text-slate-400">
              Geen VPN-tunnels geconfigureerd op de router.
            </Card>
          )}
        </div>
      </div>

      {/* Merlin VPN Director */}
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

      {/* Port Forwarding */}
      <Card className="p-5">
        <div className="mb-3 flex items-center gap-2">
          <Network className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-white">Port Forwarding</h3>
        </div>
        {port_forwards.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-4">Dienst</th>
                  <th className="py-2 pr-4">Protocol</th>
                  <th className="py-2 pr-4">Extern</th>
                  <th className="py-2 pr-4">Intern IP : Poort</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {port_forwards.map((pf, i) => (
                  <tr key={`${pf.name}-${i}`}>
                    <td className="py-2.5 pr-4 font-medium text-slate-200">{pf.name}</td>
                    <td className="py-2.5 pr-4 text-slate-300">{pf.protocol}</td>
                    <td className="py-2.5 pr-4 tabular-nums text-slate-300">{pf.external_port}</td>
                    <td className="py-2.5 pr-4 tabular-nums text-slate-300">
                      {pf.internal_ip}:{pf.internal_port}
                    </td>
                    <td className="py-2.5 text-right">
                      <Badge tone={pf.enabled ? 'emerald' : 'neutral'}>
                        {pf.enabled ? 'Actief' : 'Uit'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Lock className="h-4 w-4 text-emerald-400" />
            Geen open port-forwarding regels actief.
          </div>
        )}
      </Card>
    </div>
  );
}
