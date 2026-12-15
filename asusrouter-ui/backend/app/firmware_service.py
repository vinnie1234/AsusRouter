from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
from typing import Optional
import xml.etree.ElementTree as ET

import httpx

from .models import FirmwareStatus


VERSION_RE = re.compile(r"(\d+\.\d+(?:\.\d+)*(?:_\d+)?)")


def _parse_version_tuple(ver: str | None) -> tuple[int, ...]:
    """Normalize ASUS/Merlin versions like '3.0.0.4.388.13_2', '3004.388.13_2', '388.13_2'."""
    if not ver:
        return ()
    m = VERSION_RE.search(ver)
    if not m:
        return ()
    token = m.group(1)
    parts = [int(p) for p in re.split(r"[._]", token) if p.isdigit()]
    if not parts:
        return ()

    # Canonicalize 3.0.0.4.X -> [3004, X], 3.0.0.6.X -> [3006, X]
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
    """Checks latest official Asuswrt-Merlin release for RT-AX88U / RT-AX88U_PRO."""

    def __init__(self) -> None:
        self._cached: Optional[FirmwareStatus] = None
        self._cached_at: Optional[datetime] = None

    async def check(
        self,
        model: str,
        current_version: str,
        web_ui_url: str,
        force: bool = False,
    ) -> FirmwareStatus:
        now = datetime.now(timezone.utc)
        if (
            not force
            and self._cached is not None
            and self._cached_at is not None
            and (now - self._cached_at) < timedelta(hours=6)
        ):
            updated = self._cached.model_copy()
            updated.current_version = current_version
            updated.update_available = _is_newer(updated.latest_version, current_version)
            updated.web_upgrade_url = f"{web_ui_url}/Advanced_FirmwareUpgrade_Content.asp"
            return updated

        sf_model = "RT-AX88U_PRO" if "PRO" in model.upper() else "RT-AX88U"
        rss_url = f"https://sourceforge.net/projects/asuswrt-merlin/rss?path=/{sf_model}/Release"
        folder_url = f"https://sourceforge.net/projects/asuswrt-merlin/files/{sf_model}/Release/"
        upgrade_url = f"{web_ui_url}/Advanced_FirmwareUpgrade_Content.asp"

        latest_version: str | None = None
        download_url = folder_url
        release_notes: str | None = None
        source = "sourceforge"
        err: str | None = None

        try:
            async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
                resp = await client.get(rss_url)
                resp.raise_for_status()
                root = ET.fromstring(resp.text)
                candidates: list[tuple[tuple[int, ...], str, str]] = []
                for item in root.findall("./channel/item"):
                    title = (item.findtext("title") or "").strip()
                    link = (item.findtext("link") or "").strip()
                    if not title.lower().endswith(".zip"):
                        continue
                    m = VERSION_RE.search(title)
                    if m:
                        ver = m.group(1)
                        candidates.append((_parse_version_tuple(ver), ver, link or folder_url))

                if candidates:
                    candidates.sort(key=lambda x: x[0], reverse=True)
                    _, latest_version, download_url = candidates[0]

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

        status = FirmwareStatus(
            model=sf_model,
            current_version=current_version,
            is_merlin=True,
            latest_version=latest_version,
            update_available=_is_newer(latest_version, current_version),
            release_url="https://www.asuswrt-merlin.net/changelog-388",
            download_url=download_url,
            release_notes=release_notes,
            web_upgrade_url=upgrade_url,
            checked_at=now.isoformat(),
            source=source,
            error=err,
        )
        self._cached = status
        self._cached_at = now
        return status
