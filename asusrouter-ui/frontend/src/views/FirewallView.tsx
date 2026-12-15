import { useEffect, useState } from 'react';
import { Save, Shield } from 'lucide-react';
import { Card, ToggleSwitch } from '../components/UiPrimitives';
import type { RouterSnapshot } from '../types';

export function FirewallView({
  snapshot,
  busyKey,
  onSaveSecurity,
}: {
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
}) {
  const { settings, connection } = snapshot;
  const sshReady = settings.loaded_via_ssh || connection.mode === 'demo';
  const [secForm, setSecForm] = useState(settings.security);

  const secSig = JSON.stringify(settings.security);
  useEffect(() => {
    setSecForm(settings.security);
  }, [secSig]);

  return (
    <div className="space-y-6">
      {!sshReady && (
        <Card className="border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <strong>LAN-only SSH vereist:</strong> Schakel in de Home Assistant App-configuratie{' '}
          <code>ssh_enabled</code> in om Firewall- en beveiligingsinstellingen direct op te slaan.
        </Card>
      )}

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-rose-400" />
            <div>
              <h2 className="text-base font-semibold text-white">Firewall & Beveiliging</h2>
              <p className="text-xs text-slate-400">
                Router firewall, DoS-bescherming, UPnP en WAN-toegang beheren.
              </p>
            </div>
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
