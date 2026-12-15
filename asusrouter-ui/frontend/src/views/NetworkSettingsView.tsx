import { useEffect, useState } from 'react';
import { Check, Globe, Layers, Network, Plus, Route, Save, Server, Shield, Sparkles, Trash2 } from 'lucide-react';
import { Badge, Card, ToggleSwitch } from '../components/UiPrimitives';
import { NL_ISP_PRESETS, type NlIspPreset } from '../data/nlProviders';
import type { RouterSnapshot, VlanIptvSettings } from '../types';

const DEFAULT_VLAN_IPTV: VlanIptvSettings = {
  wan_tag_profile: 'none',
  internet_vid: '',
  internet_prio: '0',
  iptv_vid: '',
  iptv_prio: '0',
  voip_vid: '',
  stb_port: '0',
  wan_proto: 'dhcp',
  pppoe_username: '',
  multicast_routing: false,
  igmp_snooping: true,
  vlan_interfaces: [],
  bridges: [],
  sdn_vlans_raw: [],
};

const WAN_TAG_OPTIONS: { value: string; label: string }[] = [
  { value: 'none', label: 'Geen (Standaard / Ziggo)' },
  { value: 'manual', label: 'Handmatig / Custom VLAN (Aanbevolen NL)' },
  { value: 'kpn_nl', label: 'ASUS Preset: kpn_nl' },
  { value: 'tmobile_nl', label: 'ASUS Preset: tmobile_nl' },
  { value: 'hinet', label: 'HiNet / VDSL' },
  { value: 'singtel_mio', label: 'SingTel mio' },
  { value: 'unifi_home', label: 'Unifi Home' },
];

export function NetworkSettingsView({
  snapshot,
  busyKey,
  onSaveDhcpDns,
  onAddStaticLease,
  onDeleteStaticLease,
  onAddPortForward,
  onDeletePortForward,
  onSaveSecurity,
  onSaveVlanIptv,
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
  onSaveVlanIptv: (payload: {
    wan_tag_profile: string;
    internet_vid: string;
    internet_prio: string;
    iptv_vid: string;
    iptv_prio: string;
    voip_vid: string;
    stb_port: string;
    wan_proto?: string;
    pppoe_username?: string;
    pppoe_password?: string;
    multicast_routing?: boolean;
    igmp_snooping?: boolean;
    restart_wan?: boolean;
  }) => void;
}) {
  const { settings, port_forwards, connection } = snapshot;
  const sshReady = settings.loaded_via_ssh || connection.mode === 'demo';
  const vlanIptv = settings.vlan_iptv ?? DEFAULT_VLAN_IPTV;
  const routes = settings.routes ?? [];

  const [dhcpForm, setDhcpForm] = useState(settings.dhcp_dns);
  const [secForm, setSecForm] = useState(settings.security);
  const [selectedPreset, setSelectedPreset] = useState<NlIspPreset | null>(null);
  const [showAllProviders, setShowAllProviders] = useState(false);
  const [vlanForm, setVlanForm] = useState({
    wan_tag_profile: vlanIptv.wan_tag_profile,
    internet_vid: vlanIptv.internet_vid,
    internet_prio: vlanIptv.internet_prio,
    iptv_vid: vlanIptv.iptv_vid,
    iptv_prio: vlanIptv.iptv_prio ?? '0',
    voip_vid: vlanIptv.voip_vid,
    stb_port: vlanIptv.stb_port,
    wan_proto: vlanIptv.wan_proto ?? 'dhcp',
    pppoe_username: vlanIptv.pppoe_username ?? '',
    pppoe_password: '',
    multicast_routing: vlanIptv.multicast_routing ?? false,
    igmp_snooping: vlanIptv.igmp_snooping ?? true,
    restart_wan: true,
  });

  const [newMac, setNewMac] = useState('');
  const [newIp, setNewIp] = useState('');
  const [newLeaseName, setNewLeaseName] = useState('');

  const [pfName, setPfName] = useState('');
  const [pfProto, setPfProto] = useState<'TCP' | 'UDP' | 'BOTH'>('TCP');
  const [pfExt, setPfExt] = useState('');
  const [pfIp, setPfIp] = useState('');
  const [pfInt, setPfInt] = useState('');

  const dhcpSig = JSON.stringify(settings.dhcp_dns);
  const secSig = JSON.stringify(settings.security);
  const vlanSig = JSON.stringify({
    wan_tag_profile: vlanIptv.wan_tag_profile,
    internet_vid: vlanIptv.internet_vid,
    internet_prio: vlanIptv.internet_prio,
    iptv_vid: vlanIptv.iptv_vid,
    iptv_prio: vlanIptv.iptv_prio ?? '0',
    voip_vid: vlanIptv.voip_vid,
    stb_port: vlanIptv.stb_port,
    wan_proto: vlanIptv.wan_proto ?? 'dhcp',
    pppoe_username: vlanIptv.pppoe_username ?? '',
    multicast_routing: vlanIptv.multicast_routing ?? false,
    igmp_snooping: vlanIptv.igmp_snooping ?? true,
  });

  useEffect(() => {
    setDhcpForm(settings.dhcp_dns);
  }, [dhcpSig]);

  useEffect(() => {
    setSecForm(settings.security);
  }, [secSig]);

  useEffect(() => {
    setVlanForm((prev) => ({
      ...prev,
      wan_tag_profile: vlanIptv.wan_tag_profile,
      internet_vid: vlanIptv.internet_vid,
      internet_prio: vlanIptv.internet_prio,
      iptv_vid: vlanIptv.iptv_vid,
      iptv_prio: vlanIptv.iptv_prio ?? '0',
      voip_vid: vlanIptv.voip_vid,
      stb_port: vlanIptv.stb_port,
      wan_proto: vlanIptv.wan_proto ?? 'dhcp',
      pppoe_username: vlanIptv.pppoe_username ?? '',
      multicast_routing: vlanIptv.multicast_routing ?? false,
      igmp_snooping: vlanIptv.igmp_snooping ?? true,
    }));
  }, [vlanSig]);

  const applyIspPreset = (preset: NlIspPreset) => {
    setSelectedPreset(preset);
    setVlanForm((prev) => ({
      ...prev,
      wan_tag_profile: preset.wan_tag_profile,
      internet_vid: preset.internet_vid,
      internet_prio: preset.internet_prio,
      iptv_vid: preset.iptv_vid,
      iptv_prio: preset.iptv_prio,
      voip_vid: preset.voip_vid,
      stb_port: preset.stb_port,
      wan_proto: preset.wan_proto,
      pppoe_username: preset.pppoe_username ?? prev.pppoe_username,
      pppoe_password: preset.pppoe_password ?? prev.pppoe_password,
      multicast_routing: preset.multicast_routing,
      igmp_snooping: preset.igmp_snooping,
    }));
  };

  const visiblePresets = showAllProviders
    ? NL_ISP_PRESETS
    : NL_ISP_PRESETS.filter((p) => p.category === 'populair');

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

      {/* VLANs, Linux Bridges & WAN IPTV Tagging */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-white">Nederlandse Provider Auto-Setup & VLAN / IPTV</h3>
            <Badge tone="neutral">{vlanIptv.bridges.length} bridges</Badge>
            <Badge tone="sky">{vlanIptv.vlan_interfaces.length} VLAN interfaces</Badge>
          </div>
          <button
            type="button"
            disabled={!sshReady || busyKey === 'vlan-iptv'}
            onClick={() => onSaveVlanIptv(vlanForm)}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            {selectedPreset ? `${selectedPreset.name} Toepassen` : 'VLAN / WAN / IPTV Opslaan'}
          </button>
        </div>

        {/* Dutch ISP Auto-Setup Selector */}
        <div className="mb-5 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-sky-400" />
              <div>
                <div className="text-xs font-semibold text-white">
                  1-Klik Nederlandse Provider Configuratie (Vrije Modemkeuze)
                </div>
                <div className="text-[11px] text-slate-400">
                  Kies je provider om direct het juiste WAN-protocol (DHCP/PPPoE), VLAN ID, 802.1Q Prio en IPTV/IGMP in te vullen.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAllProviders((v) => !v)}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-sky-500/50 hover:text-white"
            >
              {showAllProviders
                ? 'Alleen populaire providers'
                : `Alle NL providers tonen (${NL_ISP_PRESETS.length})`}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {visiblePresets.map((preset) => {
              const isSelected = selectedPreset?.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={!sshReady}
                  onClick={() => applyIspPreset(preset)}
                  className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left transition disabled:opacity-40 ${
                    isSelected
                      ? 'border-sky-500 bg-sky-500/15 ring-1 ring-sky-500/40'
                      : 'border-slate-800 bg-[#0B0F17] hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-semibold text-white">{preset.name}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-400">{preset.subtitle}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <Badge tone={preset.wan_proto === 'pppoe' ? 'amber' : 'emerald'}>
                      {preset.wan_proto.toUpperCase()}
                    </Badge>
                    <Badge tone="neutral">
                      {preset.internet_vid ? `VLAN ${preset.internet_vid}` : 'Untagged'}
                    </Badge>
                    {preset.iptv_vid && <Badge tone="sky">TV {preset.iptv_vid}</Badge>}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedPreset && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100">
              <div className="max-w-3xl space-y-0.5">
                <div className="font-semibold text-white">
                  Profiel geladen: {selectedPreset.name}
                  {selectedPreset.requires_own_credentials && ' — Vul nog wel je eigen PPPoE-inloggegevens in'}
                </div>
                <div className="text-[11px] text-sky-200/90">{selectedPreset.note}</div>
              </div>
              <button
                type="button"
                disabled={!sshReady || busyKey === 'vlan-iptv'}
                onClick={() => onSaveVlanIptv(vlanForm)}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" />
                Nu Toepassen op Router
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <label className="space-y-1">
            <span className="text-slate-400">WAN Verbindingstype</span>
            <select
              disabled={!sshReady}
              value={vlanForm.wan_proto}
              onChange={(e) => setVlanForm({ ...vlanForm, wan_proto: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-white outline-none focus:border-sky-500"
            >
              <option value="dhcp">Automatic IP (DHCP)</option>
              <option value="pppoe">PPPoE (KPN / Freedom / Budget)</option>
              <option value="static">Static IP</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">ISP / WAN VLAN Profiel</span>
            <select
              disabled={!sshReady}
              value={vlanForm.wan_tag_profile}
              onChange={(e) => setVlanForm({ ...vlanForm, wan_tag_profile: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-white outline-none focus:border-sky-500"
            >
              {WAN_TAG_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
              {!WAN_TAG_OPTIONS.some((o) => o.value === vlanForm.wan_tag_profile) && vlanForm.wan_tag_profile && (
                <option value={vlanForm.wan_tag_profile}>{vlanForm.wan_tag_profile}</option>
              )}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Internet VLAN ID (VID)</span>
            <input
              type="text"
              disabled={!sshReady}
              placeholder="bijv. 6, 100 of 300"
              value={vlanForm.internet_vid}
              onChange={(e) => setVlanForm({ ...vlanForm, internet_vid: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-white outline-none focus:border-sky-500"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Internet 802.1Q Prio (0-7)</span>
            <input
              type="text"
              disabled={!sshReady}
              placeholder="0"
              value={vlanForm.internet_prio}
              onChange={(e) => setVlanForm({ ...vlanForm, internet_prio: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-white outline-none focus:border-sky-500"
            />
          </label>

          {vlanForm.wan_proto === 'pppoe' && (
            <>
              <label className="space-y-1">
                <span className="text-slate-400">PPPoE Gebruikersnaam</span>
                <input
                  type="text"
                  disabled={!sshReady}
                  placeholder="bijv. internet"
                  value={vlanForm.pppoe_username}
                  onChange={(e) => setVlanForm({ ...vlanForm, pppoe_username: e.target.value })}
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-white outline-none focus:border-sky-500"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">PPPoE Wachtwoord</span>
                <input
                  type="password"
                  disabled={!sshReady}
                  placeholder="leeg laten = ongewijzigd"
                  value={vlanForm.pppoe_password}
                  onChange={(e) => setVlanForm({ ...vlanForm, pppoe_password: e.target.value })}
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-white outline-none focus:border-sky-500"
                />
              </label>
            </>
          )}

          <label className="space-y-1">
            <span className="text-slate-400">IPTV VLAN ID (VID)</span>
            <input
              type="text"
              disabled={!sshReady}
              placeholder="bijv. 4 (KPN/Solcon)"
              value={vlanForm.iptv_vid}
              onChange={(e) => setVlanForm({ ...vlanForm, iptv_vid: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-white outline-none focus:border-sky-500"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">IPTV 802.1Q Prio (0-7)</span>
            <input
              type="text"
              disabled={!sshReady}
              placeholder="0 of 4"
              value={vlanForm.iptv_prio}
              onChange={(e) => setVlanForm({ ...vlanForm, iptv_prio: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-white outline-none focus:border-sky-500"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">VoIP VLAN ID (VID)</span>
            <input
              type="text"
              disabled={!sshReady}
              placeholder="optioneel"
              value={vlanForm.voip_vid}
              onChange={(e) => setVlanForm({ ...vlanForm, voip_vid: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-white outline-none focus:border-sky-500"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">IPTV STB Poort-toewijzing</span>
            <select
              disabled={!sshReady}
              value={vlanForm.stb_port}
              onChange={(e) => setVlanForm({ ...vlanForm, stb_port: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-white outline-none focus:border-sky-500"
            >
              <option value="0">Geen (0)</option>
              <option value="1">LAN 1</option>
              <option value="2">LAN 2</option>
              <option value="3">LAN 3</option>
              <option value="4">LAN 4</option>
              <option value="5">LAN 1 + LAN 2</option>
              <option value="6">LAN 3 + LAN 4</option>
            </select>
          </label>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
            <div>
              <div className="font-medium text-white">IGMP Multicast Routing</div>
              <div className="text-[11px] text-slate-400">Nodig voor multicast IPTV-decoders</div>
            </div>
            <ToggleSwitch
              checked={vlanForm.multicast_routing}
              disabled={!sshReady}
              onChange={(v) => setVlanForm({ ...vlanForm, multicast_routing: v })}
            />
          </div>
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
            <div>
              <div className="font-medium text-white">IGMP Snooping (EMF)</div>
              <div className="text-[11px] text-slate-400">Voorkomt multicast-flooding over Wi-Fi</div>
            </div>
            <ToggleSwitch
              checked={vlanForm.igmp_snooping}
              disabled={!sshReady}
              onChange={(v) => setVlanForm({ ...vlanForm, igmp_snooping: v })}
            />
          </div>
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
            <div>
              <div className="font-medium text-white">WAN direct herstarten</div>
              <div className="text-[11px] text-slate-400">Activeer nieuw VLAN direct (±10s)</div>
            </div>
            <ToggleSwitch
              checked={vlanForm.restart_wan}
              disabled={!sshReady}
              onChange={(v) => setVlanForm({ ...vlanForm, restart_wan: v })}
            />
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5">
            <div className="mb-2 font-semibold text-slate-200">Actieve Linux Bridges (LAN / Gastnetwerken)</div>
            <div className="space-y-2">
              {vlanIptv.bridges.map((br) => (
                <div key={br.name} className="rounded-lg border border-slate-800/80 bg-[#0B0F17] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-white">{br.name}</span>
                    <span className="font-mono text-sky-300">{br.ip_cidr || 'Geen IPv4'}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {br.interfaces.length > 0 ? (
                      br.interfaces.map((iface) => (
                        <Badge key={iface} tone="neutral">
                          {iface}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-slate-500">Geen poorten gekoppeld</span>
                    )}
                  </div>
                </div>
              ))}
              {vlanIptv.bridges.length === 0 && (
                <div className="text-slate-500">Geen bridges gedetecteerd (SSH vereist).</div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5">
            <div className="mb-2 font-semibold text-slate-200">802.1Q VLAN Interfaces & NVRAM Regels</div>
            <div className="space-y-2">
              {vlanIptv.vlan_interfaces.map((vi) => (
                <div key={vi.name} className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-[#0B0F17] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-white">{vi.name}</span>
                    {vi.vlan_id !== null && <Badge tone="sky">VID {vi.vlan_id}</Badge>}
                    {vi.parent && <span className="text-slate-400">via {vi.parent}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-300">{vi.ip_cidr || '—'}</span>
                    <Badge tone={vi.state === 'UP' ? 'emerald' : 'neutral'}>{vi.state}</Badge>
                  </div>
                </div>
              ))}
              {vlanIptv.vlan_interfaces.length === 0 && (
                <div className="text-slate-500">Geen 802.1Q sub-interfaces actief op de router.</div>
              )}
              {vlanIptv.sdn_vlans_raw.length > 0 && (
                <div className="mt-2 border-t border-slate-800 pt-2">
                  <div className="mb-1 text-[11px] text-slate-400">NVRAM VLAN / SDN Regels</div>
                  <div className="space-y-1 font-mono text-[11px] text-slate-300">
                    {vlanIptv.sdn_vlans_raw.map((rule, i) => (
                      <div key={i} className="truncate rounded bg-slate-900 px-2 py-1">
                        {rule}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Active Routing Table */}
      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">Actieve Routing Tabel ({routes.length})</h3>
          </div>
          <span className="text-[11px] text-slate-400">Kernel ip route show</span>
        </div>
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2 pr-3">Bestemming</th>
                <th className="py-2 pr-3">Gateway</th>
                <th className="py-2 pr-3">Interface</th>
                <th className="py-2">Kernel Route</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {routes.map((r, i) => (
                <tr key={i} className="hover:bg-slate-900/40">
                  <td className="py-2 pr-3 font-mono font-medium text-white">{r.destination}</td>
                  <td className="py-2 pr-3 font-mono text-sky-300">{r.gateway || 'Direct'}</td>
                  <td className="py-2 pr-3">
                    {r.dev ? <Badge tone="neutral">{r.dev}</Badge> : '—'}
                  </td>
                  <td className="py-2 font-mono text-[11px] text-slate-400">{r.raw}</td>
                </tr>
              ))}
              {routes.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-3 text-slate-500">
                    Geen routes beschikbaar (SSH vereist).
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
