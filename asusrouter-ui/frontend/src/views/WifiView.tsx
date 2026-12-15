import { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, Pencil, QrCode, Radar, Radio, Sparkles, Users, Wand2, Wifi } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../api';
import { Badge, Card, SignalBars, ToggleSwitch } from '../components/UiPrimitives';
import type { RadioStatus, WifiScanResponse, WlanNetwork } from '../types';

function buildWifiQrPayload(wlan: WlanNetwork): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
  const auth = wlan.password ? 'WPA' : 'nopass';
  return `WIFI:T:${auth};S:${esc(wlan.ssid)};P:${esc(wlan.password ?? '')};H:${wlan.hidden ? 'true' : 'false'};;`;
}

export function WifiView({
  wlans,
  radios = [],
  sshReady,
  busyKey,
  onToggleWlan,
  onEditWlan,
  onAutoFixChannels,
}: {
  wlans: WlanNetwork[];
  radios?: RadioStatus[];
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
  onAutoFixChannels: () => void;
}) {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [qrTarget, setQrTarget] = useState<WlanNetwork | null>(null);
  const [editTarget, setEditTarget] = useState<WlanNetwork | null>(null);
  const [editSsid, setEditSsid] = useState('');
  const [editPass, setEditPass] = useState('');
  const [editHidden, setEditHidden] = useState(false);
  const [editChannel, setEditChannel] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [scanData, setScanData] = useState<WifiScanResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanBand, setScanBand] = useState<'all' | '2.4GHz' | '5GHz'>('all');

  const radioChannelKey = radios.map((r) => `${r.band}:${r.channel ?? ''}`).join(',');

  useEffect(() => {
    api
      .getWifiScan()
      .then((res) => {
        if (res) setScanData(res);
      })
      .catch(() => {});
  }, [radioChannelKey]);

  const handleRunScan = async () => {
    setScanning(true);
    setScanError(null);
    try {
      const res = await api.runWifiScan();
      setScanData(res);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Wi-Fi scan mislukt');
    } finally {
      setScanning(false);
    }
  };

  const applyRecommendedChannel = (band: '2.4GHz' | '5GHz', channel: number) => {
    const target = mainWlans.find((w) => w.band === band);
    if (!target) return;
    onEditWlan({
      id: target.id,
      ssid: target.ssid,
      hidden: target.hidden,
      channel,
    });
  };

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
    const liveRadio = radios.find((r) => r.band === w.band);
    const activeChannel = w.channel ?? liveRadio?.channel ?? null;
    const activeBw =
      w.bandwidth || (liveRadio?.bandwidth_mhz ? `${liveRadio.bandwidth_mhz} MHz` : null);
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
                {activeChannel !== null && (
                  <Badge tone="emerald">
                    Kanaal {activeChannel}
                    {activeBw ? ` · ${activeBw}` : ''}
                  </Badge>
                )}
                {w.is_guest && <Badge tone="neutral">Gastnetwerk</Badge>}
                {w.hidden && <Badge tone="neutral">Verborgen</Badge>}
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {w.auth_mode}
                {activeChannel ? ` · Kanaal ${activeChannel}` : ''}
                {activeBw ? ` · ${activeBw}` : ''}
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

      {/* Wi-Fi Neighborhood Scanner & Channel Analysis */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Radar className="h-4 w-4 text-sky-400" />
            <div>
              <h2 className="text-base font-semibold text-white">
                Wi-Fi Buurtscan & Kanaalvergelijking
              </h2>
              <p className="text-xs text-slate-400">
                Scan alle Wi-Fi netwerken in de buurt om drukke kanalen te zien en het beste kanaal te kiezen.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {scanData && (
              <div className="flex rounded-xl border border-slate-800 bg-slate-900/70 p-0.5 text-xs">
                {(['all', '2.4GHz', '5GHz'] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setScanBand(b)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 font-medium transition ${
                      scanBand === b ? 'bg-sky-500 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {b === 'all' ? 'Alle' : b}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={!sshReady || scanning}
              onClick={handleRunScan}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
            >
              <Radar className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? 'Buurt scannen (±4s)...' : 'Scan Buurt Wi-Fi'}
            </button>
            <button
              type="button"
              disabled={!sshReady || scanning || busyKey === 'wifi-autofix'}
              onClick={onAutoFixChannels}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-400 disabled:opacity-40"
            >
              <Wand2 className={`h-3.5 w-3.5 ${busyKey === 'wifi-autofix' ? 'animate-pulse' : ''}`} />
              {busyKey === 'wifi-autofix' ? 'Kanalen optimaliseren...' : 'Auto-Fix Beste Kanalen'}
            </button>
          </div>
        </div>

        {!sshReady && (
          <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            Zet LAN-only SSH aan in App-configuratie om de router radio&apos;s buurnetwerken te laten scannen.
          </div>
        )}

        {scanError && (
          <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            {scanError}
          </div>
        )}

        {scanData ? (
          <div className="space-y-5">
            {/* Recommendations & Channel Bars */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {(['2.4GHz', '5GHz'] as const)
                .filter((b) => scanBand === 'all' || scanBand === b)
                .map((band) => {
                  const buckets = scanData.channel_usage.filter((u) => u.band === band);
                  const recChannel = band === '2.4GHz' ? scanData.recommended_2g : scanData.recommended_5g;
                  const reasonText = band === '2.4GHz' ? scanData.reason_2g : scanData.reason_5g;
                  const ownWlan = mainWlans.find((w) => w.band === band);
                  const liveRadio = radios.find((r) => r.band === band);
                  const ownChannel = liveRadio?.channel ?? ownWlan?.channel ?? null;
                  const ownBw = liveRadio?.bandwidth_mhz ?? null;
                  const block5Of = (ch: number | null): number | null => {
                    if (ch === null) return null;
                    if (ch === 42 || (ch >= 36 && ch <= 48)) return 1;
                    if (ch === 58 || (ch >= 52 && ch <= 64)) return 2;
                    if (ch === 106 || (ch >= 100 && ch <= 112)) return 3;
                    if (ch === 138 || (ch >= 132 && ch <= 140)) return 4;
                    return null;
                  };
                  const centerToPrimary5: Record<number, number> = { 42: 36, 58: 52, 106: 100, 138: 132 };
                  const resolvedOwn5 = ownChannel !== null && band === '5GHz' ? (centerToPrimary5[ownChannel] ?? ownChannel) : ownChannel;
                  const ownBlock5 = band === '5GHz' ? block5Of(ownChannel) : null;
                  const recBlock5 = band === '5GHz' ? block5Of(recChannel) : null;
                  const alreadyOptimal =
                    ownChannel !== null &&
                    (ownChannel === recChannel ||
                      resolvedOwn5 === recChannel ||
                      (band === '5GHz' && ownBw !== null && ownBw >= 80 && ownBlock5 !== null && ownBlock5 === recBlock5));
                  return (
                    <div
                      key={band}
                      className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs"
                    >
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={band === '5GHz' ? 'sky' : 'amber'}>{band}</Badge>
                          <span className="font-semibold text-white">Kanaalbezetting</span>
                          <Badge tone="sky">
                            Jouw kanaal:{' '}
                            {ownChannel !== null
                              ? `${ownChannel}${ownBw ? ` (${ownBw} MHz)` : ''}`
                              : 'Auto / onbekend'}
                          </Badge>
                        </div>
                        {alreadyOptimal ? (
                          <Badge tone="emerald">
                            <Sparkles className="mr-1 inline h-3 w-3" />
                            Optimaal (Kanaal {recChannel})
                          </Badge>
                        ) : (
                          <button
                            type="button"
                            disabled={!sshReady || !ownWlan}
                            onClick={() => applyRecommendedChannel(band, recChannel)}
                            className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40"
                          >
                            <Wand2 className="h-3 w-3" />
                            Fix naar Kanaal {recChannel}
                          </button>
                        )}
                      </div>

                      <div className="flex items-end gap-1.5 pt-2">
                        {buckets.map((b) => {
                          const congestion = Math.max(8, 100 - b.score);
                          const isExactOwn =
                            resolvedOwn5 !== null
                              ? resolvedOwn5 === b.channel
                              : Boolean(b.own_ssid);
                          const inOwnWideBlock =
                            band === '5GHz' &&
                            ownBw !== null &&
                            ownBw >= 80 &&
                            ownBlock5 !== null &&
                            block5Of(b.channel) === ownBlock5;
                          const isOwn = isExactOwn || inOwnWideBlock;
                          const isRec = b.channel === recChannel;
                          return (
                            <div
                              key={`${band}-${b.channel}`}
                              title={`Kanaal ${b.channel}${isOwn ? ' (JOUW KANAAL)' : ''}: ${b.networks_count} buurnetwerken · Vrije score ${b.score}/100${b.max_rssi ? ` · Sterkste ${b.max_rssi} dBm` : ''}`}
                              className="flex flex-1 flex-col items-center gap-1"
                            >
                              <span
                                className={`tabular-nums text-[9px] font-bold ${
                                  isOwn ? 'text-sky-300' : 'text-slate-500'
                                }`}
                              >
                                {isExactOwn ? 'JIJ' : b.networks_count > 0 ? `${b.networks_count}x` : inOwnWideBlock ? '80M' : ''}
                              </span>
                              <div
                                className={`flex h-16 w-full items-end rounded-md p-0.5 ${
                                  isOwn
                                    ? 'bg-sky-500/20 ring-2 ring-sky-400'
                                    : isRec
                                      ? 'bg-emerald-500/10 ring-1 ring-emerald-400/50'
                                      : 'bg-slate-950/80'
                                }`}
                              >
                                <div
                                  className={`w-full rounded-sm transition-all ${
                                    isOwn
                                      ? 'bg-sky-400'
                                      : isRec
                                        ? 'bg-emerald-400'
                                        : b.networks_count >= 3
                                          ? 'bg-rose-400/80'
                                          : b.networks_count >= 1
                                            ? 'bg-amber-400/80'
                                            : 'bg-slate-700/60'
                                  }`}
                                  style={{ height: `${congestion}%` }}
                                />
                              </div>
                              <span
                                className={`tabular-nums text-[10px] font-semibold ${
                                  isOwn
                                    ? 'text-sky-300'
                                    : isRec
                                      ? 'text-emerald-300'
                                      : 'text-slate-400'
                                }`}
                              >
                                {b.channel}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="mt-2.5 flex items-center gap-4 text-[10px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-sky-400" /> Jouw kanaal
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-emerald-400" /> Aanbevolen rustigst
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-rose-400" /> Druk bezet
                        </span>
                      </div>
                      {reasonText && (
                        <div className="mt-2.5 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px] leading-relaxed text-slate-300">
                          <span className="font-semibold text-emerald-300">Waarom beter: </span>
                          {reasonText}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>

            {/* Neighbors Table */}
            <div className="overflow-x-auto">
              <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
                <span>
                  Gevonden netwerken (
                  {
                    scanData.neighbors.filter((n) => scanBand === 'all' || n.band === scanBand)
                      .length
                  }
                  )
                </span>
                <span>Laatst gescand: {new Date(scanData.scanned_at).toLocaleTimeString('nl-NL')}</span>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Netwerk (SSID)</th>
                    <th className="py-2 pr-3">Band</th>
                    <th className="py-2 pr-3">Kanaal</th>
                    <th className="py-2 pr-3">Signaal (Bereik)</th>
                    <th className="py-2 pr-3">Standaard</th>
                    <th className="py-2">Beveiliging</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {scanData.neighbors
                    .filter((n) => scanBand === 'all' || n.band === scanBand)
                    .map((n) => (
                      <tr
                        key={`${n.band}-${n.bssid}`}
                        className={n.is_own ? 'bg-sky-500/10' : 'hover:bg-slate-900/40'}
                      >
                        <td className="py-2 pr-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-white">{n.ssid}</span>
                            {n.is_own && <Badge tone="sky">Jouw router</Badge>}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500">{n.bssid}</div>
                        </td>
                        <td className="py-2 pr-3">
                          <Badge tone={n.band === '5GHz' ? 'sky' : 'amber'}>{n.band}</Badge>
                        </td>
                        <td className="py-2 pr-3 tabular-nums text-slate-200">
                          Ch {n.channel} <span className="text-slate-500">({n.bandwidth_mhz} MHz)</span>
                        </td>
                        <td className="py-2 pr-3">
                          <SignalBars rssi={n.rssi} />
                        </td>
                        <td className="py-2 pr-3 text-slate-300">{n.standard}</td>
                        <td className="py-2 text-slate-300">{n.security}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-6 text-center text-xs text-slate-400">
            Klik op <strong className="text-white">Scan Buurt Wi-Fi</strong> om netwerken in de omgeving, signaalsterkte en kanaaldrukte te bekijken.
          </div>
        )}
      </Card>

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
