"""Permanent storage for what people enter in the browser: trucks, trips, warehouses and accounts,
and each space's alerts.

Each account's records are kept apart by the code in front of their id (see `Scope` and spaces.py).

On Render the rows live in Supabase (see supabase_app_records.sql) and need APP_STORE_SECRET.
On a laptop without Supabase they go to a local file, app_data.json (git-ignored).
Everything is read once at start-up and kept in memory; each change is saved before it is shown.
"""
import json
from concurrent.futures import ThreadPoolExecutor
import os
import threading
import time

import requests

TIMEOUT_SEC = 10
RETRY_SEC = 15
PAGE_ROWS = 1000   # Supabase returns at most this many rows per call


class StoreError(Exception):
    """Saving failed; nothing was changed."""


class Scope:
    """The records of one space. The owner's ids are plain; a member's are saved as "<code>/<id>"."""
    KINDS = ("truck", "trip", "warehouse", "alerts")

    def __init__(self, store, code):
        self.store, self.code, self.prefix = store, code, f"{code}/" if code else ""
        self.read()

    def read(self):
        mine = (lambda rid: rid.startswith(self.prefix)) if self.code else (lambda rid: "/" not in rid)
        self.records = {kind: {rid[len(self.prefix):]: data for rid, data in list(self.store.records[kind].items()) if mine(rid)}
                        for kind in self.KINDS}

    def put(self, kind, rid, data):
        self.store.put(kind, self.prefix + rid, data)
        self.records[kind][rid] = data

    def delete_all(self):
        for kind, rows in self.records.items():
            for rid in list(rows):
                self.store.delete(kind, self.prefix + rid)
                del rows[rid]
        if self.store.mode == "supabase":
            self.store._rpc("space_readings_delete", p_space=self.code)


class Store:
    def __init__(self):
        self.url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
        self.key = os.environ.get("SUPABASE_KEY", "").strip()
        self.secret = os.environ.get("APP_STORE_SECRET", "").strip()
        self.file = os.environ.get("APP_STORE_FILE") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "app_data.json")
        # Render's disk is wiped on every deploy, so never pretend to save there.
        self.mode = ("supabase" if self.url and self.key and self.secret
                     else "off" if os.environ.get("RENDER") else "file")
        self.records = {"truck": {}, "trip": {}, "warehouse": {}, "alerts": {}, "account": {}}
        self.loaded = False
        self._lock = threading.Lock()
        self._saver = ThreadPoolExecutor(2)   # readings are saved without making the device wait

    def scope(self, code):
        return Scope(self, code)

    def _rpc(self, name, query=None, **params):
        try:
            r = requests.post(f"{self.url}/rest/v1/rpc/{name}", params=query, json={"p_secret": self.secret, **params},
                              headers={"apikey": self.key}, timeout=TIMEOUT_SEC)
            r.raise_for_status()
            return r.json() if r.content else None
        except (requests.RequestException, ValueError) as exc:
            print(f"[store] {name} failed: {type(exc).__name__}", flush=True)  # the message could hold the URL
            raise StoreError("Could not reach the database. Nothing was saved. Try again in a moment.") from exc

    def _read(self):
        if self.mode == "supabase":
            rows = []
            while True:     # an empty page is the end, whatever page size the server allows
                page = self._rpc("app_records_list", {"order": "kind,id", "limit": PAGE_ROWS, "offset": len(rows)})
                if not page:
                    return rows
                rows += [(r["kind"], r["id"], r["data"]) for r in page]
        if self.mode == "file" and os.path.exists(self.file):
            with open(self.file, encoding="utf-8") as f:
                return [(kind, rid, data) for kind, rows in json.load(f).items() for rid, data in rows.items()]
        return []

    def new_readings(self, after, max_age_sec):
        """Readings that devices wrote straight to Supabase, oldest first (see supabase_sensor_readings.sql)."""
        return self._rpc("sensor_readings_new", p_after=after, p_max_age_sec=max_age_sec)

    def known_sensors(self):
        """The last reading of every sensor that wrote to Supabase lately (see supabase_sensor_readings.sql)."""
        return self._rpc("sensor_list")

    def save_reading(self, space, v):
        """Keep one real sensor reading of a member's truck (see supabase_spaces.sql)."""
        if self.mode == "supabase":
            self._saver.submit(self._rpc, "space_readings_add", p_space=space, p_vehicle=v["vehicle_id"], p_data={
                **{k: v[k] for k in ("temp_front", "temp_mid", "temp_rear", "speed_kmh", "battery_percent", "alert_level")},
                "lat": v["gps_lat"], "lng": v["gps_lng"]})

    def readings(self, space, vid, minutes):
        """A member truck's saved readings, oldest first; empty when there are none or they can't be read."""
        if self.mode != "supabase":
            return []
        try:
            return self._rpc("space_readings_list", p_space=space, p_vehicle=vid, p_minutes=minutes)
        except StoreError:
            return []

    def load(self, on_ready):
        """Read every record, then call on_ready(). Keeps retrying in the background if that fails."""
        def attempt():
            for kind, rid, data in self._read():
                self.records[kind][rid] = data
            on_ready()
            self.loaded = True
        try:
            attempt()
        except StoreError:
            def retry():
                while not self.loaded:
                    time.sleep(RETRY_SEC)
                    try:
                        attempt()
                    except StoreError:
                        pass
            threading.Thread(target=retry, daemon=True).start()

    def _check_ready(self):
        if self.mode == "off":
            raise StoreError("Saving is not set up on this server yet (APP_STORE_SECRET is missing).")
        if not self.loaded:
            raise StoreError("Still connecting to the database. Try again in a moment.")

    def _write_file(self, records):
        tmp = self.file + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(records, f, indent=1)
        os.replace(tmp, self.file)

    def put(self, kind, rid, data):
        with self._lock:
            self._check_ready()
            if self.mode == "supabase":
                self._rpc("app_records_put", p_kind=kind, p_id=rid, p_data=data)
            else:
                self._write_file({**self.records, kind: {**self.records[kind], rid: data}})
            self.records[kind][rid] = data

    def delete(self, kind, rid):
        with self._lock:
            self._check_ready()
            if self.mode == "supabase":
                self._rpc("app_records_delete", p_kind=kind, p_id=rid)
            else:
                self._write_file({**self.records, kind: {k: v for k, v in self.records[kind].items() if k != rid}})
            self.records[kind].pop(rid, None)


store = Store()
