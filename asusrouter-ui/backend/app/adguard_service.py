from __future__ import annotations

import os
from typing import Any

import httpx

from .config import AppConfig
from .models import (
    AdGuardBlockedLog,
    AdGuardClientStat,
    AdGuardDomainStat,
    AdGuardSummary,
)


class AdGuardService:
    """Fetches live DNS/ad-block telemetry from AdGuard Home (via HA Supervisor Ingress or explicit URL)."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self._cached_base_url: str | None = None
        self._cached_is_ingress: bool = False
        self._ingress_session: str | None = None
        self._last_resolve_error: str | None = None
        self._discovered_ingress_entry: str | None = None

    async def get_summary(self) -> AdGuardSummary:
        if self.config.effective_demo_mode:
            return AdGuardSummary()

        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(4.0, connect=2.5), verify=False) as client:
                base, is_ingress = await self._resolve_target(client)
                if not base:
                    return AdGuardSummary(
                        available=False,
                        ingress_entry=self._discovered_ingress_entry,
                        error=self._last_resolve_error or "AdGuard Home add-on niet gevonden in Home Assistant.",
                    )

                status = await self._get_json(client, base, "/control/status", is_ingress)
                if status is None:
                    self._invalidate_cache()
                    return AdGuardSummary(
                        available=False,
                        ingress_entry=self._discovered_ingress_entry,
                        error="AdGuard Home API is tijdelijk niet bereikbaar.",
                    )

                stats = await self._get_json(client, base, "/control/stats", is_ingress) or {}
                filtering = await self._get_json(client, base, "/control/filtering/status", is_ingress) or {}
                safebrowsing = await self._get_json(client, base, "/control/safebrowsing/status", is_ingress) or {}
                querylog = await self._get_json(
                    client, base, "/control/querylog?limit=25&response_status=blocked", is_ingress
                ) or {}

                summary = self._build_summary(status, stats, filtering, safebrowsing, querylog)
                summary.ingress_entry = self._discovered_ingress_entry
                return summary
        except Exception as exc:
            self._invalidate_cache()
            return AdGuardSummary(
                available=False,
                ingress_entry=self._discovered_ingress_entry,
                error=str(exc),
            )

    async def set_protection(self, enabled: bool) -> AdGuardSummary:
        async with httpx.AsyncClient(timeout=httpx.Timeout(5.0, connect=2.5), verify=False) as client:
            base, is_ingress = await self._resolve_target(client)
            if not base:
                raise RuntimeError("AdGuard Home is niet bereikbaar vanuit ASUS Router Studio.")

            ok = await self._post_json(client, base, "/control/protection", {"enabled": enabled}, is_ingress)
            if not ok:
                dns_cur = await self._get_json(client, base, "/control/dns_info", is_ingress) or {}
                dns_cur["protection_enabled"] = enabled
                ok = await self._post_json(client, base, "/control/dns_config", dns_cur, is_ingress)
            if not ok:
                raise RuntimeError("AdGuard Home bescherming wijzigen is mislukt.")

        return await self.get_summary()

    def _invalidate_cache(self) -> None:
        self._cached_base_url = None
        self._ingress_session = None

    async def _resolve_target(self, client: httpx.AsyncClient) -> tuple[str | None, bool]:
        self._last_resolve_error = None
        if self.config.adguard_url.strip():
            return self.config.adguard_url.strip().rstrip("/"), False

        if self._cached_base_url:
            return self._cached_base_url, self._cached_is_ingress

        token = os.getenv("SUPERVISOR_TOKEN", "").strip()
        if not token:
            self._last_resolve_error = "Geen SUPERVISOR_TOKEN beschikbaar en adguard_url is leeg."
            return None, False

        sup_headers = {"Authorization": f"Bearer {token}"}
        try:
            slug: str | None = None
            addons_resp = await client.get("http://supervisor/addons", headers=sup_headers)
            if addons_resp.status_code == 200:
                addons = addons_resp.json().get("data", {}).get("addons", [])
                match = next(
                    (
                        a
                        for a in addons
                        if "adguard" in str(a.get("slug", "")).lower()
                        or "adguard" in str(a.get("name", "")).lower()
                    ),
                    None,
                )
                if match:
                    slug = str(match["slug"])
            else:
                direct_info = await client.get("http://supervisor/addons/a0d7b954_adguard/info", headers=sup_headers)
                if direct_info.status_code == 200:
                    slug = "a0d7b954_adguard"
                else:
                    self._last_resolve_error = (
                        f"Supervisor /addons gaf HTTP {addons_resp.status_code}."
                    )
                    return None, False

            if not slug:
                self._last_resolve_error = "AdGuard Home add-on niet gevonden in Home Assistant."
                return None, False

            info_resp = await client.get(f"http://supervisor/addons/{slug}/info", headers=sup_headers)
            if info_resp.status_code != 200:
                self._last_resolve_error = f"Supervisor info voor {slug} gaf HTTP {info_resp.status_code}."
                return None, False
            info = info_resp.json().get("data", {})
            ingress_entry = str(info.get("ingress_entry") or "").rstrip("/")
            ingress_port = int(info.get("ingress_port") or 0)
            ip_addr = str(info.get("ip_address") or "").strip()

            candidates: list[tuple[str, bool]] = []
            if ingress_entry:
                if not ingress_entry.startswith("/"):
                    ingress_entry = f"/{ingress_entry}"
                self._discovered_ingress_entry = ingress_entry
                await self._ensure_ingress_session(client, token)
                candidates.append((f"http://supervisor/core{ingress_entry}", True))
                candidates.append((f"http://172.30.32.1:8123{ingress_entry}", True))
                candidates.append((f"http://homeassistant:8123{ingress_entry}", True))
            if ip_addr and ingress_port:
                candidates.append((f"http://{ip_addr}:{ingress_port}", False))
            if ingress_port:
                candidates.append((f"http://127.0.0.1:{ingress_port}", False))
                candidates.append((f"http://172.30.32.1:{ingress_port}", False))

            probe_errors: list[str] = []
            for base_url, needs_ingress in candidates:
                try:
                    probe, status_code = await self._probe_status(client, base_url, needs_ingress)
                    if probe is not None:
                        self._cached_base_url = base_url
                        self._cached_is_ingress = needs_ingress
                        return base_url, needs_ingress
                    probe_errors.append(f"{base_url} -> HTTP {status_code}")
                except Exception as probe_exc:
                    probe_errors.append(f"{base_url} -> {type(probe_exc).__name__}: {probe_exc}")
            self._last_resolve_error = "AdGuard probes mislukt: " + " | ".join(probe_errors[:4])
        except Exception as exc:
            self._last_resolve_error = f"AdGuard lookup fout: {exc}"
            return None, False

        return None, False

    async def _ensure_ingress_session(self, client: httpx.AsyncClient, token: str) -> str | None:
        if self._ingress_session:
            return self._ingress_session
        try:
            resp = await client.post(
                "http://supervisor/ingress/session",
                headers={"Authorization": f"Bearer {token}"},
                json={},
            )
            if resp.status_code == 200:
                sess = resp.json().get("data", {}).get("session")
                if sess:
                    self._ingress_session = str(sess)
                    return self._ingress_session
        except Exception:
            return None
        return None

    def _auth_kwargs(self, is_ingress: bool, cookie_only: bool = False) -> dict[str, Any]:
        headers: dict[str, str] = {}
        kwargs: dict[str, Any] = {}
        token = os.getenv("SUPERVISOR_TOKEN", "").strip()
        if is_ingress:
            if token and not cookie_only:
                headers["Authorization"] = f"Bearer {token}"
            if self._ingress_session:
                headers["Cookie"] = f"ingress_session={self._ingress_session}"
        elif self.config.adguard_username and self.config.adguard_password:
            kwargs["auth"] = (self.config.adguard_username, self.config.adguard_password)
        if headers:
            kwargs["headers"] = headers
        return kwargs

    async def _probe_status(
        self,
        client: httpx.AsyncClient,
        base: str,
        is_ingress: bool,
    ) -> tuple[dict[str, Any] | None, int]:
        url = f"{base}/control/status"
        resp = await client.get(url, **self._auth_kwargs(is_ingress))
        if is_ingress and resp.status_code in (401, 403):
            resp2 = await client.get(url, **self._auth_kwargs(True, cookie_only=True))
            if resp2.status_code == 200:
                resp = resp2
        if resp.status_code != 200:
            return None, resp.status_code
        try:
            data = resp.json()
            return (data if isinstance(data, dict) else None), resp.status_code
        except Exception:
            return None, resp.status_code

    async def _get_json(
        self,
        client: httpx.AsyncClient,
        base: str,
        path: str,
        is_ingress: bool,
    ) -> dict[str, Any] | None:
        url = f"{base}{path}"
        resp = await client.get(url, **self._auth_kwargs(is_ingress))
        if is_ingress and resp.status_code in (401, 403):
            resp_cookie = await client.get(url, **self._auth_kwargs(True, cookie_only=True))
            if resp_cookie.status_code == 200:
                resp = resp_cookie
            else:
                token = os.getenv("SUPERVISOR_TOKEN", "").strip()
                self._ingress_session = None
                if token and await self._ensure_ingress_session(client, token):
                    resp = await client.get(url, **self._auth_kwargs(is_ingress))
        if resp.status_code != 200:
            return None
        try:
            return resp.json()
        except Exception:
            return None

    async def _post_json(
        self,
        client: httpx.AsyncClient,
        base: str,
        path: str,
        payload: dict[str, Any],
        is_ingress: bool,
    ) -> bool:
        url = f"{base}{path}"
        resp = await client.post(url, json=payload, **self._auth_kwargs(is_ingress))
        if is_ingress and resp.status_code in (401, 403):
            resp_cookie = await client.post(url, json=payload, **self._auth_kwargs(True, cookie_only=True))
            if 200 <= resp_cookie.status_code < 300:
                return True
            token = os.getenv("SUPERVISOR_TOKEN", "").strip()
            self._ingress_session = None
            if token and await self._ensure_ingress_session(client, token):
                resp = await client.post(url, json=payload, **self._auth_kwargs(is_ingress))
        return 200 <= resp.status_code < 300

    @staticmethod
    def _build_summary(
        status: dict[str, Any],
        stats: dict[str, Any],
        filtering: dict[str, Any],
        safebrowsing: dict[str, Any],
        querylog: dict[str, Any],
    ) -> AdGuardSummary:
        total_queries = int(stats.get("num_dns_queries") or 0)
        blocked_filtering = int(stats.get("num_blocked_filtering") or 0)
        blocked_sb = int(stats.get("num_replaced_safebrowsing") or 0)
        blocked_parental = int(stats.get("num_replaced_parental") or 0)
        blocked_total = blocked_filtering + blocked_sb + blocked_parental
        ratio = round((blocked_total / total_queries) * 100.0, 1) if total_queries > 0 else 0.0

        filters = filtering.get("filters") or []
        rules_count = sum(int(f.get("rules_count") or 0) for f in filters if f.get("enabled"))
        avg_sec = float(stats.get("avg_processing_time") or 0.0)

        top_domains: list[AdGuardDomainStat] = []
        for entry in (stats.get("top_blocked_domains") or [])[:10]:
            if isinstance(entry, dict) and entry:
                dom, cnt = next(iter(entry.items()))
                top_domains.append(AdGuardDomainStat(domain=str(dom), count=int(cnt or 0)))

        top_clients: list[AdGuardClientStat] = []
        for entry in (stats.get("top_clients") or [])[:10]:
            if isinstance(entry, dict) and entry:
                cli, cnt = next(iter(entry.items()))
                top_clients.append(AdGuardClientStat(name=str(cli), ip=str(cli), queries=int(cnt or 0)))

        recent_blocked: list[AdGuardBlockedLog] = []
        for item in (querylog.get("data") or [])[:25]:
            q = item.get("question") or {}
            c_info = item.get("client_info") or {}
            rules = item.get("rules") or []
            rule_text = ""
            if isinstance(rules, list) and rules:
                first_rule = rules[0]
                rule_text = str(first_rule.get("text") or "") if isinstance(first_rule, dict) else str(first_rule)
            elif item.get("rule"):
                rule_text = str(item.get("rule"))

            client_ip = str(item.get("client") or "")
            client_name = str(c_info.get("name") or client_ip)
            recent_blocked.append(
                AdGuardBlockedLog(
                    timestamp=str(item.get("time") or ""),
                    domain=str(q.get("name") or ""),
                    client=client_name,
                    reason=str(item.get("reason") or "FilteredBlackList"),
                    rule=rule_text,
                )
            )

        return AdGuardSummary(
            available=True,
            running=bool(status.get("running", True)),
            protection_enabled=bool(status.get("protection_enabled", False)),
            safebrowsing_enabled=bool(safebrowsing.get("enabled", False)),
            version=str(status.get("version") or ""),
            total_queries=total_queries,
            blocked_filtering=blocked_filtering,
            blocked_safebrowsing=blocked_sb,
            blocked_parental=blocked_parental,
            blocked_total=blocked_total,
            blocked_ratio_pct=ratio,
            rules_count=rules_count,
            avg_processing_ms=round(avg_sec * 1000.0, 1),
            hourly_queries=[int(x or 0) for x in (stats.get("dns_queries") or [])],
            hourly_blocked=[int(x or 0) for x in (stats.get("blocked_filtering") or [])],
            top_blocked_domains=top_domains,
            top_clients=top_clients,
            recent_blocked=recent_blocked,
        )
