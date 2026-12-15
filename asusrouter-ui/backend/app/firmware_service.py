from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
from typing import Optional
import xml.etree.ElementTree as ET

import httpx

from .models import FirmwareStatus


VERSION_RE = re.compile(r"(\d+\.\d+(?:\.\d+)*(?:_\d+)?)")

ZENWIFI_MAP: dict[str, str] = {
    "ZENWIFI_XT8": "XT8",
    "ZENWIFI_PRO_XT12": "XT12",
    "ZENWIFI XT8": "XT8",
    "ZENWIFI PRO XT12": "XT12",
}


def _candidate_merlin_folders(model: str) -> list[str]:
    """Generate likely SourceForge release folder names for any Asuswrt-Merlin model."""
    raw = (model or "").strip()
    if not raw or raw.upper() in ("AUTO", "ASUS ROUTER", "UNKNOWN"):
        return []

    up = raw.upper().replace("-", "-").strip()
    underscored = re.sub(r"\s+", "_", up)
    candidates: list[str] = []

    if underscored in ZENWIFI_MAP:
        candidates.append(ZENWIFI_MAP[underscored])

    # Common ASUS variants: "RT-AX88U Pro" -> "RT-AX88U_PRO"
    if "PRO" in underscored and "_PRO" not in underscored:
        pro_norm = re.sub(r"PRO$", "_PRO", underscored).replace("__", "_")
        candidates.append(pro_norm)

    candidates.append(underscored)
    if underscored.endswith("_PRO"):
        candidates.append(underscored[:-4] + "_Pro")

    # Deduplicate preserving order
    seen: set[str] = set()
    return [c for c in candidates if not (c in seen or seen.add(c))]


def _parse_version_tuple(ver: str | None) -> tuple[int, ...]:
    """Normalize ASUS/Merlin versions like '3.0.0.4.388.13_2', '3.0.0.6.102.3_0', '388.13_2'."""
    if not ver:
        return ()
    m = VERSION_RE.search(ver)
    if not m:
        return ()
    token = m.group(1)
    parts = [int(p) for p in re.split(r"[._]", token) if p.isdigit()]
    if not parts:
        return ()

    if len(parts) >= 5 and parts[0] == 3 and parts[1] == 0 and parts[2] == 0 and parts[3] in (4, 6):
        parts = [3000 + parts[3], *parts[4:]]
    elif parts[0] in (384, 386, 388):
        parts = [3004, *parts]
    elif parts[0] == 102:
        parts = [3006, *parts]

    return tuple(parts)


def _is_newer(latest: str | None, current: str | None) -> bool:
    lt = _parse_version_tuple(latest)
    ct = _parse_version_tuple(current)
    if not lt or not ct:
        return False
    max_len = max(len(lt), len(ct))
    lt_pad = lt + (0,) * (max_len - len(lt))
    ct_pad = ct + (0,) * (max_len - len(ct))
    return lt_pad > ct_pad


class FirmwareService:
    """Checks latest official Asuswrt-Merlin release dynamically for any supported Merlin model."""

    def __init__(self) -> None:
        self._cached: Optional[FirmwareStatus] = None
        self._cached_at: Optional[datetime] = None
        self._cached_model: str = ""

    async def check(
        self,
        model: str,
        current_version: str,
        web_ui_url: str,
        force: bool = False,
    ) -> FirmwareStatus:
        now = datetime.now(timezone.utc)
        candidates = _candidate_merlin_folders(model)
        primary_model = candidates[0] if candidates else (model or "ASUS Merlin")

        if (
            not force
            and self._cached is not None
            and self._cached_at is not None
            and self._cached_model == primary_model
            and (now - self._cached_at) < timedelta(hours=6)
        ):
            updated = self._cached.model_copy()
            updated.current_version = current_version
            updated.update_available = _is_newer(updated.latest_version, current_version)
            updated.web_upgrade_url = f"{web_ui_url}/Advanced_FirmwareUpgrade_Content.asp"
            return updated

        upgrade_url = f"{web_ui_url}/Advanced_FirmwareUpgrade_Content.asp"
        latest_version: str | None = None
        resolved_model = primary_model
        download_url = (
            f"https://sourceforge.net/projects/asuswrt-merlin/files/{primary_model}/Release/"
            if candidates
            else "https://www.asuswrt-merlin.net/download"
        )
        release_notes: str | None = None
        source = "sourceforge"
        err: str | None = None

        if candidates:
            try:
                async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
                    for folder in candidates:
                        rss_url = f"https://sourceforge.net/projects/asuswrt-merlin/rss?path=/{folder}/Release"
                        try:
                            resp = await client.get(rss_url)
                            if resp.status_code != 200:
                                continue
                            root = ET.fromstring(resp.text)
                            found: list[tuple[tuple[int, ...], str, str]] = []
                            for item in root.findall("./channel/item"):
                                title = (item.findtext("title") or "").strip()
                                link = (item.findtext("link") or "").strip()
                                if not title.lower().endswith(".zip"):
                                    continue
                                m = VERSION_RE.search(title)
                                if m:
                                    ver = m.group(1)
                                    found.append(
                                        (
                                            _parse_version_tuple(ver),
                                            ver,
                                            link or f"https://sourceforge.net/projects/asuswrt-merlin/files/{folder}/Release/",
                                        )
                                    )
                            if found:
                                found.sort(key=lambda x: x[0], reverse=True)
                                _, latest_version, download_url = found[0]
                                resolved_model = folder
                                break
                        except Exception:
                            continue

                    try:
                        gh_resp = await client.get(
                            "https://api.github.com/repos/RMerl/asuswrt-merlin.ng/releases/latest",
                            headers={"Accept": "application/vnd.github+json"},
                        )
                        if gh_resp.status_code == 200:
                            gh_json = gh_resp.json()
                            body = gh_json.get("body") or ""
                            if body:
                                release_notes = body[:1800]
                    except Exception:
                        pass
            except Exception as exc:
                err = f"Kon updateserver niet bereiken ({exc})"

        ver_tuple = _parse_version_tuple(current_version)
        if ver_tuple and ver_tuple[0] == 3006:
            changelog_url = "https://www.asuswrt-merlin.net/changelog-3006"
        elif ver_tuple and len(ver_tuple) >= 2 and ver_tuple[1] == 386:
            changelog_url = "https://www.asuswrt-merlin.net/changelog-386"
        else:
            changelog_url = "https://www.asuswrt-merlin.net/changelog-388"

        status = FirmwareStatus(
            model=resolved_model,
            current_version=current_version,
            is_merlin=True,
            latest_version=latest_version,
            update_available=_is_newer(latest_version, current_version),
            release_url=changelog_url,
            download_url=download_url,
            release_notes=release_notes,
            web_upgrade_url=upgrade_url,
            checked_at=now.isoformat(),
            source=source,
            error=err,
        )
        self._cached = status
        self._cached_at = now
        self._cached_model = primary_model
        return status
