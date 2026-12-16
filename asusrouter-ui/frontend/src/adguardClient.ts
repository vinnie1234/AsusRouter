import type {
  AdGuardBlockedLog,
  AdGuardClientStat,
  AdGuardDomainStat,
  AdGuardSummary,
  ClientDevice,
} from './types';

async function fetchJson(url: string): Promise<Record<string, unknown> | null> {
  const resp = await fetch(url, { credentials: 'include' });
  if (!resp.ok) return null;
  return (await resp.json()) as Record<string, unknown>;
}

export async function fetchAdGuardViaIngress(
  ingressEntry: string,
  clients: ClientDevice[]
): Promise<AdGuardSummary> {
  const base = ingressEntry.replace(/\/+$/, '');
  const status = await fetchJson(`${base}/control/status`);
  if (!status) {
    throw new Error('AdGuard Ingress niet bereikbaar in huidige sessie.');
  }

  const [stats, filtering, safebrowsing, querylog] = await Promise.all([
    fetchJson(`${base}/control/stats`),
    fetchJson(`${base}/control/filtering/status`),
    fetchJson(`${base}/control/safebrowsing/status`),
    fetchJson(`${base}/control/querylog?limit=25&response_status=blocked`),
  ]);

  const ipToName = new Map<string, string>();
  for (const c of clients) {
    if (c.ip && c.name) {
      ipToName.set(c.ip, c.name);
    }
  }

  const st = stats ?? {};
  const totalQueries = Number(st.num_dns_queries ?? 0);
  const blockedFiltering = Number(st.num_blocked_filtering ?? 0);
  const blockedSb = Number(st.num_replaced_safebrowsing ?? 0);
  const blockedParental = Number(st.num_replaced_parental ?? 0);
  const blockedTotal = blockedFiltering + blockedSb + blockedParental;
  const ratio =
    totalQueries > 0 ? Math.round((blockedTotal / totalQueries) * 1000) / 10 : 0;

  const filters = Array.isArray(filtering?.filters)
    ? (filtering.filters as Array<{ enabled?: boolean; rules_count?: number }>)
    : [];
  const rulesCount = filters
    .filter((f) => f.enabled)
    .reduce((acc, f) => acc + Number(f.rules_count ?? 0), 0);

  const avgSec = Number(st.avg_processing_time ?? 0);

  const rawTopDomains = Array.isArray(st.top_blocked_domains)
    ? (st.top_blocked_domains as Array<Record<string, number>>)
    : [];
  const topDomains: AdGuardDomainStat[] = rawTopDomains.slice(0, 10).flatMap((entry) => {
    const first = Object.entries(entry)[0];
    return first ? [{ domain: first[0], count: Number(first[1] ?? 0) }] : [];
  });

  const rawTopClients = Array.isArray(st.top_clients)
    ? (st.top_clients as Array<Record<string, number>>)
    : [];
  const topClients: AdGuardClientStat[] = rawTopClients.slice(0, 10).flatMap((entry) => {
    const first = Object.entries(entry)[0];
    if (!first) return [];
    const ip = first[0];
    return [
      {
        name: ipToName.get(ip) ?? ip,
        ip,
        queries: Number(first[1] ?? 0),
        blocked: 0,
      },
    ];
  });

  const rawLogs = Array.isArray(querylog?.data)
    ? (querylog.data as Array<Record<string, unknown>>)
    : [];
  const recentBlocked: AdGuardBlockedLog[] = rawLogs.slice(0, 25).map((item) => {
    const q = (item.question as Record<string, unknown>) ?? {};
    const cInfo = (item.client_info as Record<string, unknown>) ?? {};
    const rules = Array.isArray(item.rules)
      ? (item.rules as Array<Record<string, unknown> | string>)
      : [];
    const firstRule = rules[0];
    const ruleText =
      typeof firstRule === 'string'
        ? firstRule
        : String(firstRule?.text ?? item.rule ?? '');
    const clientIp = String(item.client ?? '');
    const clientName =
      String(cInfo.name ?? '') || ipToName.get(clientIp) || clientIp;
    return {
      timestamp: String(item.time ?? ''),
      domain: String(q.name ?? ''),
      client: clientName,
      reason: String(item.reason ?? 'FilteredBlackList'),
      rule: ruleText,
    };
  });

  const hourlyQueries = Array.isArray(st.dns_queries)
    ? (st.dns_queries as number[]).map((x) => Number(x ?? 0))
    : [];
  const hourlyBlocked = Array.isArray(st.blocked_filtering)
    ? (st.blocked_filtering as number[]).map((x) => Number(x ?? 0))
    : [];

  return {
    available: true,
    running: Boolean(status.running ?? true),
    protection_enabled: Boolean(status.protection_enabled ?? false),
    safebrowsing_enabled: Boolean(safebrowsing?.enabled ?? false),
    version: String(status.version ?? ''),
    ingress_entry: base,
    total_queries: totalQueries,
    blocked_filtering: blockedFiltering,
    blocked_safebrowsing: blockedSb,
    blocked_parental: blockedParental,
    blocked_total: blockedTotal,
    blocked_ratio_pct: ratio,
    rules_count: rulesCount,
    avg_processing_ms: Math.round(avgSec * 10000) / 10,
    hourly_queries: hourlyQueries,
    hourly_blocked: hourlyBlocked,
    top_blocked_domains: topDomains,
    top_clients: topClients,
    recent_blocked: recentBlocked,
  };
}

export async function toggleAdGuardViaIngress(
  ingressEntry: string,
  enabled: boolean
): Promise<void> {
  const base = ingressEntry.replace(/\/+$/, '');
  const resp = await fetch(`${base}/control/protection`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  if (resp.ok) return;

  const dnsResp = await fetch(`${base}/control/dns_info`, { credentials: 'include' });
  const dnsCur = dnsResp.ok ? ((await dnsResp.json()) as Record<string, unknown>) : {};
  dnsCur.protection_enabled = enabled;
  const updateResp = await fetch(`${base}/control/dns_config`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dnsCur),
  });
  if (!updateResp.ok) {
    throw new Error(`AdGuard toggle mislukt (${updateResp.status})`);
  }
}
