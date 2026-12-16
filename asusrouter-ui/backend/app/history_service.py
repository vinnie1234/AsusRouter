from __future__ import annotations

from datetime import datetime, timedelta, timezone
import ipaddress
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
    HistoryOverviewResponse,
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


def _is_external_routable_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str.strip())
    except ValueError:
        return False
    return not (
        ip_obj.is_private
        or ip_obj.is_multicast
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_unspecified
        or str(ip_obj) == "255.255.255.255"
    )


def range_to_timedelta(range_key: str) -> timedelta:
    mapping = {
        "live": timedelta(minutes=15),
        "1h": timedelta(hours=1),
        "6h": timedelta(hours=6),
        "24h": timedelta(hours=24),
        "7d": timedelta(days=7),
        "30d": timedelta(days=30),
    }
    return mapping.get((range_key or "1h").lower(), timedelta(hours=24))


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
                CREATE INDEX IF NOT EXISTS idx_dest_last ON device_destinations(last_seen DESC);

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

    @staticmethod
    def _downsample_wan_rows(rows: list[sqlite3.Row], max_points: int = 120) -> list[TelemetryPoint]:
        if not rows:
            return []
        if len(rows) <= max_points:
            return [
                TelemetryPoint(
                    timestamp=r["ts"],
                    rx_mbps=round(float(r["rx_mbps"] or 0), 2),
                    tx_mbps=round(float(r["tx_mbps"] or 0), 2),
                    cpu_percent=round(float(r["cpu_percent"] or 0), 1),
                    ram_percent=round(float(r["ram_percent"] or 0), 1),
                    temp_cpu=r["temp_cpu"],
                    clients_online=int(r["clients_online"] or 0),
                    latency_ms=r["latency_ms"],
                    gateway_ms=r["gateway_ms"],
                    google_ms=r["google_ms"],
                    microsoft_ms=r["microsoft_ms"],
                    healthy=bool(r["healthy"]),
                )
                for r in rows
            ]

        bucket_size = len(rows) / max_points
        out: list[TelemetryPoint] = []
        for i in range(max_points):
            start = int(i * bucket_size)
            end = max(start + 1, int((i + 1) * bucket_size))
            chunk = rows[start:end]
            if not chunk:
                continue

            def _avg(key: str) -> float | None:
                vals = [float(r[key]) for r in chunk if r[key] is not None]
                return round(sum(vals) / len(vals), 2) if vals else None

            out.append(
                TelemetryPoint(
                    timestamp=chunk[len(chunk) // 2]["ts"],
                    rx_mbps=_avg("rx_mbps") or 0.0,
                    tx_mbps=_avg("tx_mbps") or 0.0,
                    cpu_percent=round(_avg("cpu_percent") or 0.0, 1),
                    ram_percent=round(_avg("ram_percent") or 0.0, 1),
                    temp_cpu=_avg("temp_cpu"),
                    clients_online=max(int(r["clients_online"] or 0) for r in chunk),
                    latency_ms=_avg("latency_ms"),
                    gateway_ms=_avg("gateway_ms"),
                    google_ms=_avg("google_ms"),
                    microsoft_ms=_avg("microsoft_ms"),
                    healthy=all(bool(r["healthy"]) for r in chunk),
                )
            )
        return out

    def get_history_overview(self, range_key: str = "1h") -> HistoryOverviewResponse:
        cutoff_iso = (datetime.now(timezone.utc) - range_to_timedelta(range_key)).isoformat()
        with self._lock, self._connect() as conn:
            wan_rows = conn.execute(
                """
                SELECT ts, rx_mbps, tx_mbps, cpu_percent, ram_percent, temp_cpu,
                       clients_online, latency_ms, gateway_ms, google_ms, microsoft_ms, healthy
                FROM wan_samples
                WHERE ts >= ?
                ORDER BY ts ASC
                """,
                (cutoff_iso,),
            ).fetchall()

            dest_rows = conn.execute(
                """
                SELECT dst_ip, hostname, service_label, org_hint, protocol,
                       bytes_down, bytes_up, hit_count
                FROM device_destinations
                WHERE last_seen >= ?
                ORDER BY (bytes_down + bytes_up) DESC, hit_count DESC
                """,
                (cutoff_iso,),
            ).fetchall()

            st_rows = conn.execute(
                """
                SELECT ts, download_mbps, upload_mbps, latency_ms, server
                FROM speedtests
                WHERE ts >= ?
                ORDER BY id DESC
                LIMIT 25
                """,
                (cutoff_iso,),
            ).fetchall()

        points = self._downsample_wan_rows(wan_rows, max_points=120)
        rx_vals = [float(r["rx_mbps"] or 0) for r in wan_rows]
        tx_vals = [float(r["tx_mbps"] or 0) for r in wan_rows]
        lat_vals = [float(r["latency_ms"]) for r in wan_rows if r["latency_ms"] is not None]
        healthy_cnt = sum(1 for r in wan_rows if r["healthy"])

        traffic = self._aggregate_destinations_to_traffic(dest_rows)
        total_down_bytes, total_up_bytes = self._integrate_wan_bytes(wan_rows)
        speedtests = [
            SpeedTestResult(
                timestamp=r["ts"],
                download_mbps=r["download_mbps"],
                upload_mbps=r["upload_mbps"],
                latency_ms=r["latency_ms"],
                server=r["server"],
            )
            for r in st_rows
        ]

        return HistoryOverviewResponse(
            range=range_key,
            telemetry=points,
            traffic=traffic,
            speedtests=speedtests,
            avg_rx_mbps=round(sum(rx_vals) / len(rx_vals), 2) if rx_vals else 0.0,
            peak_rx_mbps=round(max(rx_vals), 2) if rx_vals else 0.0,
            avg_tx_mbps=round(sum(tx_vals) / len(tx_vals), 2) if tx_vals else 0.0,
            peak_tx_mbps=round(max(tx_vals), 2) if tx_vals else 0.0,
            avg_latency_ms=round(sum(lat_vals) / len(lat_vals), 1) if lat_vals else None,
            uptime_pct=round((healthy_cnt / len(wan_rows)) * 100.0, 1) if wan_rows else 100.0,
            samples_count=len(wan_rows),
            total_down_bytes=total_down_bytes,
            total_up_bytes=total_up_bytes,
        )

    @staticmethod
    def _integrate_wan_bytes(rows: list[sqlite3.Row]) -> tuple[int, int]:
        if not rows:
            return 0, 0
        down = 0.0
        up = 0.0
        prev_dt: datetime | None = None
        prev_rx = 0.0
        prev_tx = 0.0
        for r in rows:
            rx = max(0.0, float(r["rx_mbps"] or 0.0))
            tx = max(0.0, float(r["tx_mbps"] or 0.0))
            try:
                cur_dt = datetime.fromisoformat(str(r["ts"]).replace("Z", "+00:00"))
            except Exception:
                cur_dt = None
            if prev_dt is not None and cur_dt is not None:
                dt_sec = min(120.0, max(1.0, (cur_dt - prev_dt).total_seconds()))
                down += ((prev_rx + rx) * 0.5) * 125_000.0 * dt_sec
                up += ((prev_tx + tx) * 0.5) * 125_000.0 * dt_sec
            elif len(rows) == 1:
                down += rx * 125_000.0 * 15.0
                up += tx * 125_000.0 * 15.0
            prev_dt = cur_dt
            prev_rx = rx
            prev_tx = tx
        return int(round(down)), int(round(up))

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

    @staticmethod
    def _aggregate_destinations_to_traffic(rows: list[sqlite3.Row]) -> TrafficOverview:
        grouped: dict[str, dict] = {}
        for r in rows:
            dst_ip = str(r["dst_ip"] or "")
            if not _is_external_routable_ip(dst_ip):
                continue
            app_name = str(r["org_hint"] or r["service_label"] or r["hostname"] or dst_ip)
            cat_name = str(r["service_label"] or r["protocol"] or "Network")
            if app_name == "Lokaal LAN":
                continue
            slot = grouped.setdefault(
                app_name,
                {"category": cat_name, "down": 0, "up": 0, "hits": 0},
            )
            slot["down"] += int(r["bytes_down"] or 0)
            slot["up"] += int(r["bytes_up"] or 0)
            slot["hits"] += int(r["hit_count"] or 0)

        sorted_apps = sorted(
            grouped.items(),
            key=lambda kv: (kv[1]["down"] + kv[1]["up"], kv[1]["hits"]),
            reverse=True,
        )[:15]

        apps: list[TrafficAppEntry] = []
        tot_down = 0
        tot_up = 0
        for name, vals in sorted_apps:
            d = vals["down"]
            u = vals["up"]
            tot_down += d
            tot_up += u
            apps.append(
                TrafficAppEntry(
                    name=name,
                    category=vals["category"],
                    bytes_down=d,
                    bytes_up=u,
                    total_bytes=d + u,
                    sessions=vals["hits"],
                )
            )
        return TrafficOverview(
            source="conntrack",
            total_down_bytes=tot_down,
            total_up_bytes=tot_up,
            apps=apps,
        )

    def get_conntrack_traffic_overview(self, since_hours: int | None = None) -> TrafficOverview:
        with self._lock, self._connect() as conn:
            if since_hours is not None:
                cutoff = (datetime.now(timezone.utc) - timedelta(hours=since_hours)).isoformat()
                rows = conn.execute(
                    """
                    SELECT dst_ip, hostname, service_label, org_hint, protocol,
                           bytes_down, bytes_up, hit_count
                    FROM device_destinations
                    WHERE last_seen >= ?
                    """,
                    (cutoff,),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT dst_ip, hostname, service_label, org_hint, protocol,
                           bytes_down, bytes_up, hit_count
                    FROM device_destinations
                    """
                ).fetchall()
        return self._aggregate_destinations_to_traffic(rows)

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
                cutoff_30d = (now_dt - timedelta(days=30)).isoformat()
                cutoff_90d = (now_dt - timedelta(days=90)).isoformat()
                conn.execute("DELETE FROM device_events WHERE ts < ?", (cutoff_30d,))
                conn.execute("DELETE FROM device_samples WHERE ts < ?", (cutoff_30d,))
                conn.execute("DELETE FROM device_destinations WHERE last_seen < ?", (cutoff_30d,))
                conn.execute("DELETE FROM wan_samples WHERE ts < ?", (cutoff_30d,))
                conn.execute("DELETE FROM speedtests WHERE ts < ?", (cutoff_90d,))

    def record_destinations(
        self,
        mac: str,
        entries: Iterable[ClientConnectionEntry],
        accumulate_bytes: bool = False,
    ) -> None:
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
                    int(e.bytes_down or 0),
                    int(e.bytes_up or 0),
                )
            )
        if not rows:
            return

        bytes_expr_down = (
            "device_destinations.bytes_down + excluded.bytes_down"
            if accumulate_bytes
            else "MAX(device_destinations.bytes_down, excluded.bytes_down)"
        )
        bytes_expr_up = (
            "device_destinations.bytes_up + excluded.bytes_up"
            if accumulate_bytes
            else "MAX(device_destinations.bytes_up, excluded.bytes_up)"
        )

        with self._lock, self._connect() as conn:
            conn.executemany(
                f"""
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
                    bytes_down = {bytes_expr_down},
                    bytes_up = {bytes_expr_up}
                """,
                rows,
            )

    def get_client_history(
        self, mac: str, range_key: str = "24h"
    ) -> tuple[list[ClientEventEntry], list[ClientSamplePoint], list[ClientDestinationHistory]]:
        mac_up = mac.upper()
        cutoff = (datetime.now(timezone.utc) - range_to_timedelta(range_key)).isoformat()
        with self._lock, self._connect() as conn:
            ev_rows = conn.execute(
                "SELECT ts, event_type, summary FROM device_events WHERE mac = ? AND ts >= ? ORDER BY ts DESC LIMIT 80",
                (mac_up, cutoff),
            ).fetchall()
            smp_rows = conn.execute(
                "SELECT ts, rssi, link_mbps, rx_mbps, tx_mbps FROM device_samples WHERE mac = ? AND ts >= ? ORDER BY ts ASC",
                (mac_up, cutoff),
            ).fetchall()
            dst_rows = conn.execute(
                """
                SELECT dst_ip, hostname, service_label, org_hint, protocol, dst_port,
                       first_seen, last_seen, hit_count, bytes_down, bytes_up
                FROM device_destinations
                WHERE mac = ? AND last_seen >= ?
                ORDER BY (bytes_down + bytes_up) DESC, last_seen DESC
                LIMIT 60
                """,
                (mac_up, cutoff),
            ).fetchall()

        if len(smp_rows) > 80:
            step = len(smp_rows) / 80
            smp_rows = [smp_rows[int(i * step)] for i in range(80)]

        events = [ClientEventEntry(timestamp=r["ts"], event_type=r["event_type"], summary=r["summary"]) for r in ev_rows]
        samples = [
            ClientSamplePoint(
                timestamp=r["ts"],
                rssi=r["rssi"],
                link_mbps=r["link_mbps"],
                rx_mbps=r["rx_mbps"] or 0.0,
                tx_mbps=r["tx_mbps"] or 0.0,
            )
            for r in smp_rows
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
