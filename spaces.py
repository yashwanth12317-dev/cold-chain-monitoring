"""One private space per account: its own trucks, trips, warehouses, sensors and alerts.

The owner's space holds the built-in fleet and everything saved before accounts had their own space.
Every other account starts empty and is reached only through spaces.py's `Space` objects, so a page or
API that works on "my space" cannot show another account's data.

Only the owner's space shows made-up readings. In every other space (`real_only`) a value stays None until a
real sensor sends it, and nothing is filled in or worked out from a guess.

Each member space has a code, like K7QF2MXA. It starts the ids of its saved records (K7QF2MXA/TN-38-CC-1)
and of its sensors (K7QF2MXA-01), so a reading can only ever reach the account whose code it carries.
"""
import random
import threading
from datetime import datetime, timedelta

from entries import Entries
from store import store

state_lock = threading.Lock()   # held while reading or changing any space's live values
_open_lock = threading.Lock()
MEMBERS = {}                    # code -> Space


# What a truck shows while no sensor has reported on it
NO_READINGS = {**dict.fromkeys(("temp_front", "temp_mid", "temp_rear", "temp_avg", "thermal_gradient", "deviation", "humidity",
                                "door_status", "battery_percent", "speed_kmh", "refreezing_detected")),
               "alert_level": "No Data", "condition": "No sensor", "data_source": "none", "sensor_last_seen": 0, "gps_seen": 0}


def get_route_position(waypoints, progress):
    n = len(waypoints) - 1
    p = max(0.0, min(1.0, progress)) * n
    idx = int(p)
    frac = p - idx
    if idx >= n:
        return waypoints[-1][0], waypoints[-1][1]
    p1 = waypoints[idx]
    p2 = waypoints[idx + 1]
    lat = p1[0] + frac * (p2[0] - p1[0])
    lng = p1[1] + frac * (p2[1] - p1[1])
    return round(lat, 5), round(lng, 5)


class Space:
    def __init__(self, code="", fleet=None, hubs=None, rooms=None):
        self.code = code        # "" for the owner's space
        self.real_only = bool(code)
        self.fleet = {} if fleet is None else fleet
        self.hubs = {} if hubs is None else hubs
        self.rooms = {} if rooms is None else rooms
        self.history = {}       # vehicle_id -> latest readings, for the live charts
        self.alerts, self.audit = [], []
        self.active = next(iter(self.fleet), None)
        for v in self.fleet.values():
            self._seed(v)
        self.entries = Entries(self, store.scope(code), state_lock)

    def add_vehicle(self, vid, v):
        if self.real_only:
            v.update(NO_READINGS)
            self.history[vid] = []
        else:
            self._seed(v)
        self.fleet[vid] = v

    def forget_readings(self, v):
        """The truck got another sensor: what the old one sent is no longer about this truck."""
        if self.real_only:
            v.update(NO_READINGS)
            self.history[v["vehicle_id"]] = []

    def drop_vehicle(self, vid):
        self.fleet.pop(vid, None)
        self.history.pop(vid, None)
        self.alerts[:] = [a for a in self.alerts if a["vehicle_id"] != vid]

    def _seed(self, v):
        """Fill in the derived values and 30 made-up past readings for one of the owner's lorries."""
        now_ts = datetime.now()
        v["gps_lat"], v["gps_lng"] = get_route_position(v["waypoints"], v["progress"])
        v["thermal_gradient"] = round(v["temp_rear"] - v["temp_front"], 2)
        v["temp_avg"] = round((v["temp_front"] + v["temp_mid"] + v["temp_rear"]) / 3.0, 2)
        v["deviation"] = round(v["temp_avg"] - (-18.0), 2)
        history = []
        for i in range(30, 0, -1):
            jitter = (random.random() - 0.5) * 0.2
            tf = round(v["temp_front"] + jitter, 1)
            tm = round(v["temp_mid"] + jitter, 1)
            tr = round(v["temp_rear"] + jitter * 1.5, 1)
            t_avg = round((tf + tm + tr) / 3.0, 1)
            history.append({
                "timestamp": (now_ts - timedelta(seconds=i * 2)).strftime("%H:%M:%S"),
                "temp_front": tf,
                "temp_mid": tm,
                "temp_rear": tr,
                "temp_avg": t_avg,
                "deviation": round(t_avg - (-18.0), 1),
                "gradient": round(tr - tf, 1),
                "humidity": round(v["humidity"] + (random.random() - 0.5) * 1.0, 1),
                "door_status": v["door_status"],
                "battery": round(v["battery_percent"], 1)
            })
        self.history[v["vehicle_id"]] = history


def open_member(code):
    """The space with this code, read from the saved records the first time."""
    with _open_lock:
        if code not in MEMBERS:
            space = Space(code)
            space.entries.apply_all()
            with state_lock:
                MEMBERS[code] = space
        return MEMBERS[code]


def delete_member(code):
    """Forget a space and delete everything saved in it."""
    with state_lock:
        MEMBERS.pop(code, None)
    store.scope(code).delete_all()


def for_sensor(sensor):
    """The member space whose code this sensor ID starts with, or None (then it is the owner's)."""
    return MEMBERS.get(sensor.split("-", 1)[0]) if "-" in sensor else None
