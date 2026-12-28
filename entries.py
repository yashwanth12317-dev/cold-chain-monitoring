"""Adding, editing and removing trucks, trips and warehouses from the browser.

A truck holds what stays the same: plate, name, colour, its sensor, its temperature limits and where it is parked.
A trip holds what changes each time: from, to, driver and cargo. A truck has at most one running trip.
The limits can be set in both forms, because they depend on the cargo; the truck keeps the last ones.

Saved records sit on top of the built-in fleet, trips and hubs: a record with a built-in id changes it,
a new id adds one, and {"removed": true} hides a built-in one. Trucks saved before trips existed hold
the trip's details too; those are read as that truck's first trip.
"""
import math
import re
import threading
import time

from flask import Blueprint, jsonify, request

import warehouse
from alerts import FROZEN

BLOCKED = re.compile(r'[<>"`\\\x00-\x1f]')   # never needed in a name, and unsafe in older pages' HTML
PLATE = re.compile(r"([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})")
SENSOR = re.compile(r"[A-Z0-9][A-Z0-9_.:-]{1,39}")
PHONE = re.compile(r"\+?[0-9][0-9 ()-]{6,18}")
# Stripe colours that have a matching truck picture
COLOURS = {"#3b82f6", "#1e3a8a", "#38bdf8", "#14b8a6", "#10b981", "#84cc16", "#facc15", "#f59e0b",
           "#f97316", "#dc2626", "#7f1d1d", "#ec4899", "#8b5cf6", "#6366f1", "#92561f", "#27272a"}  # TRUCK_COLOURS in fleet.js
ROAD_FACTOR, AVG_KMH = 1.3, 45.0             # straight line -> road distance, average truck speed
MAX_ROOMS = 8
MAX_TRUCKS, MAX_WAREHOUSES = 200, 60                # in the owner's space
MEMBER_TRUCKS, MEMBER_WAREHOUSES = 50, 20           # in each other account's space
MAX_HEARD = 50          # unknown sensors remembered; anyone can post to /api/telemetry
PAST_TRIPS_SHOWN = 50
TRIP_KEYS = ("driver", "driver_phone", "product", "cargo_load_kg", "cargo_val_inr")
NO_TRIP = {"driver": "", "driver_phone": "", "product": "", "cargo_load_kg": 0, "cargo_val_inr": 0}
# Settling temperature of a new room (sample data) by kind
NEW_ROOM_BASE = {"blast": -33.5, "frozen": -21.5, "chiller": 4.2, "dock": 6.6}


class EntryError(Exception):
    """A problem to show next to a form field."""
    def __init__(self, message, field=None, status=400):
        super().__init__(message)
        self.message, self.field, self.status = message, field, status


def json_body():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        raise EntryError("The form could not be read. Reload the page and try again.")
    return body


def clean_text(body, key, label, limit, required=True):
    text = " ".join(str(body.get(key) or "").split())
    if required and not text:
        raise EntryError(f"{label} is needed.", key)
    if len(text) > limit:
        raise EntryError(f"{label} can be at most {limit} characters.", key)
    if BLOCKED.search(text):
        raise EntryError(f'{label} can\'t contain < > " ` or \\.', key)
    return text


def clean_number(body, key, label, low, high, whole=True, field=None):
    try:
        value = float(body.get(key))
    except (TypeError, ValueError):
        value = math.nan
    if not low <= value <= high:   # also false for nan
        raise EntryError(f"{label} must be a number from {low:,} to {high:,}.", field or key)
    return round(value) if whole else round(value, 5)


def clean_plate(raw):
    m = PLATE.fullmatch(re.sub(r"[\s-]", "", str(raw or "")).upper())
    if not m:
        raise EntryError("Enter a number plate like TN-38-CC-181.", "vehicle_id")
    return "-".join(m.groups())


def clean_sensor(raw):
    """A sensor's ID in one spelling, or None if it can't be one."""
    text = str(raw or "").strip().upper()
    return text if SENSOR.fullmatch(text) else None


def first_trip(vid):
    return f"first-{vid}"


def trip_clock(v, now):
    """Place a truck along its trip by the time since it started. The position is an estimate."""
    share = max(0.0, min(1.0, (now - v["trip_started"]) / (v["trip_minutes"] * 60)))
    left = math.ceil(v["trip_minutes"] * (1 - share))
    v["progress"] = share
    v["eta"] = f"{left // 60}h {left % 60:02d}m" if share < 1 else "Arrived"
    v["status_label"] = "On Route" if share < 1 else "Arrived"


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40] or "item"


def unique(base, taken):
    name, n = base, 2
    while name in taken:
        name, n = f"{base}-{n}", n + 1
    return name


def _km(a, b):
    lat = math.radians((a[0] + b[0]) / 2)
    return 111.2 * math.hypot(a[0] - b[0], (a[1] - b[1]) * math.cos(lat))


class Entries:
    """What people change in one space (see spaces.py). `saved` holds that space's records."""
    def __init__(self, space, saved, state_lock):
        self.code, self.fleet, self.hubs, self.rooms = space.code, space.fleet, space.hubs, space.rooms
        self.add_vehicle, self.drop_vehicle = space.add_vehicle, space.drop_vehicle
        self.forget_readings, self.set_limits, self.real_only = space.forget_readings, space.set_limits, space.real_only
        self.saved, self.state_lock = saved, state_lock
        self.max_trucks, self.max_warehouses = (MEMBER_TRUCKS, MEMBER_WAREHOUSES) if self.code else (MAX_TRUCKS, MAX_WAREHOUSES)
        self.lock = threading.Lock()     # one change at a time
        self.trips, self.base, self.heard = {}, {}, {}
        for vid, v in self.fleet.items():
            v["from_hub"], v["to_hub"] = self._hub_at(v["waypoints"][0]), self._hub_at(v["waypoints"][-1])
            towns = re.sub(r"\(.*\)", "", v["route_name"]).split("->")
            v.update(trip_id=first_trip(vid), trip_started=None, trip_minutes=None, sensor_id=vid, at_hub=None, at_city=None)
            self.base[vid] = {k: v[k] for k in ("waypoints", "route_name", "from_hub", "to_hub")}
            self.trips[first_trip(vid)] = {
                "vehicle_id": vid, "truck_name": v["name"], **{k: v[k] for k in TRIP_KEYS},
                **{k: v[k] for k in ("from_hub", "to_hub")}, "from_city": self._city(v["from_hub"], towns[0].strip()),
                "to_city": self._city(v["to_hub"], towns[-1].strip()), "started_at": None, "ended_at": None}
        # Known highway routes, reused when a trip runs between the same two places
        self.roads = {(v["from_hub"], v["to_hub"]): v["waypoints"] for v in self.fleet.values() if v["from_hub"] and v["to_hub"]}

    def _city(self, hub, other=""):
        return self.hubs[hub]["city"] if hub in self.hubs else other

    def _hub_at(self, point):
        return next((k for k, h in self.hubs.items() if warehouse.is_near(point, h)), None)

    # ------------------------------------------------------------ apply saved records to memory
    def apply_all(self):
        self.saved.read()
        with self.state_lock:
            for wid, data in self.saved.records["warehouse"].items():
                self._apply_warehouse(wid, data)
            for vid, data in self.saved.records["truck"].items():
                self._apply_truck(vid, data)
            # Ended trips first, so a truck is free before its running trip is put on it
            for tid, data in sorted(self.saved.records["trip"].items(), key=lambda t: t[1]["ended_at"] is None):
                self._apply_trip(tid, data)

    def _apply_warehouse(self, wid, data):
        if data.get("removed"):
            self.hubs.pop(wid, None)
            self.rooms.pop(wid, None)
            return
        self.hubs[wid] = {**self.hubs.get(wid, {"type": "Warehouse"}), **{k: data[k] for k in ("name", "city", "lat", "lng")}}
        self.rooms[wid] = data["rooms"]

    def _route(self, start, end):
        if (start, end) in self.roads:
            return self.roads[(start, end)]
        if (end, start) in self.roads:
            return self.roads[(end, start)][::-1]
        return [[self.hubs[h]["lat"], self.hubs[h]["lng"]] for h in (start, end)]

    def _apply_truck(self, vid, data):
        if data.get("removed"):
            self.drop_vehicle(vid)
            if first_trip(vid) not in self.saved.records["trip"]:
                self.trips.pop(first_trip(vid), None)
            return
        v = self.fleet.get(vid)
        old_style = "driver" in data
        if v is None:
            at = self._place(data["from_hub"]) if old_style else data["at"]
            if not at:
                return  # its warehouse is gone; nothing sensible to show
            v = {"vehicle_id": vid, "progress": 0.0, "speed_kmh": 0.0, "door_status": "Closed", "battery_percent": 100.0,
                 "temp_front": -21.4, "temp_mid": -20.6, "temp_rear": -19.9, "humidity": 72.0, "alert_level": "No Alert",
                 "condition": "Safe", "refreezing_detected": "No", "active": True, "trip_id": None, "sensor_id": None,
                 "temp_min": FROZEN[0], "temp_max": FROZEN[1]}
            v.update(name=data["name"], route_color=data["route_color"])
            self._park(v, at)
            self.add_vehicle(vid, v)
        sensor = data.get("sensor_id", vid)   # before sensors could be chosen, a sensor sent the truck's plate
        if sensor != v["sensor_id"]:
            v["sensor_id"], v["sensor_last_seen"], v["gps_seen"] = sensor, 0, 0
            self.forget_readings(v)
        self.set_limits(v, data.get("temp_min", FROZEN[0]), data.get("temp_max", FROZEN[1]))
        v.update(name=data["name"], route_color=data["route_color"])
        if old_style:
            if first_trip(vid) not in self.saved.records["trip"]:
                self._apply_trip(first_trip(vid), {
                    "vehicle_id": vid, "truck_name": data["name"], **{k: data[k] for k in TRIP_KEYS + ("from_hub", "to_hub")},
                    "from_city": self._town(vid, data, "from"), "to_city": self._town(vid, data, "to"),
                    "started_at": None, "ended_at": None})
        elif not v["trip_id"]:
            self._park(v, data["at"])

    def _place(self, hub):
        """Where a warehouse is, saved with a parked truck so it still has a place if the warehouse goes."""
        h = self.hubs.get(hub)
        return h and {"hub": hub, "city": h["city"], "lat": h["lat"], "lng": h["lng"]}

    def _saved_place(self, v):
        return self.saved.records["truck"].get(v["vehicle_id"], {}).get("at") or self._place(v["at_hub"] or v["from_hub"])

    def _town(self, vid, data, end):
        return self._city(data[f"{end}_hub"], self.trips.get(first_trip(vid), {}).get(f"{end}_city", ""))

    def _park(self, v, at):
        """Take the truck off its trip and stand it at `at` (or where its route ended)."""
        hub = at.get("hub") if at else None
        if hub in self.hubs:
            at = self._place(hub)
            city, point = at["city"], [at["lat"], at["lng"]]
        elif at:
            hub, city, point = None, at["city"], [at["lat"], at["lng"]]
        else:
            hub, city, point = None, self.trips.get(v["trip_id"], {}).get("to_city", ""), v["waypoints"][-1]
        v.update(NO_TRIP, trip_id=None, trip_started=None, trip_minutes=None, from_hub=None, to_hub=None, waypoints=[point, point],
                 progress=0.0, eta="", status_label="Parked", route_name=f"Parked at {city}", at_hub=hub, at_city=city)
        if not self.real_only:
            v["speed_kmh"] = 0.0
        if not (self.real_only and v.get("gps_seen")):   # a real position beats the place that was typed in
            v["gps_lat"], v["gps_lng"] = point

    def _apply_trip(self, tid, data):
        self.trips[tid] = data
        v = self.fleet.get(data["vehicle_id"])
        if v is None:
            return
        if data["ended_at"]:
            if v["trip_id"] == tid:
                self._park(v, self.saved.records["truck"].get(data["vehicle_id"], {}).get("at"))
            return
        start, end = data["from_hub"], data["to_hub"]
        base = self.base.get(data["vehicle_id"])
        if tid == first_trip(data["vehicle_id"]) and base and (start, end) == (base["from_hub"], base["to_hub"]):
            points, name = base["waypoints"], base["route_name"]
        elif start in self.hubs and end in self.hubs:
            points, name = self._route(start, end), f"{self._city(start)} -> {self._city(end)}"
        else:
            return
        if v["trip_id"] != tid or v["waypoints"] != points:
            minutes = max(5, round(sum(_km(a, b) for a, b in zip(points, points[1:])) * ROAD_FACTOR / AVG_KMH * 60 / 5) * 5)
            v.update(progress=0.02, trip_minutes=minutes, eta=f"{minutes // 60}h {minutes % 60:02d}m", status_label="On Route")
        v.update({k: data[k] for k in TRIP_KEYS}, trip_id=tid, trip_started=data["started_at"], from_hub=start, to_hub=end,
                 waypoints=points, route_name=name, at_hub=None, at_city=None)
        if self.real_only:       # progress and arrival time would be guesses
            v.update(progress=None, eta=None)
            if not v["gps_seen"]:
                v["gps_lat"] = v["gps_lng"] = None
        elif v["trip_started"]:
            trip_clock(v, time.time())

    def past_trips(self):
        """Ended trips, latest first (call with state_lock held)."""
        ended = [{"id": tid, **t} for tid, t in self.trips.items() if t["ended_at"]]
        return sorted(ended, key=lambda t: -t["ended_at"])[:PAST_TRIPS_SHOWN]

    # ------------------------------------------------------------ sensors (call with state_lock held)
    def truck_with_sensor(self, sensor):
        return next((v for v in self.fleet.values() if v["sensor_id"] == sensor), None)

    def hear(self, sensor, temp, at=None):
        """Remember that a sensor reported (now, or at the time `at`), so it can be picked for a truck."""
        self.heard.pop(sensor, None)
        self.heard[sensor] = {"at": at or time.time(), "temp": temp}
        spare = [s for s in self.heard if not self.truck_with_sensor(s)]
        for s in spare[:max(0, len(spare) - MAX_HEARD)]:
            del self.heard[s]

    def sensors(self):
        now, rows = time.time(), []
        for sensor in {v["sensor_id"] for v in self.fleet.values() if v["sensor_id"]} | set(self.heard):
            v, last = self.truck_with_sensor(sensor), self.heard.get(sensor)
            rows.append({"id": sensor, "vehicle_id": v and v["vehicle_id"], "truck_name": v and v["name"],
                         "seconds_ago": round(now - last["at"]) if last else None, "temp": last["temp"] if last else None})
        return sorted(rows, key=lambda r: (r["seconds_ago"] is None, r["vehicle_id"] is not None, r["id"]))

    # ------------------------------------------------------------ check what was typed
    def _truck_fields(self, body, current):
        colour = body.get("route_color")
        if colour not in COLOURS:
            raise EntryError("Pick a stripe colour.", "route_color")
        name = clean_text(body, "name", "Truck name", 40)
        at = self._saved_place(current) if current else None
        if not (current and current["trip_id"]):       # on a trip, its place comes from the trip
            hub = body.get("at_hub") or None
            if hub in self.hubs:
                at = self._place(hub)
            elif hub or not current or current["at_hub"]:
                raise EntryError("Choose where the truck is parked.", "at_hub")
        sensor = None
        if body.get("sensor_id"):
            sensor = clean_sensor(body["sensor_id"])
            if not sensor:
                raise EntryError("A sensor ID is 2 to 40 letters, numbers, dots or dashes, like FG-SENSOR-01.", "sensor_id")
            if self.code and not sensor.startswith(f"{self.code}-"):
                raise EntryError(f"Your sensor IDs start with {self.code}-, like {self.code}-01. Set the same ID in the device.", "sensor_id")
        return {"name": name, "route_color": colour, "sensor_id": sensor, "at": at, **self._limits(body, current)}

    def _limits(self, body, v):
        """The coldest and warmest the cargo may get. A form that doesn't ask leaves them as they are."""
        if "temp_max" not in body:
            return {"temp_min": v["temp_min"], "temp_max": v["temp_max"]} if v else dict(zip(("temp_min", "temp_max"), FROZEN))
        high = clean_number(body, "temp_max", "Warmest allowed", -60, 40, whole=False)
        low = None
        if body.get("temp_min") not in (None, ""):
            low = clean_number(body, "temp_min", "Coldest allowed", -60, 40, whole=False)
            if low >= high:
                raise EntryError("The coldest allowed must be below the warmest allowed.", "temp_min")
        return {"temp_min": low, "temp_max": high}

    def _trip_fields(self, body, current):
        route = {}
        for key, label in (("from_hub", "where the trip starts"), ("to_hub", "where the trip ends")):
            hub = body.get(key) or None
            # A built-in trip may run to a place that is not one of our warehouses; keep that as it is.
            if hub not in self.hubs and not (hub is None and current and current[key] is None):
                raise EntryError(f"Choose {label}.", key)
            route[key] = hub
        if current and None in route.values() and route != {k: current[k] for k in route}:
            raise EntryError("To change this route, choose both a start and an end warehouse.", "to_hub" if route["to_hub"] is None else "from_hub")
        if route["from_hub"] == route["to_hub"]:
            raise EntryError("The trip must end at a different warehouse.", "to_hub")
        driver = clean_text(body, "driver", "Driver's name", 60)
        phone = clean_text(body, "driver_phone", "Driver's phone", 20)
        if not PHONE.fullmatch(phone):
            raise EntryError("Enter a phone number like +91 98422 71045.", "driver_phone")
        was = current or {}
        return {"driver": driver, "driver_phone": phone,
                "product": clean_text(body, "product", "Cargo", 60),
                "cargo_load_kg": clean_number(body, "cargo_load_kg", "Load", 0, 40000),
                "cargo_val_inr": clean_number(body, "cargo_val_inr", "Cargo value", 0, 1_000_000_000), **route,
                "from_city": self._city(route["from_hub"], was.get("from_city", "")),
                "to_city": self._city(route["to_hub"], was.get("to_city", ""))}

    def _warehouse_fields(self, body, wid):
        city = clean_text(body, "city", "Place", 30)
        if any(h["city"].lower() == city.lower() for k, h in self.hubs.items() if k != wid):
            raise EntryError(f"There is already a warehouse called {city}. Use a different name, like {city} North.", "city")
        old = self.hubs.get(wid)
        # Trucks' routes end at the warehouse, so its position is fixed once it exists.
        spot = {"lat": old["lat"], "lng": old["lng"]} if old else {
            "lat": clean_number(body, "lat", "Latitude", -85, 85, whole=False, field="lat"),
            "lng": clean_number(body, "lng", "Longitude", -180, 180, whole=False, field="lng")}
        rows = body.get("rooms")
        if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_ROOMS or not all(isinstance(r, dict) for r in rows):
            raise EntryError(f"Add 1 to {MAX_ROOMS} rooms.", "rooms")
        before = {r["id"]: r for r in self.rooms.get(wid, [])}
        rooms, taken = [], set()
        for i, r in enumerate(rows):
            at = f"rooms.{i}."
            try:
                kind = r.get("kind")
                if kind not in warehouse.ROOM_KINDS:
                    raise EntryError("Choose a room type.", "kind")
                name = clean_text(r, "name", "Room name", 30)
                stock = clean_text(r, "stock", "What it stores", 60, required=False)
                capacity = clean_number(r, "pallets_capacity", "Space", 1, 5000)
                used = clean_number(r, "pallets_used", "Pallets inside", 0, 5000)
                if used > capacity:
                    raise EntryError(f"This room only holds {capacity} pallets.", "pallets_used")
            except EntryError as e:
                raise EntryError(e.message, at + (e.field or "name")) from None
            was = before.get(r.get("id")) if isinstance(r.get("id"), str) and r.get("id") not in taken else None
            rid = was["id"] if was else unique(slug(name), taken | set(before))
            taken.add(rid)
            same = was and was["kind"] == kind
            rooms.append({"id": rid, "kind": kind, "name": name, "stock": stock, "pallets_used": used, "pallets_capacity": capacity,
                          "base": was["base"] if same else NEW_ROOM_BASE[kind], "door_stuck": bool(same and was["door_stuck"])})
        docks = sum(r["kind"] == "dock" for r in rooms)
        if docks > 1:
            raise EntryError("A warehouse can have one loading dock.", "rooms")
        if docks == len(rooms):
            raise EntryError("Add at least one cold room besides the loading dock.", "rooms")
        return {"name": clean_text(body, "name", "Full name", 60), "city": city, **spot, "rooms": rooms}

    # ------------------------------------------------------------ save
    def _put_truck(self, vid, data):
        """Save a truck and show it. An old-style record's trip is saved on its own first, or it would be lost."""
        tid = first_trip(vid)
        if "driver" in self.saved.records["truck"].get(vid, {}) and tid not in self.saved.records["trip"] and tid in self.trips:
            self.saved.put("trip", tid, self.trips[tid])
        self.saved.put("truck", vid, data)
        with self.state_lock:
            self._apply_truck(vid, data)

    def _truck_record(self, v, **changes):
        return {**{k: v[k] for k in ("name", "route_color", "sensor_id", "temp_min", "temp_max")},
                "at": self._saved_place(v), **changes}

    def save_truck(self, body, vid=None):
        with self.lock:
            current = self.fleet.get(vid) if vid else None
            if vid and not current:
                raise EntryError("That truck no longer exists.", status=404)
            if not vid:
                vid = clean_plate(body.get("vehicle_id"))
                if vid in self.fleet:
                    raise EntryError(f"{vid} is already in the fleet.", "vehicle_id", 409)
                if len(self.fleet) >= self.max_trucks:
                    raise EntryError(f"The fleet is full ({self.max_trucks} trucks).")
            data = self._truck_fields(body, current)
            other = data["sensor_id"] and self.truck_with_sensor(data["sensor_id"])
            if other and other["vehicle_id"] != vid:   # a sensor sits in one truck, so it moves here
                self._put_truck(other["vehicle_id"], self._truck_record(other, sensor_id=None))
            self._put_truck(vid, data)
            return vid

    def assign_sensor(self, sensor, vid):
        """Put a sensor in truck `vid`, or in no truck when `vid` is empty."""
        with self.lock:
            sensor, old = clean_sensor(sensor), self.truck_with_sensor(clean_sensor(sensor))
            if not sensor or not (old or sensor in self.heard):
                raise EntryError("That sensor has not sent anything yet.", status=404)
            new = self.fleet.get(vid) if vid else None
            if vid and not new:
                raise EntryError("That truck no longer exists.", "vehicle_id", 404)
            if new is old:
                return
            if old:
                self._put_truck(old["vehicle_id"], self._truck_record(old, sensor_id=None))
            if new:
                self._put_truck(vid, self._truck_record(new, sensor_id=sensor))

    def _put_trip(self, tid, data):
        self.saved.put("trip", tid, data)
        with self.state_lock:
            self._apply_trip(tid, data)

    def _running(self, tid):
        trip = self.trips.get(tid)
        if not trip or trip["vehicle_id"] not in self.fleet:
            raise EntryError("That trip no longer exists.", status=404)
        if trip["ended_at"]:
            raise EntryError("That trip has already ended.", status=409)
        return trip

    def save_trip(self, body, tid=None):
        with self.lock:
            trip = self._running(tid) if tid else None
            v = self.fleet.get(trip["vehicle_id"] if trip else str(body.get("vehicle_id") or ""))
            if not v:
                raise EntryError("Choose a truck.", "vehicle_id")
            if not trip and v["trip_id"]:
                raise EntryError(f"{v['name']} is already on a trip. End that trip first.", "vehicle_id", 409)
            data = self._trip_fields(body, trip)
            limits = self._limits(body, v)
            if limits != {k: v[k] for k in limits}:
                self._put_truck(v["vehicle_id"], self._truck_record(v, **limits))
            now = round(time.time())
            # A new route starts again from its first place
            same_road = trip and all(trip[k] == data[k] for k in ("from_hub", "to_hub"))
            data.update(vehicle_id=v["vehicle_id"], truck_name=v["name"], started_at=trip["started_at"] if same_road else now, ended_at=None)
            tid = tid or unique(f"{v['vehicle_id']}-{now}", self.trips)
            self._put_trip(tid, data)
            return tid

    def _end_trip(self, tid):
        """Finish the trip and leave the truck parked where it was going."""
        trip = self._running(tid)
        v = self.fleet[trip["vehicle_id"]]
        lat, lng = v["waypoints"][-1]
        at = self._place(trip["to_hub"]) or {"hub": None, "city": trip["to_city"], "lat": lat, "lng": lng}
        self._put_truck(v["vehicle_id"], self._truck_record(v, at=at))
        self._put_trip(tid, {**trip, "truck_name": v["name"], "ended_at": round(time.time())})

    def end_trip(self, tid):
        with self.lock:
            self._end_trip(tid)

    def save_warehouse(self, body, wid=None):
        with self.lock:
            if wid and wid not in self.rooms:
                raise EntryError("That warehouse no longer exists.", status=404)
            if not wid and len(self.rooms) >= self.max_warehouses:
                raise EntryError(f"There can be at most {self.max_warehouses} warehouses.")
            data = self._warehouse_fields(body, wid)
            wid = wid or unique(slug(data["city"]), set(self.rooms) | set(self.saved.records["warehouse"]))
            self.saved.put("warehouse", wid, data)
            with self.state_lock:
                self._apply_warehouse(wid, data)
            return wid

    def remove_truck(self, vid):
        with self.lock:
            if vid not in self.fleet:
                raise EntryError("That truck no longer exists.", status=404)
            if not self.code and len(self.fleet) == 1:   # the classic console needs one
                raise EntryError("This is the last truck. Add another one before removing it.")
            if self.fleet[vid]["trip_id"]:
                self._end_trip(self.fleet[vid]["trip_id"])
            self._put_truck(vid, {"removed": True})

    def remove_warehouse(self, wid):
        with self.lock:
            if wid not in self.rooms:
                raise EntryError("That warehouse no longer exists.", status=404)
            users = [v["vehicle_id"] for v in self.fleet.values() if wid in (v["from_hub"], v["to_hub"], v["at_hub"])]
            if users:
                raise EntryError(f"Trucks still use this warehouse: {', '.join(users)}. End their trips or park them somewhere else first.")
            if not self.code and len(self.rooms) == 1:
                raise EntryError("This is the last warehouse. Add another one before removing it.")
            self.saved.put("warehouse", wid, {"removed": True})
            with self.state_lock:
                self._apply_warehouse(wid, {"removed": True})


def create_blueprint(my_space, make_key, is_members):
    """`my_space` returns the space of whoever is signed in; nothing here can reach another one."""
    bp = Blueprint("entries", __name__)

    @bp.route("/api/trucks", methods=["POST"])
    def add_truck():
        return jsonify({"ok": True, "id": my_space().entries.save_truck(json_body())}), 201

    @bp.route("/api/trucks/<vid>", methods=["PUT", "DELETE"])
    def change_truck(vid):
        if request.method == "DELETE":
            my_space().entries.remove_truck(vid)
        else:
            my_space().entries.save_truck(json_body(), vid)
        return jsonify({"ok": True, "id": vid})

    @bp.route("/api/trips", methods=["POST"])
    def start_trip():
        return jsonify({"ok": True, "id": my_space().entries.save_trip(json_body())}), 201

    @bp.route("/api/trips/<tid>", methods=["PUT"])
    def change_trip(tid):
        return jsonify({"ok": True, "id": my_space().entries.save_trip(json_body(), tid)})

    @bp.route("/api/trips/<tid>/end", methods=["POST"])
    def end_trip(tid):
        my_space().entries.end_trip(tid)
        return jsonify({"ok": True, "id": tid})

    @bp.route("/api/sensors")
    def list_sensors():
        entries = my_space().entries
        with entries.state_lock:
            return jsonify({"sensors": entries.sensors(), "prefix": f"{entries.code}-" if entries.code else ""})

    @bp.route("/api/sensors/key")
    def sensor_key():
        """The key to put in a device, only for a sensor ID that belongs to this space."""
        code, sensor = my_space().entries.code, clean_sensor(request.args.get("sensor_id"))
        if not sensor or (not sensor.startswith(f"{code}-") if code else is_members(sensor)):
            raise EntryError("That sensor ID can't be used here.", "sensor_id")
        return jsonify({"sensor_id": sensor, "key": make_key(sensor)})

    @bp.route("/api/sensors/<sensor>", methods=["PUT"])
    def assign_sensor(sensor):
        my_space().entries.assign_sensor(sensor, str(json_body().get("vehicle_id") or ""))
        return jsonify({"ok": True, "id": sensor})

    @bp.route("/api/warehouses", methods=["POST"])
    def add_warehouse():
        return jsonify({"ok": True, "id": my_space().entries.save_warehouse(json_body())}), 201

    @bp.route("/api/warehouses/<wid>", methods=["PUT", "DELETE"])
    def change_warehouse(wid):
        if request.method == "DELETE":
            my_space().entries.remove_warehouse(wid)
        else:
            my_space().entries.save_warehouse(json_body(), wid)
        return jsonify({"ok": True, "id": wid})

    return bp
