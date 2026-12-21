import os
import queue
import threading
import time
from datetime import datetime, timezone

try:
    from supabase import create_client, Client, ClientOptions
except ImportError:
    create_client = None
    Client = None
    ClientOptions = None

# Seconds to wait for Supabase before giving up. The SDK default is 120 s, which can
# hold a web thread (or the single writer thread) for two minutes when Supabase is slow.
DB_TIMEOUT_SEC = float(os.environ.get("SUPABASE_TIMEOUT_SEC", "10"))


def _make_client(url, key):
    if ClientOptions is not None:
        return create_client(url, key, options=ClientOptions(postgrest_client_timeout=DB_TIMEOUT_SEC))
    return create_client(url, key)


class SupabaseManager:
    """Manages optional Supabase persistence with graceful fallback to in-memory mode.

    Writes go through ONE background writer thread fed by a queue. The Supabase client
    shares a single HTTP/2 connection, and concurrent writes from many threads were
    getting dropped (ConnectionTerminated), so rows are now saved one after another.
    """

    def __init__(self):
        self.url = os.environ.get("SUPABASE_URL", "").strip()
        self.key = os.environ.get("SUPABASE_KEY", "").strip()
        self.client = None
        self.last_error = None
        self.saved_rows = 0
        self.failed_rows = 0
        self._lock = threading.Lock()
        self._last_sync = {}
        self._last_alert = {}
        self._queue = queue.Queue(maxsize=2000)
        self._writer = None
        self._read_client = None
        self._init_client()

    def _init_client(self):
        if not self.url or not self.key or create_client is None:
            return
        try:
            self.client = _make_client(self.url, self.key)
            self.last_error = None
        except Exception as exc:
            self.client = None
            self.last_error = str(exc)

    def is_connected(self) -> bool:
        return self.client is not None

    def status(self) -> dict:
        return {
            "configured": bool(self.url and self.key),
            "connected": self.is_connected(),
            "sdk_installed": create_client is not None,
            "error": self.last_error,
            "saved_rows": self.saved_rows,
            "failed_rows": self.failed_rows,
            "queued": self._queue.qsize(),
            "writer_alive": bool(self._writer and self._writer.is_alive()),
        }

    # ---------------------------------------------------------------- writer thread
    def _ensure_writer(self):
        if self._writer is None or not self._writer.is_alive():
            self._writer = threading.Thread(target=self._writer_loop, daemon=True)
            self._writer.start()

    def _writer_loop(self):
        while True:
            table, op, row = self._queue.get()
            for attempt in range(3):
                try:
                    if self.client is None:
                        raise RuntimeError("no Supabase client")
                    if op == "upsert":
                        self.client.table(table).upsert(row, on_conflict="vehicle_id").execute()
                    else:
                        self.client.table(table).insert(row).execute()
                    self.saved_rows += 1
                    self.last_error = None
                    break
                except Exception as exc:
                    self.last_error = f"{table}: {exc}"
                    time.sleep(1 + attempt)
                    if attempt == 0:
                        self._init_client()  # fresh connection after a protocol error
            else:
                self.failed_rows += 1

    def _enqueue(self, table, op, row):
        try:
            self._queue.put_nowait((table, op, row))
        except queue.Full:
            self.failed_rows += 1
            self.last_error = "write queue full — Supabase unreachable?"

    # ---------------------------------------------------------------- reads
    def fetch_history(self, vehicle_id: str, since_iso: str, limit: int = 1000):
        """Return telemetry_logs rows for one lorry recorded after since_iso, oldest first.

        Uses its own client so reads never share the writer thread's HTTP/2 connection.
        Returns None when Supabase isn't available (caller falls back to memory)."""
        if not self.is_connected():
            return None
        try:
            with self._lock:
                if self._read_client is None:
                    self._read_client = _make_client(self.url, self.key)
                client = self._read_client
            res = (client.table("telemetry_logs")
                   .select("temp_front,temp_mid,temp_rear,humidity,door_status,source,recorded_at")
                   .eq("vehicle_id", vehicle_id)
                   .gte("recorded_at", since_iso)
                   .order("recorded_at", desc=True)
                   .limit(limit)
                   .execute())
            return list(reversed(res.data or []))
        except Exception as exc:
            self.last_error = f"history read: {exc}"
            with self._lock:
                self._read_client = None  # reconnect next time
            return None

    # ---------------------------------------------------------------- public API
    def sync_vehicle_and_telemetry(self, lorry: dict, lat: float = None, lng: float = None,
                                   min_interval_sec: int = 10, force: bool = False):
        """Upsert vehicle state and insert a telemetry log at most once per min_interval_sec.
        force=True (real sensor readings) skips the throttle so every reading is stored."""
        if not self.is_connected():
            return

        lorry = dict(lorry)  # snapshot: the simulator keeps mutating the original
        if lat is None:
            lat = lorry.get("gps_lat")
        if lng is None:
            lng = lorry.get("gps_lng")
        vid = lorry.get("vehicle_id")
        now_ts = time.time()
        with self._lock:
            last = self._last_sync.get(vid, 0)
            if not force and now_ts - last < min_interval_sec:
                return
            self._last_sync[vid] = now_ts
            # Only log an alert row when a lorry's alert level changes, not on every sync
            alert_level = lorry.get("alert_level", "No Alert")
            new_alert = alert_level != self._last_alert.get(vid, "No Alert")
            self._last_alert[vid] = alert_level

        self._ensure_writer()
        now_iso = datetime.now(timezone.utc).isoformat()
        source = lorry.get("data_source", "simulated")

        self._enqueue("vehicles", "upsert", {
            "vehicle_id": vid,
            "name": lorry.get("name"),
            "driver": lorry.get("driver"),
            "driver_phone": lorry.get("driver_phone"),
            "product": lorry.get("product"),
            "cargo_load_kg": lorry.get("cargo_load_kg"),
            "cargo_val_inr": lorry.get("cargo_val_inr"),
            "route_name": lorry.get("route_name"),
            "status_label": lorry.get("status_label"),
            "condition": lorry.get("condition"),
            "alert_level": alert_level,
            "temp_front": lorry.get("temp_front"),
            "temp_mid": lorry.get("temp_mid"),
            "temp_rear": lorry.get("temp_rear"),
            "humidity": lorry.get("humidity"),
            "speed_kmh": lorry.get("speed_kmh"),
            "battery_percent": lorry.get("battery_percent"),
            "door_status": lorry.get("door_status"),
            "lat": lat,
            "lng": lng,
            "source": source,
            "updated_at": now_iso,
        })

        self._enqueue("telemetry_logs", "insert", {
            "vehicle_id": vid,
            "temp_front": lorry.get("temp_front"),
            "temp_mid": lorry.get("temp_mid"),
            "temp_rear": lorry.get("temp_rear"),
            "humidity": lorry.get("humidity"),
            "speed_kmh": lorry.get("speed_kmh"),
            "battery_percent": lorry.get("battery_percent"),
            "door_status": lorry.get("door_status"),
            "lat": lat,
            "lng": lng,
            "condition": lorry.get("condition"),
            "source": source,
            "recorded_at": now_iso,
        })

        if new_alert and alert_level and alert_level != "No Alert":
            self._enqueue("alerts", "insert", {
                "vehicle_id": vid,
                "alert_level": alert_level,
                "message": f"{lorry.get('name')} ({vid}): {lorry.get('condition')} - Mid Temp {lorry.get('temp_mid')}°C",
                "temp_mid": lorry.get("temp_mid"),
                "resolved": False,
                "created_at": now_iso,
            })


db = SupabaseManager()
