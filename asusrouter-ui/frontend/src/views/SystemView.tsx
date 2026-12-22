import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Terminal,
  Thermometer,
} from 'lucide-react';
import { api } from '../api';
import { Badge, Card, ToggleSwitch } from '../components/UiPrimitives';
import type { FirmwareStatus, RouterSnapshot } from '../types';

export function SystemView({
  snapshot,
  firmware,
  busyKey,
  onCheckFirmware,
  onRestartService,
  onReboot,
  onSaveSystemConfig,
  onResetSshHostKey,
}: {
  snapshot: RouterSnapshot;
  firmware: FirmwareStatus | null;
  busyKey: string | null;
  onCheckFirmware: () => void;
  onRestartService: (service: 'wireless' | 'firewall' | 'httpd' | 'dnsmasq' | 'wan') => void;
  onReboot: () => void;
  onSaveSystemConfig: (payload: {
    hostname: string;
    ntp_server: string;
    reboot_schedule_enabled: boolean;
    smart_connect: boolean;
  }) => void;
  onResetSshHostKey: () => void;
}) {
  const { system, ssh, connection, settings, addons_usb } = snapshot;
  const sshReady = settings.loaded_via_ssh || connection.mode === 'demo';

  const [logs, setLogs] = useState<string[]>([]);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logFilter, setLogFilter] = useState('');
  const [confirmReboot, setConfirmReboot] = useState(false);
  const [sysForm, setSysForm] = useState(settings.system_config);
  const [diagJson, setDiagJson] = useState<string | null>(null);

  useEffect(() => {
    setSysForm(settings.system_config);
  }, [settings]);

  const loadLogs = async () => {
    setLogsLoading(true);
    setLogsError(null);
    try {
      const res = await api.getLogs(120);
      setLogs(res.lines);
    } catch (err) {
      setLogsError(err instanceof Error ? err.message : 'Kon logs niet ophalen');
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [connection.mode, ssh.connected]);

  const loadDiagnostics = async () => {
    try {
      const data = await api.getDiagnostics();
      setDiagJson(JSON.stringify(data, null, 2));
    } catch (err) {
      setDiagJson(err instanceof Error ? err.message : 'Diagnose mislukt');
    }
  };

  const filteredLogs = logFilter.trim()
    ? logs.filter((l) => l.toLowerCase().includes(logFilter.toLowerCase()))
    : logs;

  const services: { id: 'wireless' | 'firewall' | 'dnsmasq' | 'httpd' | 'wan'; label: string }[] = [
    { id: 'wireless', label: 'Herstart Wi-Fi' },
    { id: 'dnsmasq', label: 'Herstart DHCP/DNS' },
    { id: 'firewall', label: 'Herstart Firewall' },
    { id: 'httpd', label: 'Herstart WebUI' },
    { id: 'wan', label: 'Herstart WAN' },
  ];

  return (
    <div className="space-y-5">
      {/* Firmware Update Checker */}
      <Card className="p-5">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-white">
                Asuswrt-Merlin Firmware ({firmware?.model || system.model})
              </h2>
              {firmware?.update_available ? (
                <Badge tone="amber">Nieuwe update beschikbaar</Badge>
              ) : (
                <Badge tone="emerald">
                  <CheckCircle2 className="h-3 w-3" /> Up-to-date
                </Badge>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-400">
              <span>
                Geïnstalleerd:{' '}
                <strong className="tabular-nums text-slate-200">{system.firmware}</strong>
              </span>
              <span>
                Nieuwste release:{' '}
                <strong className="tabular-nums text-sky-300">
                  {firmware?.latest_version || 'Controleren...'}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyKey === 'firmware'}
              onClick={onCheckFirmware}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 hover:border-sky-500/50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyKey === 'firmware' ? 'animate-spin' : ''}`} />
              Controleer updates
            </button>
            {firmware?.download_url && (
              <a
                href={firmware.download_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/25"
              >
                <Download className="h-3.5 w-3.5" />
                Download Merlin .zip
              </a>
            )}
            <a
              href={firmware?.web_upgrade_url || `${connection.web_ui_url}/Advanced_FirmwareUpgrade_Content.asp`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-xs font-medium text-white hover:bg-sky-400"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Firmware Upgrade
            </a>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3 text-xs text-slate-400">
          <strong className="text-slate-200">Veilige update-flow:</strong> Asuswrt-Merlin ondersteunt bewust geen automatische remote flash via API/SSH. Download hierboven de officiële <code className="text-sky-300">.zip</code>, pak de <code className="text-sky-300">.w</code>/<code className="text-sky-300">.trx</code> uit en upload die via <em>Open Firmware Upgrade</em>.
        </div>

        {firmware?.release_notes && (
          <details className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3 text-xs text-slate-300">
            <summary className="cursor-pointer font-medium text-sky-300">
              Bekijk laatste Merlin Release Notes
            </summary>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-slate-400">
              {firmware.release_notes}
            </pre>
          </details>
        )}
      </Card>

      {/* Router System Settings */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">Router Systeeminstellingen</h3>
          </div>
          <button
            type="button"
            disabled={!sshReady || busyKey === 'sys-config'}
            onClick={() => onSaveSystemConfig(sysForm)}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" /> Opslaan
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          <label className="block rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2">
            <span className="text-[11px] text-slate-400">Router Hostnaam</span>
            <input
              type="text"
              disabled={!sshReady}
              value={sysForm.hostname}
              onChange={(e) => setSysForm({ ...sysForm, hostname: e.target.value })}
              className="mt-0.5 w-full bg-transparent text-sm text-white focus:outline-none"
            />
          </label>
          <label className="block rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2">
            <span className="text-[11px] text-slate-400">NTP Tijdserver</span>
            <input
              type="text"
              disabled={!sshReady}
              value={sysForm.ntp_server}
              onChange={(e) => setSysForm({ ...sysForm, ntp_server: e.target.value })}
              className="mt-0.5 w-full bg-transparent text-sm text-white focus:outline-none"
            />
          </label>
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">Smart Connect</div>
              <div className="text-[11px] text-slate-400">2.4 & 5 GHz auto-sturing</div>
            </div>
            <ToggleSwitch
              checked={sysForm.smart_connect}
              disabled={!sshReady}
              onChange={(v) => setSysForm({ ...sysForm, smart_connect: v })}
            />
          </div>
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-medium text-white">Reboot Schema</div>
              <div className="text-[11px] text-slate-400">Geplande herstart</div>
            </div>
            <ToggleSwitch
              checked={sysForm.reboot_schedule_enabled}
              disabled={!sshReady}
              onChange={(v) => setSysForm({ ...sysForm, reboot_schedule_enabled: v })}
            />
          </div>
        </div>
      </Card>

      {/* Hardware & Thermal + Services */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-4 flex items-center gap-2">
            <Cpu className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">Hardware & Temperaturen</h3>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <Thermometer className="h-3.5 w-3.5 text-amber-400" /> CPU
              </div>
              <div className="mt-1 tabular-nums text-lg font-bold text-white">
                {system.temp_cpu !== null ? `${system.temp_cpu}°C` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="text-[11px] text-slate-400">2.4 GHz Radio</div>
              <div className="mt-1 tabular-nums text-lg font-bold text-white">
                {system.temp_2g !== null ? `${system.temp_2g}°C` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="text-[11px] text-slate-400">5 GHz Radio</div>
              <div className="mt-1 tabular-nums text-lg font-bold text-white">
                {system.temp_5g !== null ? `${system.temp_5g}°C` : '—'}
              </div>
            </div>
          </div>

          {system.cpu_cores.length > 0 && (
            <div className="mt-4 space-y-2">
              {system.cpu_cores.map((coreVal, idx) => (
                <div key={idx} className="flex items-center gap-3 text-xs">
                  <span className="w-14 text-slate-400">Core {idx + 1}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-sky-500 transition-all"
                      style={{ width: `${Math.min(100, Math.max(2, coreVal))}%` }}
                    />
                  </div>
                  <span className="w-10 text-right tabular-nums text-slate-300">
                    {coreVal.toFixed(0)}%
                  </span>
                </div>
              ))}
            </div>
          )}

          {settings.storage.length > 0 && (
            <div className="mt-4 border-t border-slate-800/80 pt-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <HardDrive className="h-3.5 w-3.5 text-slate-400" /> Opslag & JFFS
              </div>
              <div className="space-y-1.5 text-xs">
                {settings.storage.map((vol) => (
                  <div key={vol.mount} className="flex justify-between text-slate-400">
                    <span className="font-mono text-slate-200">{vol.mount}</span>
                    <span className="tabular-nums">
                      {vol.used} / {vol.size} ({vol.use_percent})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-white">Services & Routerbeheer</h3>
            </div>
            {ssh.entware_installed && <Badge tone="sky">Entware actief</Badge>}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {services.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={busyKey === `svc-${s.id}`}
                onClick={() => onRestartService(s.id)}
                className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/50 hover:text-sky-300 disabled:opacity-50"
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-800/80 pt-4">
            <button
              type="button"
              onClick={() => setConfirmReboot(true)}
              className="cursor-pointer inline-flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
            >
              <AlertTriangle className="h-4 w-4" />
              {system.model} Opnieuw Opstarten
            </button>

            <button
              type="button"
              onClick={loadDiagnostics}
              className="cursor-pointer inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-300 hover:border-sky-500/40"
            >
              <Bug className="h-4 w-4" />
              API Diagnose
            </button>
          </div>

          {diagJson && (
            <pre className="mt-3 max-h-48 overflow-auto rounded-xl border border-slate-800 bg-[#07090D] p-3 font-mono text-[11px] text-slate-300">
              {diagJson}
            </pre>
          )}
        </Card>
      </div>

      {/* AMTM, JFFS Scripts, Entware & USB Devices */}
      {(addons_usb.amtm_addons.length > 0 ||
        addons_usb.entware_total > 0 ||
        addons_usb.usb_devices.length > 0 ||
        (settings.jffs_scripts?.length ?? 0) > 0) && (
        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold text-white">
            AMTM Add-ons, JFFS Scripts, Entware & USB-apparaten
          </h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4 text-xs">
            <div>
              <div className="mb-1.5 text-slate-400">AMTM / JFFS Add-ons</div>
              <div className="flex flex-wrap gap-1.5">
                {addons_usb.amtm_addons.length > 0 ? (
                  addons_usb.amtm_addons.map((a) => (
                    <Badge key={a} tone="sky">
                      {a}
                    </Badge>
                  ))
                ) : (
                  <span className="text-slate-500">Geen AMTM add-ons</span>
                )}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-slate-400">
                JFFS Scripts ({settings.jffs_scripts?.length ?? 0})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(settings.jffs_scripts?.length ?? 0) > 0 ? (
                  settings.jffs_scripts!.map((script) => (
                    <Badge key={script} tone="emerald">
                      {script}
                    </Badge>
                  ))
                ) : (
                  <span className="text-slate-500">Geen /jffs/scripts/ gevonden</span>
                )}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-slate-400">
                Entware Pakketten ({addons_usb.entware_total})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {addons_usb.entware_packages.length > 0 ? (
                  addons_usb.entware_packages.slice(0, 12).map((p) => (
                    <Badge key={p} tone="neutral">
                      {p}
                    </Badge>
                  ))
                ) : (
                  <span className="text-slate-500">Entware niet geïnstalleerd</span>
                )}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-slate-400">USB 3.0 Apparaten</div>
              <div className="space-y-1 text-slate-200">
                {addons_usb.usb_devices.length > 0 ? (
                  addons_usb.usb_devices.map((u, idx) => <div key={idx}>{u}</div>)
                ) : (
                  <span className="text-slate-500">Geen USB-apparaten aangesloten</span>
                )}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Live Syslog */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">Merlin Systeemlog (/tmp/syslog.log)</h3>
            <Badge tone={ssh.connected ? 'emerald' : ssh.enabled ? 'rose' : 'neutral'}>
              {ssh.connected ? 'SSH Verbonden' : connection.mode === 'demo' ? 'Demo' : ssh.enabled ? 'SSH Fout' : 'SSH Uit'}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={logFilter}
              onChange={(e) => setLogFilter(e.target.value)}
              placeholder="Filter logs..."
              className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-sky-500/50 focus:outline-none"
            />
            <button
              type="button"
              onClick={loadLogs}
              disabled={logsLoading}
              className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900 p-1.5 text-slate-300 hover:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {logsError ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400">
            {logsError}
          </div>
        ) : ssh.enabled && !ssh.connected && ssh.error ? (
          <div className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
            <div>
              <strong>SSH verbindingsfout:</strong> {ssh.error}
            </div>
            {ssh.error.toLowerCase().includes('host key') && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rose-500/20 pt-3">
                <span className="text-[11px] text-rose-200/80">
                  Is je router recent bijgewerkt, herstart of is SSH opnieuw ingesteld op{' '}
                  <code className="text-white">{snapshot.connection.router_host}</code>? Accepteer
                  dan de nieuwe vingerafdruk.
                  {ssh.host_fingerprint ? ` (${ssh.host_fingerprint})` : ''}
                </span>
                <button
                  type="button"
                  disabled={busyKey === 'ssh-trust'}
                  onClick={onResetSshHostKey}
                  className="cursor-pointer rounded-xl border border-amber-500/40 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/30 disabled:opacity-50"
                >
                  {busyKey === 'ssh-trust' ? 'Bevestigen...' : 'Nieuwe sleutel vertrouwen'}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="max-h-72 overflow-auto rounded-xl border border-slate-800 bg-[#07090D] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
            {filteredLogs.length > 0 ? (
              filteredLogs.map((line, i) => (
                <div key={i} className="border-b border-slate-900/70 py-0.5 last:border-0">
                  {line}
                </div>
              ))
            ) : (
              <div className="text-slate-500">Geen logregels gevonden.</div>
            )}
          </div>
        )}
      </Card>

      {/* Safe LAN-only SSH Guide */}
      <Card className="p-5">
        <div className="mb-2 flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-white">
            Veilige LAN-only SSH instellen (nul toegang van buitenaf)
          </h3>
        </div>
        <ol className="list-inside list-decimal space-y-1.5 text-xs text-slate-400">
          <li>
            Ga op je {system.model || 'ASUS router'} naar <strong className="text-slate-200">Administration → System → SSH Daemon</strong>.
          </li>
          <li>
            Zet <strong className="text-emerald-300">Enable SSH</strong> op <code className="text-sky-300">LAN only</code> (nooit WAN!) en vul je SSH-poort (bijv. <code className="text-sky-300">51111</code>) in.
          </li>
          <li>
            Zet in Home Assistant App-configuratie <code className="text-sky-300">ssh_enabled: true</code> en <code className="text-sky-300">ssh_port: 51111</code>.
          </li>
        </ol>
      </Card>

      {/* Reboot Confirm Modal */}
      {confirmReboot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setConfirmReboot(false)}
        >
          <Card className="w-full max-w-sm p-6">
            <div onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-3 text-rose-400">
                <ShieldAlert className="h-6 w-6" />
                <h3 className="text-base font-bold text-white">Router opnieuw opstarten?</h3>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                De Wi-Fi en internetverbinding vallen ongeveer 90 seconden weg terwijl je {system.model || 'router'} opnieuw opstart.
              </p>
              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReboot(false)}
                  className="flex-1 cursor-pointer rounded-xl border border-slate-700 bg-slate-800 py-2 text-xs font-medium text-slate-200"
                >
                  Annuleren
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReboot(false);
                    onReboot();
                  }}
                  className="flex-1 cursor-pointer rounded-xl bg-rose-500 py-2 text-xs font-semibold text-white hover:bg-rose-400"
                >
                  Ja, Herstarten
                </button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
