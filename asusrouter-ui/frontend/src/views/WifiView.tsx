import { useState } from 'react';
import { Copy, Eye, EyeOff, Pencil, QrCode, Radio, Users, Wifi } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Badge, Card, ToggleSwitch } from '../components/UiPrimitives';
import type { WlanNetwork } from '../types';

function buildWifiQrPayload(wlan: WlanNetwork): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
  const auth = wlan.password ? 'WPA' : 'nopass';
  return `WIFI:T:${auth};S:${esc(wlan.ssid)};P:${esc(wlan.password ?? '')};H:${wlan.hidden ? 'true' : 'false'};;`;
}

export function WifiView({
  wlans,
  sshReady,
  busyKey,
  onToggleWlan,
  onEditWlan,
}: {
  wlans: WlanNetwork[];
  sshReady: boolean;
  busyKey: string | null;
  onToggleWlan: (id: string, enabled: boolean) => void;
  onEditWlan: (payload: {
    id: string;
    ssid: string;
    password?: string;
    hidden: boolean;
    channel?: number | null;
  }) => void;
}) {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [qrTarget, setQrTarget] = useState<WlanNetwork | null>(null);
  const [editTarget, setEditTarget] = useState<WlanNetwork | null>(null);
  const [editSsid, setEditSsid] = useState('');
  const [editPass, setEditPass] = useState('');
  const [editHidden, setEditHidden] = useState(false);
  const [editChannel, setEditChannel] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const mainWlans = wlans.filter((w) => !w.is_guest);
  const guestWlans = wlans.filter((w) => w.is_guest);

  const openEdit = (w: WlanNetwork) => {
    setEditTarget(w);
    setEditSsid(w.ssid);
    setEditPass(w.password ?? '');
    setEditHidden(w.hidden);
    setEditChannel(w.channel ? String(w.channel) : '0');
  };

  const copyPassword = async (w: WlanNetwork) => {
    if (!w.password) return;
    await navigator.clipboard.writeText(w.password);
    setCopiedId(w.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const renderCard = (w: WlanNetwork) => {
    const showPass = Boolean(revealed[w.id]);
    return (
      <Card key={w.id} className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
                w.enabled
                  ? 'border-sky-500/30 bg-sky-500/15 text-sky-400'
                  : 'border-slate-800 bg-slate-900 text-slate-500'
              }`}
            >
              <Wifi className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-white">{w.ssid}</h3>
                <Badge tone={w.band === '5GHz' ? 'sky' : 'amber'}>{w.band}</Badge>
                {w.is_guest && <Badge tone="neutral">Gastnetwerk</Badge>}
                {w.hidden && <Badge tone="neutral">Verborgen</Badge>}
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {w.auth_mode}
                {w.channel ? ` · Kanaal ${w.channel}` : ''}
                {w.bandwidth ? ` · ${w.bandwidth}` : ''}
              </div>
            </div>
          </div>

          <ToggleSwitch
            checked={w.enabled}
            disabled={busyKey === `wlan-${w.id}`}
            onChange={(next) => onToggleWlan(w.id, next)}
            label={w.ssid}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-3.5">
          <div className="flex items-center gap-4 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-slate-500" />
              <strong className="tabular-nums text-slate-200">{w.clients_count}</strong> verbonden
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Radio className="h-3.5 w-3.5 text-slate-500" />
              {w.enabled ? 'Actief' : 'Uitgeschakeld'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {w.password && (
              <>
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-xs">
                  <span className="font-mono text-slate-300">
                    {showPass ? w.password : '••••••••••••'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRevealed((p) => ({ ...p, [w.id]: !p[w.id] }))}
                    className="cursor-pointer text-slate-400 hover:text-white"
                    title="Toon/verberg wachtwoord"
                  >
                    {showPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => copyPassword(w)}
                  className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900/80 p-1.5 text-slate-300 hover:border-sky-500/40 hover:text-sky-300"
                  title="Kopieer wachtwoord"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => openEdit(w)}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-sky-500/40"
            >
              <Pencil className="h-3.5 w-3.5" />
              Bewerken
            </button>

            <button
              type="button"
              onClick={() => setQrTarget(w)}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
            >
              <QrCode className="h-3.5 w-3.5" />
              QR-code
            </button>
          </div>
        </div>
        {copiedId === w.id && (
          <div className="mt-2 text-right text-[11px] text-emerald-400">
            Wachtwoord gekopieerd naar klembord
          </div>
        )}
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">
          Hoofdnetwerken
        </h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {mainWlans.map(renderCard)}
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">
          Gastnetwerken
        </h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {guestWlans.map(renderCard)}
          {guestWlans.length === 0 && (
            <Card className="p-5 text-sm text-slate-400">
              Geen actieve gastnetwerken gedetecteerd op de router.
            </Card>
          )}
        </div>
      </div>

      {/* Edit Wi-Fi Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setEditTarget(null)}
        >
          <Card className="w-full max-w-md p-6">
            <div onClick={(e) => e.stopPropagation()} className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-white">
                  Wi-Fi bewerken ({editTarget.band})
                </h3>
                <p className="text-xs text-slate-400">
                  Na opslaan herstart de draadloze radio kortstondig.
                </p>
              </div>

              {!sshReady && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  Zet LAN-only SSH aan in App-configuratie om SSID, wachtwoord en kanaal te wijzigen.
                </div>
              )}

              <div>
                <label className="text-xs text-slate-400">Netwerknaam (SSID)</label>
                <input
                  type="text"
                  value={editSsid}
                  onChange={(e) => setEditSsid(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400">Nieuw Wachtwoord (leeg = ongewijzigd)</label>
                <input
                  type="text"
                  value={editPass}
                  onChange={(e) => setEditPass(e.target.value)}
                  placeholder="Minimaal 8 tekens"
                  className="mt-1 w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>

              {!editTarget.is_guest && (
                <div>
                  <label className="text-xs text-slate-400">Kanaal (0 = Auto)</label>
                  <input
                    type="number"
                    value={editChannel}
                    onChange={(e) => setEditChannel(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 tabular-nums text-sm text-white"
                  />
                </div>
              )}

              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
                <span className="text-xs font-medium text-white">Verborgen SSID</span>
                <ToggleSwitch checked={editHidden} onChange={setEditHidden} />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="flex-1 cursor-pointer rounded-xl border border-slate-700 bg-slate-800 py-2 text-xs font-medium text-slate-200"
                >
                  Annuleren
                </button>
                <button
                  type="button"
                  disabled={!sshReady || !editSsid.trim()}
                  onClick={() => {
                    onEditWlan({
                      id: editTarget.id,
                      ssid: editSsid,
                      password: editPass || undefined,
                      hidden: editHidden,
                      channel: editTarget.is_guest ? null : Number(editChannel || 0),
                    });
                    setEditTarget(null);
                  }}
                  className="flex-1 cursor-pointer rounded-xl bg-sky-500 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
                >
                  Opslaan
                </button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* QR Code Modal */}
      {qrTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setQrTarget(null)}
        >
          <Card className="w-full max-w-sm p-6 text-center">
            <div onClick={(e) => e.stopPropagation()}>
              <h3 className="text-lg font-bold text-white">{qrTarget.ssid}</h3>
              <p className="mt-1 text-xs text-slate-400">
                Scan met een telefooncamera om direct te verbinden ({qrTarget.band})
              </p>
              <div className="mx-auto my-5 inline-flex rounded-2xl bg-white p-4">
                <QRCodeSVG value={buildWifiQrPayload(qrTarget)} size={196} />
              </div>
              {qrTarget.password && (
                <div className="mb-4 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-300">
                  Wachtwoord: {qrTarget.password}
                </div>
              )}
              <button
                type="button"
                onClick={() => setQrTarget(null)}
                className="w-full cursor-pointer rounded-xl bg-sky-500 py-2 text-sm font-medium text-white hover:bg-sky-400"
              >
                Sluiten
              </button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
