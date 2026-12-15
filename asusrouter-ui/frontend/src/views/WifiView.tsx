import { useState } from 'react';
import { Copy, Eye, EyeOff, QrCode, Radio, Users, Wifi } from 'lucide-react';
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
  busyKey,
  onToggleWlan,
}: {
  wlans: WlanNetwork[];
  busyKey: string | null;
  onToggleWlan: (id: string, enabled: boolean) => void;
}) {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [qrTarget, setQrTarget] = useState<WlanNetwork | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const mainWlans = wlans.filter((w) => !w.is_guest);
  const guestWlans = wlans.filter((w) => w.is_guest);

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

      {/* QR Code Modal */}
      {qrTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setQrTarget(null)}
        >
          <Card
            className="w-full max-w-sm p-6 text-center"
            // prevent closing when clicking card
          >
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
