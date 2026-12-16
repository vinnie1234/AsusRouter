import type { ClientAdGuardLog } from './adguardClient';

export type DomainCategory =
  | 'ads'
  | 'tracker'
  | 'telemetry'
  | 'app'
  | 'system'
  | 'smarthome'
  | 'media';

export type BadgeTone = 'neutral' | 'sky' | 'emerald' | 'amber' | 'rose';

export interface DomainIntel {
  service: string;
  category: DomainCategory;
  categoryLabel: string;
  tone: BadgeTone;
  explanation: string;
}

export interface DeviceServiceGroup {
  service: string;
  categoryLabel: string;
  tone: BadgeTone;
  total: number;
  blocked: number;
  explanation: string;
}

export interface DeviceActivitySummary {
  insights: string[];
  services: DeviceServiceGroup[];
}

export function classifyDomain(rawDomain: string): DomainIntel {
  const d = (rawDomain || '').toLowerCase().replace(/\.$/, '');

  if (d.includes('macadam.app')) {
    return {
      service: 'Macadam (Stappen / Game)',
      category: 'app',
      categoryLabel: 'App / Game',
      tone: 'sky',
      explanation:
        'Macadam stappenteller- & beloningsapp (laadt advertenties via AppLovin, Metica, Moloco & BidMachine).',
    };
  }
  if (d.includes('polarsteps.com')) {
    return {
      service: 'Polarsteps',
      category: 'app',
      categoryLabel: 'Reis-app',
      tone: 'sky',
      explanation:
        'Polarsteps reisdagboek & kaarten (gebruikt ook Mapbox voor kaarten).',
    };
  }
  if (
    d.includes('bidmachine.io') ||
    d.includes('blueduckredapple.com') ||
    d.includes('thecatmachine.com') ||
    d.includes('everestop.io')
  ) {
    return {
      service: 'BidMachine Ads',
      category: 'ads',
      categoryLabel: 'Reclame-SDK',
      tone: 'rose',
      explanation:
        'Mobiele reclamebeurs (vaak gebruikt binnen AppLovin MAX door apps/games zoals Macadam).',
    };
  }
  if (d.includes('applovin.com') || d.includes('applvn.com')) {
    return {
      service: 'AppLovin',
      category: 'ads',
      categoryLabel: 'Reclame-SDK',
      tone: 'rose',
      explanation:
        'Mobiel reclamenetwerk in gratis games en beloningsapps (banners & video-ads). Veilig te blokkeren.',
    };
  }
  if (d.includes('metica.com')) {
    return {
      service: 'Metica (Game Ads)',
      category: 'ads',
      categoryLabel: 'Game-advertenties',
      tone: 'rose',
      explanation:
        'Advertentieveiling voor mobiele apps & games (vaak gekoppeld aan AppLovin MAX).',
    };
  }
  if (d.includes('moloco.com')) {
    return {
      service: 'Moloco Ads',
      category: 'ads',
      categoryLabel: 'Reclame-SDK',
      tone: 'rose',
      explanation:
        'Mobiel advertentienetwerk dat in-app videoreclame en banners aanbiedt.',
    };
  }
  if (
    d.includes('unity3d.com') ||
    d.includes('unityads') ||
    d.includes('ironsrc.') ||
    d.includes('vungle.com') ||
    d.includes('inmobi.com') ||
    d.includes('chartboost.com') ||
    d.includes('fyber.com')
  ) {
    return {
      service: 'Game Ad Network',
      category: 'ads',
      categoryLabel: 'Game-advertenties',
      tone: 'rose',
      explanation:
        'In-game reclame-SDK voor video- en banneradvertenties in mobiele spelletjes.',
    };
  }
  if (
    d.includes('supercell') ||
    d.includes('roblox') ||
    d.includes('king.com') ||
    d.includes('niantic') ||
    d.includes('voodoo.io') ||
    d.includes('playrix') ||
    d.includes('zynga') ||
    d.includes('scopely') ||
    d.includes('habby') ||
    d.includes('mojang')
  ) {
    const brand =
      d.includes('supercell')
        ? 'Supercell (Clash / Brawl Stars)'
        : d.includes('roblox')
          ? 'Roblox'
          : d.includes('niantic')
            ? 'Niantic (Pokémon GO / Monster Hunter)'
            : d.includes('king.com')
              ? 'King (Candy Crush)'
              : d.includes('playrix')
                ? 'Playrix (Gardenscapes / Township)'
                : d.includes('voodoo')
                  ? 'Voodoo Games'
                  : 'Mobiele Game';
    return {
      service: brand,
      category: 'app',
      categoryLabel: 'Game',
      tone: 'sky',
      explanation: `Directe spelserver van ${brand}.`,
    };
  }
  if (
    d.includes('googlesyndication.com') ||
    d.includes('doubleclick.net') ||
    d.includes('googleadservices.com') ||
    d.includes('adservice.google') ||
    d.includes('adnxs.com') ||
    d.includes('criteo.') ||
    d.includes('taboola.com') ||
    d.includes('outbrain.com')
  ) {
    return {
      service: 'Online Advertenties',
      category: 'ads',
      categoryLabel: 'Advertenties',
      tone: 'rose',
      explanation:
        'Advertentienetwerk voor banners en tracking op websites of in apps.',
    };
  }
  if (d.includes('mapbox.com')) {
    return {
      service: 'Mapbox',
      category: 'telemetry',
      categoryLabel: 'Kaart & Locatie',
      tone: 'amber',
      explanation:
        'Achtergrond-telemetrie van een app met ingebouwde kaart (bijv. Macadam, Polarsteps, navigatie, OV of sport).',
    };
  }
  if (d.includes('moengage.com')) {
    return {
      service: 'MoEngage',
      category: 'tracker',
      categoryLabel: 'Marketing-SDK',
      tone: 'amber',
      explanation:
        'Marketingplatform in apps dat pushmeldingen en app-gebruik bijhoudt.',
    };
  }
  if (
    d.includes('app-measurement.com') ||
    d.includes('crashlytics') ||
    d.includes('firebaseremoteconfig') ||
    d.includes('firebase')
  ) {
    return {
      service: 'Firebase Analytics',
      category: 'tracker',
      categoryLabel: 'App-analytics',
      tone: 'amber',
      explanation:
        'Google Firebase gebruiksstatistieken en crashrapportages van mobiele apps.',
    };
  }
  if (
    d.includes('appsflyer') ||
    d.includes('adjust.com') ||
    d.includes('branch.io') ||
    d.includes('mixpanel') ||
    d.includes('amplitude.com') ||
    d.includes('segment.io') ||
    d.includes('sentry.io')
  ) {
    return {
      service: 'App Tracking',
      category: 'tracker',
      categoryLabel: 'Tracking / Analytics',
      tone: 'amber',
      explanation:
        'Meet hoe vaak schermen worden geopend, fouten optreden of via welke advertentie een app is geïnstalleerd.',
    };
  }
  if (d.includes('onetrust.io') || d.includes('cookielaw.org')) {
    return {
      service: 'OneTrust Cookiebanner',
      category: 'tracker',
      categoryLabel: 'Consent-SDK',
      tone: 'neutral',
      explanation: 'Cookie- & privacytoestemmingsvenster binnen websites of apps.',
    };
  }
  if (d.includes('netflix.com') || d.includes('nflxvideo.net')) {
    const isLog = d.includes('logs.') || d.includes('ichnaea') || d.includes('customerevents');
    return {
      service: 'Netflix',
      category: isLog ? 'telemetry' : 'media',
      categoryLabel: isLog ? 'Netflix Telemetrie' : 'Streaming',
      tone: isLog ? 'amber' : 'sky',
      explanation: isLog
        ? 'Netflix kijkgedrag- & foutlogs (vooral vanaf Smart TV). Streamen blijft werken als dit geblokkeerd is.'
        : 'Netflix video- en app-verbindingen.',
    };
  }
  if (d.includes('npoplayer.nl') || d.includes('npostart.nl')) {
    return {
      service: 'NPO Start',
      category: 'media',
      categoryLabel: 'Streaming',
      tone: 'sky',
      explanation: 'NPO Start videospeler en programma-streams.',
    };
  }
  if (d.includes('ing.nl') || d.includes('ing.com')) {
    return {
      service: 'ING Bankieren',
      category: 'app',
      categoryLabel: 'Bankieren',
      tone: 'emerald',
      explanation: 'Mobiel bankieren via de ING-app.',
    };
  }
  if (d.includes('vodafone') || d.includes('ziggo.io') || d.includes('priority.nl')) {
    return {
      service: 'Vodafone / Ziggo',
      category: d.includes('blueconic') ? 'tracker' : 'app',
      categoryLabel: d.includes('blueconic') ? 'Profiel-tracking' : 'Provider App',
      tone: d.includes('blueconic') ? 'amber' : 'sky',
      explanation: d.includes('blueconic')
        ? 'VodafoneZiggo klantprofiel & marketing-tracking.'
        : 'Vodafone / Ziggo / Priority app.',
    };
  }
  if (d.includes('weather.com')) {
    return {
      service: 'Weer-app',
      category: 'app',
      categoryLabel: 'Weer',
      tone: 'sky',
      explanation: 'Weersvoorspellingen (ook voor ingebouwde telefoon-widgets).',
    };
  }
  if (d.includes('samsungqbe.com')) {
    return {
      service: 'Samsung Smart Connect',
      category: 'system',
      categoryLabel: 'Samsung Systeem',
      tone: 'sky',
      explanation:
        'Samsung Quick Share / SmartThings / achtergrond-pushdienst op Samsung telefoons of Smart TV.',
    };
  }
  if (
    d.includes('samsungapps.com') ||
    d.includes('samsungcloud.com') ||
    d.includes('samsungosp.com') ||
    d.includes('samsungconsent.com') ||
    d.includes('samsungrs.com') ||
    d.includes('samsung-gamelauncher.com') ||
    d.includes('pushmessage.samsung.com') ||
    d.includes('samsungapis.com') ||
    d.includes('samsung.com') ||
    d.includes('samsungmobile.com')
  ) {
    return {
      service: 'Samsung Galaxy / TV',
      category: d.includes('samsungconsent') || d.includes('ureca') ? 'telemetry' : 'system',
      categoryLabel: d.includes('gamelauncher') ? 'Samsung Gaming Hub' : 'Samsung Systeem',
      tone: 'sky',
      explanation: d.includes('gamelauncher')
        ? 'Samsung Gaming Hub (houdt game-iconen en aanbevelingen bij op Samsung-telefoons).'
        : 'Samsung Galaxy Store, account-, cloud-synchronisatie of systeemupdates.',
    };
  }
  if (d.includes('whatsapp.net') || d.includes('whatsapp.com')) {
    return {
      service: 'WhatsApp',
      category: 'app',
      categoryLabel: 'Chat & Bellen',
      tone: 'emerald',
      explanation: 'WhatsApp berichten, oproepen en statusupdates.',
    };
  }
  if (d.includes('snapchat.com') || d.includes('sc-cdn.net') || d.includes('snapads')) {
    const isAnalytics = d.includes('analytics');
    return {
      service: 'Snapchat',
      category: isAnalytics ? 'tracker' : 'app',
      categoryLabel: isAnalytics ? 'Snapchat Analytics' : 'Social Media',
      tone: isAnalytics ? 'amber' : 'sky',
      explanation: isAnalytics
        ? 'Snapchat gebruiks- en advertentiemeting op de achtergrond.'
        : 'Snapchat app-verkeer, snaps en media.',
    };
  }
  if (d.includes('instagram.com') || d.includes('cdninstagram.com')) {
    return {
      service: 'Instagram',
      category: 'app',
      categoryLabel: 'Social Media',
      tone: 'sky',
      explanation: 'Instagram app-verkeer, feeds en media (Meta).',
    };
  }
  if (d.includes('facebook.com') || d.includes('fbcdn.net') || d.includes('facebook.net')) {
    return {
      service: 'Meta / Facebook',
      category: d.includes('graph') ? 'tracker' : 'app',
      categoryLabel: 'Social / SDK',
      tone: 'amber',
      explanation:
        'Meta-verbinding vanuit Facebook, Instagram of apps die Facebook-login/analytics gebruiken.',
    };
  }
  if (d.includes('tiktok') || d.includes('byteoversea') || d.includes('bytedance')) {
    const isAd = d.includes('ads') || d.includes('analytics') || d.includes('log');
    return {
      service: 'TikTok',
      category: isAd ? 'tracker' : 'media',
      categoryLabel: isAd ? 'TikTok Tracking' : 'Social / Video',
      tone: isAd ? 'rose' : 'sky',
      explanation: isAd
        ? 'TikTok advertentie- of gebruiksmeting.'
        : 'TikTok video- en appverkeer.',
    };
  }
  if (d.includes('outlook.') || d.includes('office365.com') || d.includes('live.com')) {
    return {
      service: 'Microsoft Outlook / Mail',
      category: 'app',
      categoryLabel: 'E-mail & Agenda',
      tone: 'sky',
      explanation: 'Microsoft Outlook e-mail, contacten of agenda-synchronisatie.',
    };
  }
  if (
    d.includes('events.data.microsoft.com') ||
    d.includes('aria.microsoft.com') ||
    d.includes('appcenter.ms') ||
    d.includes('skype.com')
  ) {
    return {
      service: 'Microsoft Telemetrie',
      category: 'telemetry',
      categoryLabel: 'Telemetrie',
      tone: 'amber',
      explanation:
        'Microsoft Office/Windows/Edge diagnosegegevens en app-statistieken.',
    };
  }
  if (d.includes('nabu.casa') || d.includes('homewizard.com') || d.includes('tuya')) {
    return {
      service: d.includes('homewizard')
        ? 'HomeWizard'
        : d.includes('nabu.casa')
          ? 'Home Assistant Cloud'
          : 'Smart Home',
      category: 'smarthome',
      categoryLabel: 'Smart Home',
      tone: 'emerald',
      explanation: 'Slimme woning-apparatuur, energiemeter of Home Assistant-koppeling.',
    };
  }
  if (d.includes('kpn.com')) {
    return {
      service: 'KPN / MijnKPN',
      category: 'app',
      categoryLabel: 'Provider App',
      tone: 'sky',
      explanation: 'MijnKPN app of KPN TV/diensten.',
    };
  }
  if (d.includes('curiositystream.com')) {
    return {
      service: 'CuriosityStream',
      category: 'media',
      categoryLabel: 'Streaming',
      tone: 'sky',
      explanation: 'CuriosityStream documentaire streamingdienst.',
    };
  }
  if (d.includes('amazon.') || d.includes('amazonaws.com')) {
    return {
      service: 'Amazon / AWS Cloud',
      category: 'app',
      categoryLabel: 'Cloud / Shopping',
      tone: 'neutral',
      explanation: 'Amazon app of een webdienst gehost op Amazon AWS.',
    };
  }
  if (d.includes('apple.com') || d.includes('icloud.com') || d.includes('mzstatic.com')) {
    return {
      service: 'Apple / iOS',
      category: 'system',
      categoryLabel: 'Apple Systeem',
      tone: 'sky',
      explanation: 'Apple iCloud, App Store, pushmeldingen of systeemdiensten.',
    };
  }
  if (
    d.includes('googleapis.com') ||
    d.includes('gstatic.com') ||
    d.includes('google.com') ||
    d.includes('mtalk.google')
  ) {
    const isPush = d.includes('mtalk') || d.includes('connectivitycheck') || d.includes('clients');
    const isSpeech = d.includes('geller-pa') || d.includes('spot-pa');
    return {
      service: 'Google / Android',
      category: 'system',
      categoryLabel: isSpeech ? 'Google Assistent' : isPush ? 'Android Systeem' : 'Google Diensten',
      tone: 'sky',
      explanation: isSpeech
        ? 'Google Spraak/Assistent of Android locatie- & contextdiensten.'
        : isPush
          ? 'Android internetcontrole en pushmeldingen voor apps.'
          : 'Google Zoeken, Play Store of Google API-verkeer.',
    };
  }

  const parts = d.split('.').filter(Boolean);
  const baseName = parts.length >= 2 ? parts[parts.length - 2] : d || 'Onbekend';
  const prettyBrand = baseName.charAt(0).toUpperCase() + baseName.slice(1);

  if (/ad[sx]?|banner|bid|promo|sponsor/.test(d)) {
    return {
      service: prettyBrand,
      category: 'ads',
      categoryLabel: 'Mogelijke Reclame',
      tone: 'rose',
      explanation: 'Domeinnaam wijst op advertentie- of campagne-aanvragen.',
    };
  }
  if (/track|pixel|metric|analytic|telemetry|log|stat|crash|event/.test(d)) {
    return {
      service: prettyBrand,
      category: 'telemetry',
      categoryLabel: 'Telemetrie / Logs',
      tone: 'amber',
      explanation: 'Achtergrond-statistieken, logs of gebruiksmeting van een app of website.',
    };
  }

  return {
    service: prettyBrand,
    category: 'app',
    categoryLabel: 'App / Website',
    tone: 'neutral',
    explanation: `Normale netwerkverbinding met ${baseName}.`,
  };
}

export function summarizeDeviceActivity(logs: ClientAdGuardLog[]): DeviceActivitySummary {
  const byService = new Map<string, DeviceServiceGroup>();

  const adTimestamps: number[] = [];
  const appEvents: Array<{ service: string; ts: number; domain: string }> = [];

  for (const log of logs) {
    const intel = classifyDomain(log.domain);
    const existing = byService.get(intel.service);
    if (existing) {
      existing.total += 1;
      if (log.blocked) existing.blocked += 1;
    } else {
      byService.set(intel.service, {
        service: intel.service,
        categoryLabel: intel.categoryLabel,
        tone: intel.tone,
        total: 1,
        blocked: log.blocked ? 1 : 0,
        explanation: intel.explanation,
      });
    }

    const ts = Date.parse(log.timestamp);
    if (!Number.isNaN(ts)) {
      if (intel.category === 'ads') {
        adTimestamps.push(ts);
      } else if (
        (intel.category === 'app' || intel.category === 'media') &&
        !['Amazon / AWS Cloud', 'WhatsApp', 'Microsoft Outlook / Mail', 'Netflix'].includes(
          intel.service
        )
      ) {
        appEvents.push({ service: intel.service, ts, domain: log.domain });
      }
    }
  }

  const services = Array.from(byService.values()).sort(
    (a, b) => b.blocked - a.blocked || b.total - a.total
  );

  // Correlate app calls that occurred within +-120s of an ad request
  const correlatedApps = new Map<string, { count: number; sampleTime: string }>();
  for (const ev of appEvents) {
    const hasNearbyAd = adTimestamps.some((adTs) => Math.abs(adTs - ev.ts) <= 120_000);
    if (hasNearbyAd) {
      const prev = correlatedApps.get(ev.service);
      if (!prev) {
        correlatedApps.set(ev.service, {
          count: 1,
          sampleTime: new Date(ev.ts).toLocaleTimeString('nl-NL', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        });
      } else {
        prev.count += 1;
      }
    }
  }

  const insights: string[] = [];
  const serviceNames = new Set(services.map((s) => s.service));

  const corrList = Array.from(correlatedApps.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 3);
  if (corrList.length > 0 && adTimestamps.length > 0) {
    const namesText = corrList
      .map(([name, info]) => `${name} (${info.sampleTime})`)
      .join(', ');
    insights.push(
      `Tijdscorrelatie (binnen ±2 min rondom reclame-aanvragen): ${namesText} — grote kans dat deze app(s) de advertenties oproepen.`
    );
  }

  const adSdks = [
    'AppLovin',
    'Metica (Game Ads)',
    'Moloco Ads',
    'BidMachine Ads',
    'Game Ad Network',
  ].filter((n) => serviceNames.has(n));
  if (adSdks.length > 0) {
    const adBlocked = services
      .filter((s) => adSdks.includes(s.service))
      .reduce((sum, s) => sum + s.blocked, 0);
    insights.push(
      `Reclame-SDK's (${adBlocked}× geblokkeerd via ${adSdks.join(' + ')}): hoort bij een gratis game of beloningsapp (zoals Macadam) die doorlopend advertenties probeert voor te laden.`
    );
  }

  if (serviceNames.has('Mapbox')) {
    insights.push(
      'Mapbox gedetecteerd: kaarttelemetrie van een app met kaartweergave (bijv. Macadam, Polarsteps, OV, weer of navigatie).'
    );
  }

  const socialApps = ['WhatsApp', 'Snapchat', 'Instagram', 'Meta / Facebook', 'TikTok'].filter((n) =>
    serviceNames.has(n)
  );
  if (socialApps.length > 0) {
    insights.push(`Actieve communicatie & social media: ${socialApps.join(', ')}.`);
  }

  if (insights.length === 0 && services.length > 0) {
    const top = services[0];
    insights.push(
      `Meeste activiteit komt van ${top.service} (${top.total}× gezien${top.blocked > 0 ? `, waarvan ${top.blocked}× geblokkeerd` : ''}).`
    );
  }

  return { insights, services };
}
