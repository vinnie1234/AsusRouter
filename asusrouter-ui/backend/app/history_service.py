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
    SpeedTestResult,
    TelemetryPoint,
    TrafficAppEntry,
    TrafficOverview,
)


def _default_db_path() -> Path:
    data_dir = Path("/data")
    if data_dir.exists() and data_dir.is_dir():
        return data_dir / "asusrouter_history.db"
    return Path(__file__).resolve().parent.parent / "asusrouter_history.db"


class HistoryService:
    """Persistent SQLite store for WAN telemetry, speedtests, device events & traffic identification."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or _default_db_path()
        self._lock = threading.Lock()
        self._prev_clients: dict[str, ClientDevice] = {}
        self._last_sample_at: float = 0.0
        self._last_wan_sample_at: float = 0.0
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

                CREATE TABLE IF NOT EXISTS wan_samples (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts TEXT NOT NULL,
                    rx_mbps REAL NOT NULL,
                    tx_mbps REAL NOT NULL,
                    cpu_percent REAL NOT NULL,
                    ram_percent REAL NOT NULL,
                    temp_cpu REAL,
                    clients_online INTEGER NOT NULL,
                    latency_ms REAL,
                    gateway_ms REAL,
                    google_ms REAL,
                    microsoft_ms REAL,
                    healthy INTEGER NOT NULL DEFAULT 1
                );
                CREATE INDEX IF NOT EXISTS idx_wan_ts ON wan_samples(ts DESC);

                CREATE TABLE IF NOT EXISTS speedtests (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts TEXT NOT NULL,
                    download_mbps REAL NOT NULL,
                    upload_mbps REAL NOT NULL,
                    latency_ms REAL,
                    server TEXT NOT NULL
                );
                """
            )

    def record_wan_sample(self, point: TelemetryPoint, mono_now: float) -> None:
        if (mono_now - self._last_wan_sample_at) < 15.0:
            return
        self._last_wan_sample_at = mono_now
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO wan_samples (
                    ts, rx_mbps, tx_mbps, cpu_percent, ram_percent, temp_cpu,
                    clients_online, latency_ms, gateway_ms, google_ms, microsoft_ms, healthy
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    point.timestamp,
                    point.rx_mbps,
                    point.tx_mbps,
                    point.cpu_percent,
                    point.ram_percent,
                    point.temp_cpu,
                    point.clients_online,
                    point.latency_ms,
                    point.gateway_ms,
                    point.google_ms,
                    point.microsoft_ms,
                    1 if point.healthy else 0,
                ),
            )

    def get_recent_wan_history(self, limit: int = 180) -> list[TelemetryPoint]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                """
                SELECT ts, rx_mbps, tx_mbps, cpu_percent, ram_percent, temp_cpu,
                       clients_online, latency_ms, gateway_ms, google_ms, microsoft_ms, healthy
                FROM wan_samples
                ORDER BY ts DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [
            TelemetryPoint(
                timestamp=r["ts"],
                rx_mbps=r["rx_mbps"],
                tx_mbps=r["tx_mbps"],
                cpu_percent=r["cpu_percent"],
                ram_percent=r["ram_percent"],
                temp_cpu=r["temp_cpu"],
                clients_online=r["clients_online"],
                latency_ms=r["latency_ms"],
                gateway_ms=r["gateway_ms"],
                google_ms=r["google_ms"],
                microsoft_ms=r["microsoft_ms"],
                healthy=bool(r["healthy"]),
            )
            for r in reversed(rows)
        ]

    def record_speedtest(self, res: SpeedTestResult) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "INSERT INTO speedtests (ts, download_mbps, upload_mbps, latency_ms, server) VALUES (?, ?, ?, ?, ?)",
                (res.timestamp, res.download_mbps, res.upload_mbps, res.latency_ms, res.server),
            )

    def get_last_speedtest(self) -> SpeedTestResult | None:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT ts, download_mbps, upload_mbps, latency_ms, server FROM speedtests ORDER BY id DESC LIMIT 1"
            ).fetchone()
        if not row:
            return None
        return SpeedTestResult(
            timestamp=row["ts"],
            download_mbps=row["download_mbps"],
            upload_mbps=row["upload_mbps"],
            latency_ms=row["latency_ms"],
            server=row["server"],
        )

    def get_conntrack_traffic_overview(self) -> TrafficOverview:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    COALESCE(org_hint, service_label, hostname, dst_ip) AS app_name,
                    COALESCE(service_label, protocol) AS cat_name,
                    SUM(bytes_down) AS down_b,
                    SUM(bytes_up) AS up_b,
                    SUM(hit_count) AS hits
                FROM device_destinations
                GROUP BY app_name
                ORDER BY (down_b + up_b) DESC, hits DESC
                LIMIT 12
                """
            ).fetchall()

        apps: list[TrafficAppEntry] = []
        tot_down = 0
        tot_up = 0
        for r in rows:
            d = int(r["down_b"] or 0)
            u = int(r["up_b"] or 0)
            tot_down += d
            tot_up += u
            apps.append(
                TrafficAppEntry(
                    name=str(r["app_name"]),
                    category=str(r["cat_name"] or "Network"),
                    bytes_down=d,
                    bytes_up=u,
                    total_bytes=d + u,
                    sessions=int(r["hits"] or 0),
                )
            )
        return TrafficOverview(
            source="conntrack",
            total_down_bytes=tot_down,
            total_up_bytes=tot_up,
            apps=apps,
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
                elif (
                    c.online
                    and prev.connection_type != c.connection_type
                    and c.connection_type not in ("unknown", "offline")
                ):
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
                cutoff_7d = (now_dt - timedelta(days=7)).isoformat()
                cutoff_24h = (now_dt - timedelta(hours=24)).isoformat()
                conn.execute("DELETE FROM device_events WHERE ts < ?", (cutoff_7d,))
                conn.execute("DELETE FROM device_samples WHERE ts < ?", (cutoff_7d,))
                conn.execute("DELETE FROM device_destinations WHERE last_seen < ?", (cutoff_7d,))
                conn.execute("DELETE FROM wan_samples WHERE ts < ?", (cutoff_24h,))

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
