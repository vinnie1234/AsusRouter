from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sqlite3
import threading
from typing import Iterable

from .models import (
    ClientConnectionEntry,
    ClientDestinationHistory,
    ClientDevice,
    ClientEventEntry,
    ClientSamplePoint,
)


def _default_db_path() -> Path:
    data_dir = Path("/data")
    if data_dir.exists() and data_dir.is_dir():
        return data_dir / "asusrouter_history.db"
    return Path(__file__).resolve().parent.parent / "asusrouter_history.db"


class HistoryService:
    """Lightweight local SQLite store for per-device events, telemetry, and destination history."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or _default_db_path()
        self._lock = threading.Lock()
        self._prev_clients: dict[str, ClientDevice] = {}
        self._last_sample_at: float = 0.0
        self._last_prune_at: float = 0.0
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS device_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    mac TEXT NOT NULL,
                    ts TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    summary TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_events_mac_ts ON device_events(mac, ts DESC);

                CREATE TABLE IF NOT EXISTS device_samples (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    mac TEXT NOT NULL,
                    ts TEXT NOT NULL,
                    rssi INTEGER,
                    link_mbps REAL,
                    rx_mbps REAL,
                    tx_mbps REAL
                );
                CREATE INDEX IF NOT EXISTS idx_samples_mac_ts ON device_samples(mac, ts DESC);

                CREATE TABLE IF NOT EXISTS device_destinations (
                    mac TEXT NOT NULL,
                    dst_key TEXT NOT NULL,
                    dst_ip TEXT NOT NULL,
                    hostname TEXT,
                    service_label TEXT,
                    org_hint TEXT,
                    protocol TEXT NOT NULL,
                    dst_port TEXT NOT NULL,
                    first_seen TEXT NOT NULL,
                    last_seen TEXT NOT NULL,
                    hit_count INTEGER NOT NULL DEFAULT 1,
                    bytes_down INTEGER NOT NULL DEFAULT 0,
                    bytes_up INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (mac, dst_key)
                );
                CREATE INDEX IF NOT EXISTS idx_dest_mac_last ON device_destinations(mac, last_seen DESC);
                """
            )

    def record_clients_snapshot(self, clients: list[ClientDevice], mono_now: float) -> None:
        now_dt = datetime.now(timezone.utc)
        now_iso = now_dt.isoformat()
        events_to_insert: list[tuple[str, str, str, str]] = []
        samples_to_insert: list[tuple[str, str, int | None, float | None, float, float]] = []

        take_sample = (mono_now - self._last_sample_at) >= 15.0
        if take_sample:
            self._last_sample_at = mono_now

        for c in clients:
            prev = self._prev_clients.get(c.mac)
            if prev is None:
                if c.online:
                    events_to_insert.append(
                        (c.mac, now_iso, "online", f"Actief gedetecteerd ({c.connection_type}, {c.ip})")
                    )
            else:
                if prev.online != c.online:
                    events_to_insert.append(
                        (
                            c.mac,
                            now_iso,
                            "online" if c.online else "offline",
                            f"Verbonden ({c.connection_type}, {c.ip})" if c.online else "Offline gegaan",
                        )
                    )
                elif c.online and prev.connection_type != c.connection_type and c.connection_type not in ("unknown", "offline"):
                    events_to_insert.append(
                        (
                            c.mac,
                            now_iso,
                            "band",
                            f"Verbinding gewisseld: {prev.connection_type} → {c.connection_type}",
                        )
                    )
                if prev.ip != c.ip and c.ip != "—" and prev.ip != "—":
                    events_to_insert.append((c.mac, now_iso, "ip", f"IP gewijzigd: {prev.ip} → {c.ip}"))
                if prev.blocked != c.blocked:
                    events_to_insert.append(
                        (c.mac, now_iso, "block", "Internet geblokkeerd" if c.blocked else "Internet hervat")
                    )

            self._prev_clients[c.mac] = c

            if take_sample and c.online:
                link_val = c.tx_rate_mbps or c.rx_rate_mbps or (c.rx_mbps if c.rx_mbps > 0 else None)
                samples_to_insert.append((c.mac, now_iso, c.rssi, link_val, c.rx_mbps, c.tx_mbps))

        if not events_to_insert and not samples_to_insert:
            return

        with self._lock, self._connect() as conn:
            if events_to_insert:
                conn.executemany(
                    "INSERT INTO device_events (mac, ts, event_type, summary) VALUES (?, ?, ?, ?)",
                    events_to_insert,
                )
            if samples_to_insert:
                conn.executemany(
                    "INSERT INTO device_samples (mac, ts, rssi, link_mbps, rx_mbps, tx_mbps) VALUES (?, ?, ?, ?, ?, ?)",
                    samples_to_insert,
                )

            if (mono_now - self._last_prune_at) >= 600.0:
                self._last_prune_at = mono_now
                cutoff = (now_dt - timedelta(days=7)).isoformat()
                conn.execute("DELETE FROM device_events WHERE ts < ?", (cutoff,))
                conn.execute("DELETE FROM device_samples WHERE ts < ?", (cutoff,))
                conn.execute("DELETE FROM device_destinations WHERE last_seen < ?", (cutoff,))

    def record_destinations(self, mac: str, entries: Iterable[ClientConnectionEntry]) -> None:
        mac_up = mac.upper()
        now_iso = datetime.now(timezone.utc).isoformat()
        rows = []
        for e in entries:
            dst_key = f"{e.protocol}:{e.dst_ip}:{e.dst_port}"
            rows.append(
                (
                    mac_up,
                    dst_key,
                    e.dst_ip,
                    e.hostname,
                    e.service_label,
                    e.org_hint,
                    e.protocol,
                    e.dst_port,
                    now_iso,
                    now_iso,
                    e.bytes_down or 0,
                    e.bytes_up or 0,
                )
            )
        if not rows:
            return

        with self._lock, self._connect() as conn:
            conn.executemany(
                """
                INSERT INTO device_destinations (
                    mac, dst_key, dst_ip, hostname, service_label, org_hint,
                    protocol, dst_port, first_seen, last_seen, hit_count, bytes_down, bytes_up
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                ON CONFLICT(mac, dst_key) DO UPDATE SET
                    hostname = COALESCE(excluded.hostname, device_destinations.hostname),
                    service_label = COALESCE(excluded.service_label, device_destinations.service_label),
                    org_hint = COALESCE(excluded.org_hint, device_destinations.org_hint),
                    last_seen = excluded.last_seen,
                    hit_count = device_destinations.hit_count + 1,
                    bytes_down = MAX(device_destinations.bytes_down, excluded.bytes_down),
                    bytes_up = MAX(device_destinations.bytes_up, excluded.bytes_up)
                """,
                rows,
            )

    def get_client_history(
        self, mac: str
    ) -> tuple[list[ClientEventEntry], list[ClientSamplePoint], list[ClientDestinationHistory]]:
        mac_up = mac.upper()
        with self._lock, self._connect() as conn:
            ev_rows = conn.execute(
                "SELECT ts, event_type, summary FROM device_events WHERE mac = ? ORDER BY ts DESC LIMIT 40",
                (mac_up,),
            ).fetchall()
            smp_rows = conn.execute(
                "SELECT ts, rssi, link_mbps, rx_mbps, tx_mbps FROM device_samples WHERE mac = ? ORDER BY ts DESC LIMIT 60",
                (mac_up,),
            ).fetchall()
            dst_rows = conn.execute(
                """
                SELECT dst_ip, hostname, service_label, org_hint, protocol, dst_port,
                       first_seen, last_seen, hit_count, bytes_down, bytes_up
                FROM device_destinations
                WHERE mac = ?
                ORDER BY last_seen DESC
                LIMIT 40
                """,
                (mac_up,),
            ).fetchall()

        events = [ClientEventEntry(timestamp=r["ts"], event_type=r["event_type"], summary=r["summary"]) for r in ev_rows]
        samples = [
            ClientSamplePoint(
                timestamp=r["ts"],
                rssi=r["rssi"],
                link_mbps=r["link_mbps"],
                rx_mbps=r["rx_mbps"] or 0.0,
                tx_mbps=r["tx_mbps"] or 0.0,
            )
            for r in reversed(smp_rows)
        ]
        destinations = [
            ClientDestinationHistory(
                dst_ip=r["dst_ip"],
                hostname=r["hostname"],
                service_label=r["service_label"],
                org_hint=r["org_hint"],
                protocol=r["protocol"],
                dst_port=r["dst_port"],
                first_seen=r["first_seen"],
                last_seen=r["last_seen"],
                hit_count=r["hit_count"],
                bytes_down=r["bytes_down"],
                bytes_up=r["bytes_up"],
            )
            for r in dst_rows
        ]
        return events, samples, destinations
