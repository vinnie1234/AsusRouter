import { Cable, Globe, Router, Server, Wifi } from 'lucide-react';
import { Badge, Card, SignalBars } from '../components/UiPrimitives';
import type { RouterSnapshot } from '../types';

export function TopologyView({ snapshot }: { snapshot: RouterSnapshot }) {
  const { mesh_nodes, clients, wan, system } = snapshot;

  const mainNode = mesh_nodes.find((n) => n.is_main) ?? mesh_nodes[0];
  const satelliteNodes = mesh_nodes.filter((n) => n !== mainNode);

  const online = clients.filter((c) => c.online);
  const wired = online.filter((c) => c.connection_type === 'wired');
  const band5 = online.filter((c) => c.connection_type === '5GHz');
  const band24 = online.filter((c) => c.connection_type === '2.4GHz');

  return (
    <div className="space-y-5">
      <Card className="p-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-white">Netwerktopologie & AiMesh</h2>
            <p className="text-xs text-slate-400">
              Visueel overzicht van WAN, hoofdrouter, AiMesh-nodes en verbonden client-groepen
            </p>
          </div>
          <Badge tone="sky">{online.length} apparaten actief</Badge>
        </div>

        {/* Clean visual topology flow */}
        <div className="flex flex-col items-center gap-5">
          {/* Internet */}
          <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-3">
            <Globe className="h-5 w-5 text-emerald-400" />
            <div>
              <div className="text-sm font-semibold text-white">Internet (WAN)</div>
              <div className="tabular-nums text-xs text-emerald-300">
                {wan.ip} · {wan.connection_type}
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center">
            <div className="h-6 w-px bg-gradient-to-b from-emerald-400 to-sky-400" />
            <span className="rounded-full border border-slate-800 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-400">
              {wan.link_speed_mbps ? `${wan.link_speed_mbps} Mbps` : '1 Gbps'} WAN
            </span>
            <div className="h-6 w-px bg-sky-400/70" />
          </div>

          {/* Main RT-AX88U Router */}
          <div className="w-full max-w-md rounded-2xl border border-sky-500/40 bg-gradient-to-b from-sky-500/15 to-slate-900/90 p-5 text-center shadow-lg">
            <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
              <Router className="h-6 w-6" />
            </div>
            <div className="text-base font-bold text-white">
              {mainNode?.name || system.model}
            </div>
            <div className="mt-1 tabular-nums text-xs text-slate-400">
              {mainNode?.model || system.model} · {mainNode?.ip || snapshot.connection.router_host} · Merlin {system.firmware}
            </div>
            <div className="mt-3 flex justify-center gap-2">
              <Badge tone="emerald">Hoofdrouter</Badge>
              <Badge tone="neutral">{mainNode?.clients_count ?? online.length} clients</Badge>
            </div>
          </div>

          {/* Downstream branches */}
          <div className="h-6 w-px bg-slate-700" />
          <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-3">
            {/* Wired */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cable className="h-4 w-4 text-emerald-400" />
                  <span className="text-sm font-semibold text-white">Bekabeld LAN</span>
                </div>
                <Badge tone="emerald">{wired.length}</Badge>
              </div>
              <div className="space-y-1.5 text-xs text-slate-400">
                {wired.slice(0, 6).map((c) => (
                  <div key={c.mac} className="flex justify-between gap-2">
                    <span className="truncate text-slate-300">{c.name}</span>
                    <span className="tabular-nums text-slate-500">{c.ip}</span>
                  </div>
                ))}
                {wired.length === 0 && <div className="text-slate-500">Geen bekabelde clients</div>}
              </div>
            </div>

            {/* 5 GHz */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wifi className="h-4 w-4 text-sky-400" />
                  <span className="text-sm font-semibold text-white">Wi-Fi 5 GHz</span>
                </div>
                <Badge tone="sky">{band5.length}</Badge>
              </div>
              <div className="space-y-1.5 text-xs text-slate-400">
                {band5.slice(0, 6).map((c) => (
                  <div key={c.mac} className="flex justify-between gap-2">
                    <span className="truncate text-slate-300">{c.name}</span>
                    <span className="tabular-nums text-slate-500">
                      {c.rssi !== null ? `${c.rssi} dBm` : c.ip}
                    </span>
                  </div>
                ))}
                {band5.length === 0 && <div className="text-slate-500">Geen 5 GHz clients</div>}
              </div>
            </div>

            {/* 2.4 GHz */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wifi className="h-4 w-4 text-amber-400" />
                  <span className="text-sm font-semibold text-white">Wi-Fi 2.4 GHz</span>
                </div>
                <Badge tone="amber">{band24.length}</Badge>
              </div>
              <div className="space-y-1.5 text-xs text-slate-400">
                {band24.slice(0, 6).map((c) => (
                  <div key={c.mac} className="flex justify-between gap-2">
                    <span className="truncate text-slate-300">{c.name}</span>
                    <span className="tabular-nums text-slate-500">
                      {c.rssi !== null ? `${c.rssi} dBm` : c.ip}
                    </span>
                  </div>
                ))}
                {band24.length === 0 && <div className="text-slate-500">Geen 2.4 GHz clients</div>}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* AiMesh Nodes */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {mesh_nodes.map((node) => (
          <Card key={node.mac} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-sky-400">
                  <Server className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-white">{node.name}</h3>
                    {node.is_main && <Badge tone="sky">Main</Badge>}
                  </div>
                  <div className="tabular-nums text-xs text-slate-400">
                    {node.model} · {node.ip} · {node.mac}
                  </div>
                </div>
              </div>
              <Badge tone={node.online ? 'emerald' : 'rose'}>
                {node.online ? 'Online' : 'Offline'}
              </Badge>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-800/80 pt-3 text-xs">
              <div>
                <div className="text-slate-500">Backhaul</div>
                <div className="mt-0.5 font-medium text-slate-200">{node.backhaul_type}</div>
              </div>
              <div>
                <div className="text-slate-500">Firmware</div>
                <div className="mt-0.5 tabular-nums font-medium text-slate-200">{node.firmware}</div>
              </div>
              <div>
                <div className="text-slate-500">Clients / Signaal</div>
                <div className="mt-0.5 font-medium text-slate-200">
                  {node.clients_count} {node.rssi !== null ? `· ${node.rssi} dBm` : ''}
                </div>
              </div>
            </div>
          </Card>
        ))}
        {satelliteNodes.length === 0 && (
          <Card className="flex items-center justify-center p-5 text-xs text-slate-500">
            Geen extra AiMesh-satellieten gedetecteerd (single-router opstelling).
          </Card>
        )}
      </div>
    </div>
  );
}
