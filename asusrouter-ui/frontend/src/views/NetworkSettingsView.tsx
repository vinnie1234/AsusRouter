import { useEffect, useState } from 'react';
import { Globe, Network, Plus, Save, Server, Shield, Trash2 } from 'lucide-react';
import { Badge, Card, ToggleSwitch } from '../components/UiPrimitives';
import type { RouterSnapshot } from '../types';

export function NetworkSettingsView({
  snapshot,
  busyKey,
  onSaveDhcpDns,
  onAddStaticLease,
  onDeleteStaticLease,
  onAddPortForward,
  onDeletePortForward,
  onSaveSecurity,
}: {
  snapshot: RouterSnapshot;
  busyKey: string | null;
  onSaveDhcpDns: (payload: {
    dhcp_enabled: boolean;
    dhcp_start: string;
    dhcp_end: string;
    dhcp_lease: number;
    lan_domain: string;
    lan_dns1: string;
    lan_dns2: string;
    wan_dns_auto: boolean;
    wan_dns1: string;
    wan_dns2: string;
    dot_enabled: boolean;
  }) => void;
  onAddStaticLease: (mac: string, ip: string, name: string) => void;
  onDeleteStaticLease: (mac: string) => void;
  onAddPortForward: (payload: {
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
  const { settings, port_forwards, connection } = snapshot;
  const sshReady = settings.loaded_via_ssh || connection.mode === 'demo';

  const [dhcpForm, setDhcpForm] = useState(settings.dhcp_dns);
  const [secForm, setSecForm] = useState(settings.security);

  const [newMac, setNewMac] = useState('');
  const [newIp, setNewIp] = useState('');
  const [newLeaseName, setNewLeaseName] = useState('');

  const [pfName, setPfName] = useState('');
  const [pfProto, setPfProto] = useState<'TCP' | 'UDP' | 'BOTH'>('TCP');
  const [pfExt, setPfExt] = useState('');
  const [pfIp, setPfIp] = useState('');
  const [pfInt, setPfInt] = useState('');

  useEffect(() => {
    setDhcpForm(settings.dhcp_dns);
    setSecForm(settings.security);
  }, [settings]);

  return (
    <div className="space-y-6">
      {!sshReady && (
        <Card className="border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <strong>LAN-only SSH niet actief:</strong> Om LAN/DHCP, statische IP-reserveringen, DNS en Firewall-instellingen direct vanuit deze app te lezen en op te slaan, schakel je in de Home Assistant App-configuratie <code>ssh_enabled</code> in (poort <code>51111</code>).
          {settings.ssh_error ? <div className="mt-1 text-amber-300/80">Melding: {settings.ssh_error}</div> : null}
        </Card>
      )}

      {/* LAN, DHCP & DNS Settings */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-sky-400" />
            <div>
              <h2 className="text-base font-semibold text-white">LAN, DHCP Server & DNS</h2>
              <p className="text-xs text-slate-400">
                Subnet {dhcpForm.lan_ip} / {dhcpForm.lan_netmask}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Badge tone={sshReady ? 'emerald' : 'neutral'}>
              {sshReady ? 'Live NVRAM' : 'Alleen-lezen'}
            </Badge>
            <button
              type="button"
              disabled={!sshReady || busyKey === 'dhcp-dns'}
              onClick={() => onSaveDhcpDns(dhcpForm)}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              Opslaan & Herstart DHCP
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">DHCP Server</div>
              <div className="text-[11px] text-slate-400">Deelt automatisch IP-adressen uit</div>
            </div>
            <ToggleSwitch
              checked={dhcpForm.dhcp_enabled}
              disabled={!sshReady}
              onChange={(v) => setDhcpForm({ ...dhcpForm, dhcp_enabled: v })}
            />
          </div>

          <label className="block rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2">
            <span className="text-[11px] text-slate-400">IP-Pool Start</span>
            <input
              type="text"
              disabled={!sshReady}
              value={dhcpForm.dhcp_start}
              onChange={(e) => setDhcpForm({ ...dhcpForm, dhcp_start: e.target.value })}
              className="mt-0.5 w-full bg-transparent tabular-nums text-sm text-white focus:outline-none"
            />
          </label>

          <label className="block rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2">
            <span className="text-[11px] text-slate-400">IP-Pool Einde</span>
            <input
              type="text"
              disabled={!sshReady}
              value={dhcpForm.dhcp_end}
              onChange={(e) => setDhcpForm({ ...dhcpForm, dhcp_end: e.target.value })}
              className="mt-0.5 w-full bg-transparent tabular-nums text-sm text-white focus:outline-none"
            />
          </label>

          <label className="block rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2">
            <span className="text-[11px] text-slate-400">Lease-tijd (seconden)</span>
            <input
              type="number"
              disabled={!sshReady}
              value={dhcpForm.dhcp_lease}
              onChange={(e) => setDhcpForm({ ...dhcpForm, dhcp_lease: Number(e.target.value) || 86400 })}
              className="mt-0.5 w-full bg-transparent tabular-nums text-sm text-white focus:outline-none"
            />
          </label>

          <label className="block rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2">
            <span className="text-[11px] text-slate-400">LAN DNS 1 (bijv. Pi-hole / AdGuard)</span>
            <input
              type="text"
              disabled={!sshReady}
              placeholder="Leeg = router zelf"
              value={dhcpForm.lan_dns1}
              onChange={(e) => setDhcpForm({ ...dhcpForm, lan_dns1: e.target.value })}
              className="mt-0.5 w-full bg-transparent tabular-nums text-sm text-white placeholder:text-slate-600 focus:outline-none"
            />
          </label>

          <label className="block rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2">
            <span className="text-[11px] text-slate-400">LAN DNS 2</span>
            <input
              type="text"
              disabled={!sshReady}
              placeholder="Optioneel"
              value={dhcpForm.lan_dns2}
              onChange={(e) => setDhcpForm({ ...dhcpForm, lan_dns2: e.target.value })}
              className="mt-0.5 w-full bg-transparent tabular-nums text-sm text-white placeholder:text-slate-600 focus:outline-none"
            />
          </label>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">Automatische WAN DNS (ISP)</div>
              <div className="text-[11px] text-slate-400">Uit = gebruik eigen WAN DNS hiernaast</div>
            </div>
            <ToggleSwitch
              checked={dhcpForm.wan_dns_auto}
              disabled={!sshReady}
              onChange={(v) => setDhcpForm({ ...dhcpForm, wan_dns_auto: v })}
            />
          </div>

          <label className="block rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2">
            <span className="text-[11px] text-slate-400">WAN DNS 1</span>
            <input
              type="text"
              disabled={!sshReady || dhcpForm.wan_dns_auto}
              placeholder="1.1.1.1"
              value={dhcpForm.wan_dns1}
              onChange={(e) => setDhcpForm({ ...dhcpForm, wan_dns1: e.target.value })}
              className="mt-0.5 w-full bg-transparent tabular-nums text-sm text-white placeholder:text-slate-600 focus:outline-none disabled:opacity-40"
            />
          </label>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">DNS-over-TLS (DoT)</div>
              <div className="text-[11px] text-slate-400">Versleutelde DNS via Merlin</div>
            </div>
            <ToggleSwitch
              checked={dhcpForm.dot_enabled}
              disabled={!sshReady}
              onChange={(v) => setDhcpForm({ ...dhcpForm, dot_enabled: v })}
            />
          </div>
        </div>
      </Card>

      {/* Static DHCP Leases */}
      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">
              Statische DHCP Reserveringen ({settings.dhcp_dns.static_leases.length})
            </h3>
          </div>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-4">
          <input
            type="text"
            disabled={!sshReady}
            placeholder="MAC (AA:BB:CC:DD:EE:FF)"
            value={newMac}
            onChange={(e) => setNewMac(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-xs text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            disabled={!sshReady}
            placeholder="Vast IP (192.168.50.x)"
            value={newIp}
            onChange={(e) => setNewIp(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-xs text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            disabled={!sshReady}
            placeholder="Naam (optioneel)"
            value={newLeaseName}
            onChange={(e) => setNewLeaseName(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500"
          />
          <button
            type="button"
            disabled={!sshReady || !newMac || !newIp || busyKey === 'static-add'}
            onClick={() => {
              onAddStaticLease(newMac, newIp, newLeaseName);
              setNewMac('');
              setNewIp('');
              setNewLeaseName('');
            }}
            className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500/90 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-400 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> Reserveren
          </button>
        </div>

        <div className="divide-y divide-slate-800/70 text-xs">
          {settings.dhcp_dns.static_leases.map((lease) => (
            <div key={lease.mac} className="flex items-center justify-between py-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium text-white">{lease.name || 'Naamloos'}</span>
                <span className="tabular-nums text-sky-300">{lease.ip}</span>
                <span className="tabular-nums text-slate-500">{lease.mac}</span>
              </div>
              <button
                type="button"
                disabled={!sshReady}
                onClick={() => onDeleteStaticLease(lease.mac)}
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {settings.dhcp_dns.static_leases.length === 0 && (
            <div className="py-2 text-slate-500">Geen statische DHCP-reserveringen ingesteld.</div>
          )}
        </div>
      </Card>

      {/* Port Forwarding */}
      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-white">
              Port Forwarding ({port_forwards.length})
            </h3>
          </div>
          <Badge tone={secForm.port_forwarding_enabled ? 'emerald' : 'neutral'}>
            {secForm.port_forwarding_enabled ? 'Actief' : 'Uit'}
          </Badge>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-6">
          <input
            type="text"
            disabled={!sshReady}
            placeholder="Naam"
            value={pfName}
            onChange={(e) => setPfName(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500"
          />
          <select
            disabled={!sshReady}
            value={pfProto}
            onChange={(e) => setPfProto(e.target.value as 'TCP' | 'UDP' | 'BOTH')}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white"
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
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-xs text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            disabled={!sshReady}
            placeholder="Intern IP"
            value={pfIp}
            onChange={(e) => setPfIp(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-xs text-white placeholder:text-slate-500"
          />
          <input
            type="text"
            disabled={!sshReady}
            placeholder="Interne poort"
            value={pfInt}
            onChange={(e) => setPfInt(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-xs text-white placeholder:text-slate-500"
          />
          <button
            type="button"
            disabled={!sshReady || !pfName || !pfExt || !pfIp || !pfInt}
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

        <div className="divide-y divide-slate-800/70 text-xs">
          {port_forwards.map((pf, idx) => (
            <div key={`${pf.name}-${idx}`} className="flex items-center justify-between py-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium text-white">{pf.name}</span>
                <Badge tone="neutral">{pf.protocol}</Badge>
                <span className="tabular-nums text-slate-300">
                  WAN:{pf.external_port} → {pf.internal_ip}:{pf.internal_port}
                </span>
              </div>
              <button
                type="button"
                disabled={!sshReady}
                onClick={() => onDeletePortForward(idx)}
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {port_forwards.length === 0 && (
            <div className="py-2 text-slate-500">Geen port-forwarding regels actief.</div>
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
