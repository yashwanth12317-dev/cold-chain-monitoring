"""Saves the owner's fleet to Supabase: the latest state of each lorry, every reading, and a log of alerts.

The tables can't be changed with the app's public key. Everything goes through the functions in
supabase_fleet.sql, which need APP_STORE_SECRET (see store.py). Without it nothing is saved and
the site works from memory.
"""
import queue
import threading
import time
from datetime import datetime, timezone

from store import StoreError, store

READING = ("temp_front", "temp_mid", "temp_rear", "humidity", "speed_kmh", "battery_percent", "door_status", "condition")
# The driver, phone and cargo value stay out: other websites may read this table.
VEHICLE = READING + ("name", "product", "cargo_load_kg", "route_name", "status_label", "alert_level")


class SupabaseManager:
    """Writes go through ONE background thread fed by a queue, so the live simulation never waits for the network."""

    def __init__(self):
        self.last_error = None
        self.saved_rows = 0
        self.failed_rows = 0
        self._lock = threading.Lock()
        self._last_sync = {}
        self._queue = queue.Queue(maxsize=2000)
        self._writer = None

    def is_connected(self) -> bool:
        return store.mode == "supabase"

    def status(self) -> dict:
        return {
            "configured": bool(store.url and store.key),
            "connected": self.is_connected(),
            "error": self.last_error,
            "saved_rows": self.saved_rows,
            "failed_rows": self.failed_rows,
            "queued": self._queue.qsize(),
        }

    # ---------------------------------------------------------------- writer thread
    def _writer_loop(self):
        while True:
            name, params = self._queue.get()
            for attempt in range(3):
                try:
                    store._rpc(name, **params)
                    self.saved_rows += 1
                    self.last_error = None
                    break
                except StoreError as exc:
                    self.last_error = f"{name}: {exc}"
                    time.sleep(1 + attempt)
            else:
                self.failed_rows += 1

    def _enqueue(self, name, **params):
        with self._lock:
            if self._writer is None or not self._writer.is_alive():
                self._writer = threading.Thread(target=self._writer_loop, daemon=True)
                self._writer.start()
        try:
            self._queue.put_nowait((name, params))
        except queue.Full:
            self.failed_rows += 1
            self.last_error = "write queue full: Supabase unreachable?"

    # ---------------------------------------------------------------- reads
    def fetch_history(self, vehicle_id: str, since_iso: str, limit: int = 1000):
        """Return the saved readings of one lorry after since_iso, oldest first.

        Returns None when Supabase isn't available (caller falls back to memory)."""
        if not self.is_connected():
            return None
        try:
            return store._rpc("fleet_history", p_vehicle=vehicle_id, p_since=since_iso, p_limit=limit)
        except StoreError as exc:
            self.last_error = f"history read: {exc}"
            return None

    # ---------------------------------------------------------------- public API
    def sync_vehicle_and_telemetry(self, lorry: dict, min_interval_sec: int = 10, force: bool = False):
        """Save a lorry's state and a reading at most once per min_interval_sec.
        force=True (real sensor readings) skips the throttle so every reading is stored."""
        if not self.is_connected():
            return
        vid, now_ts = lorry["vehicle_id"], time.time()
        with self._lock:
            if not force and now_ts - self._last_sync.get(vid, 0) < min_interval_sec:
                return
            self._last_sync[vid] = now_ts
        self._enqueue("fleet_save", p_vehicle=vid, p_data={
            **{k: lorry.get(k) for k in VEHICLE}, "lat": lorry.get("gps_lat"), "lng": lorry.get("gps_lng"),
            "source": lorry.get("data_source", "simulated"), "at": datetime.now(timezone.utc).isoformat()})

    def log_alert(self, alert: dict):
        if self.is_connected():
            self._enqueue("fleet_alert", p_vehicle=alert["vehicle_id"], p_level=alert["alert_level"],
                          p_message=f"{alert['condition']}. {alert['event_class']}", p_temp=alert["temp_mid"])


db = SupabaseManager()
