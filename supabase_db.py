import os
import threading
from datetime import datetime, timezone

try:
    from supabase import create_client, Client
except ImportError:
    create_client = None
    Client = None


class SupabaseManager:
    """Manages optional Supabase persistence with graceful fallback to in-memory mode."""

    def __init__(self):
        self.url = os.environ.get("SUPABASE_URL", "").strip()
        self.key = os.environ.get("SUPABASE_KEY", "").strip()
        self.client = None
        self.last_error = None
        self._lock = threading.Lock()
        self._last_sync = {}
        self._init_client()

    def _init_client(self):
        if not self.url or not self.key or create_client is None:
            return
        try:
            self.client = create_client(self.url, self.key)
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
        }

    def sync_vehicle_and_telemetry(self, lorry: dict, lat: float, lng: float, min_interval_sec: int = 10):
        """Upsert vehicle state and insert a telemetry log at most once per min_interval_sec."""
        if not self.is_connected():
            return

        vid = lorry.get("vehicle_id")
        now_ts = datetime.now(timezone.utc).timestamp()
        with self._lock:
            last = self._last_sync.get(vid, 0)
            if now_ts - last < min_interval_sec:
                return
            self._last_sync[vid] = now_ts

        def _worker():
            try:
                now_iso = datetime.now(timezone.utc).isoformat()
                vehicle_row = {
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
                    "alert_level": lorry.get("alert_level"),
                    "temp_front": lorry.get("temp_front"),
                    "temp_mid": lorry.get("temp_mid"),
                    "temp_rear": lorry.get("temp_rear"),
                    "humidity": lorry.get("humidity"),
                    "speed_kmh": lorry.get("speed_kmh"),
                    "battery_percent": lorry.get("battery_percent"),
                    "door_status": lorry.get("door_status"),
                    "lat": lat,
                    "lng": lng,
                    "updated_at": now_iso,
                }
                self.client.table("vehicles").upsert(vehicle_row, on_conflict="vehicle_id").execute()

                telemetry_row = {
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
                    "recorded_at": now_iso,
                }
                self.client.table("telemetry_logs").insert(telemetry_row).execute()

                alert_level = lorry.get("alert_level", "No Alert")
                if alert_level and alert_level != "No Alert":
                    self.client.table("alerts").insert({
                        "vehicle_id": vid,
                        "alert_level": alert_level,
                        "message": f"{lorry.get('name')} ({vid}): {lorry.get('condition')} - Mid Temp {lorry.get('temp_mid')}°C",
                        "temp_mid": lorry.get("temp_mid"),
                        "resolved": False,
                        "created_at": now_iso,
                    }).execute()
            except Exception as exc:
                self.last_error = str(exc)

        threading.Thread(target=_worker, daemon=True).start()


db = SupabaseManager()
