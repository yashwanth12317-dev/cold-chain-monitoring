"""Adding, editing and removing trucks and warehouses from the browser.

Saved records sit on top of the built-in fleet and hubs: a record with a built-in id changes it,
a new id adds one, and {"removed": true} hides a built-in one.
"""
import math
import re
import threading

from flask import Blueprint, jsonify, request

import warehouse
from store import store

BLOCKED = re.compile(r'[<>"`\\\x00-\x1f]')   # never needed in a name, and unsafe in older pages' HTML
PLATE = re.compile(r"([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})")
PHONE = re.compile(r"\+?[0-9][0-9 ()-]{6,18}")
# Stripe colours that have a matching truck picture
COLOURS = {"#6366f1", "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"}
ROAD_FACTOR, AVG_KMH = 1.3, 45.0             # straight line -> road distance, average truck speed
MAX_TRUCKS, MAX_WAREHOUSES, MAX_ROOMS = 200, 60, 8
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
    def __init__(self, fleet, hubs, state_lock, add_vehicle, drop_vehicle):
        self.fleet, self.hubs, self.state_lock = fleet, hubs, state_lock
        self.add_vehicle, self.drop_vehicle = add_vehicle, drop_vehicle
        self.lock = threading.Lock()     # one change at a time
        for v in fleet.values():
            v["from_hub"] = self._hub_at(v["waypoints"][0])
            v["to_hub"] = self._hub_at(v["waypoints"][-1])
        # Known highway routes, reused when a new truck runs between the same two places
        self.roads = {(v["from_hub"], v["to_hub"]): v["waypoints"] for v in fleet.values() if v["from_hub"] and v["to_hub"]}

    def _hub_at(self, point):
        return next((k for k, h in self.hubs.items() if warehouse.is_near(point, h)), None)

    # ------------------------------------------------------------ apply saved records to memory
    def apply_all(self):
        with self.state_lock:
            for wid, data in store.records["warehouse"].items():
                self._apply_warehouse(wid, data)
            for vid, data in store.records["truck"].items():
                self._apply_truck(vid, data)

    def _apply_warehouse(self, wid, data):
        if data.get("removed"):
            self.hubs.pop(wid, None)
            warehouse.WAREHOUSE_ROOMS.pop(wid, None)
            return
        self.hubs[wid] = {**self.hubs.get(wid, {"type": "Warehouse"}), **{k: data[k] for k in ("name", "city", "lat", "lng")}}
        warehouse.WAREHOUSE_ROOMS[wid] = data["rooms"]

    def _route(self, start, end):
        if (start, end) in self.roads:
            return self.roads[(start, end)]
        if (end, start) in self.roads:
            return self.roads[(end, start)][::-1]
        return [[self.hubs[h]["lat"], self.hubs[h]["lng"]] for h in (start, end)]

    def _apply_truck(self, vid, data):
        if data.get("removed"):
            self.drop_vehicle(vid)
            return
        v = self.fleet.get(vid)
        new = v is None
        if new:
            v = {"vehicle_id": vid, "progress": 0.02, "speed_kmh": 0.0, "door_status": "Closed", "battery_percent": 100.0,
                 "temp_front": -21.4, "temp_mid": -20.6, "temp_rear": -19.9, "humidity": 72.0, "alert_level": "No Alert",
                 "condition": "Safe", "refreezing_detected": "No", "status_label": "On Route", "active": True}
        start, end = data["from_hub"], data["to_hub"]
        if (new or (start, end) != (v["from_hub"], v["to_hub"])) and start in self.hubs and end in self.hubs:
            points = self._route(start, end)
            minutes = round(sum(_km(a, b) for a, b in zip(points, points[1:])) * ROAD_FACTOR / AVG_KMH * 60 / 5) * 5
            v.update(waypoints=points, progress=0.02, eta=f"{minutes // 60}h {minutes % 60:02d}m",
                     route_name=f"{self.hubs[start]['city']} -> {self.hubs[end]['city']}", from_hub=start, to_hub=end)
        if "waypoints" not in v:
            return  # its warehouse is gone; nothing sensible to show
        v.update({k: data[k] for k in ("name", "driver", "driver_phone", "product", "cargo_load_kg", "cargo_val_inr", "route_color")})
        if new:
            self.add_vehicle(vid, v)

    # ------------------------------------------------------------ check what was typed
    def _truck_fields(self, body, current):
        colour = body.get("route_color")
        if colour not in COLOURS:
            raise EntryError("Pick a stripe colour.", "route_color")
        phone = clean_text(body, "driver_phone", "Driver's phone", 20)
        if not PHONE.fullmatch(phone):
            raise EntryError("Enter a phone number like +91 98422 71045.", "driver_phone")
        route = {}
        for key, label in (("from_hub", "where the trip starts"), ("to_hub", "where the trip ends")):
            hub = body.get(key) or None
            # A built-in truck may run to a place that is not one of our warehouses; keep that as it is.
            if hub not in self.hubs and not (hub is None and current and current[key] is None):
                raise EntryError(f"Choose {label}.", key)
            route[key] = hub
        if current and None in route.values() and route != {k: current[k] for k in route}:
            raise EntryError("To change this route, choose both a start and an end warehouse.", "to_hub" if route["to_hub"] is None else "from_hub")
        if route["from_hub"] == route["to_hub"]:
            raise EntryError("The trip must end at a different warehouse.", "to_hub")
        return {"name": clean_text(body, "name", "Truck name", 40), "driver": clean_text(body, "driver", "Driver's name", 60),
                "driver_phone": phone, "product": clean_text(body, "product", "Cargo", 60),
                "cargo_load_kg": clean_number(body, "cargo_load_kg", "Load", 0, 40000),
                "cargo_val_inr": clean_number(body, "cargo_val_inr", "Cargo value", 0, 1_000_000_000),
                "route_color": colour, **route}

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
        before = {r["id"]: r for r in warehouse.WAREHOUSE_ROOMS.get(wid, [])}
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
    def save_truck(self, body, vid=None):
        with self.lock:
            current = self.fleet.get(vid) if vid else None
            if vid and not current:
                raise EntryError("That truck no longer exists.", status=404)
            if not vid:
                vid = clean_plate(body.get("vehicle_id"))
                if vid in self.fleet:
                    raise EntryError(f"{vid} is already in the fleet.", "vehicle_id", 409)
                if len(self.fleet) >= MAX_TRUCKS:
                    raise EntryError(f"The fleet is full ({MAX_TRUCKS} trucks).")
            data = self._truck_fields(body, current)
            store.put("truck", vid, data)
            with self.state_lock:
                self._apply_truck(vid, data)
            return vid

    def save_warehouse(self, body, wid=None):
        with self.lock:
            if wid and wid not in warehouse.WAREHOUSE_ROOMS:
                raise EntryError("That warehouse no longer exists.", status=404)
            if not wid and len(warehouse.WAREHOUSE_ROOMS) >= MAX_WAREHOUSES:
                raise EntryError(f"There can be at most {MAX_WAREHOUSES} warehouses.")
            data = self._warehouse_fields(body, wid)
            wid = wid or unique(slug(data["city"]), set(warehouse.WAREHOUSE_ROOMS) | set(store.records["warehouse"]))
            store.put("warehouse", wid, data)
            with self.state_lock:
                self._apply_warehouse(wid, data)
            return wid

    def remove_truck(self, vid):
        with self.lock:
            if vid not in self.fleet:
                raise EntryError("That truck no longer exists.", status=404)
            if len(self.fleet) == 1:
                raise EntryError("This is the last truck. Add another one before removing it.")
            store.put("truck", vid, {"removed": True})
            with self.state_lock:
                self._apply_truck(vid, {"removed": True})

    def remove_warehouse(self, wid):
        with self.lock:
            if wid not in warehouse.WAREHOUSE_ROOMS:
                raise EntryError("That warehouse no longer exists.", status=404)
            users = [v["vehicle_id"] for v in self.fleet.values() if wid in (v["from_hub"], v["to_hub"])]
            if users:
                raise EntryError(f"Trucks still use this warehouse: {', '.join(users)}. Change their routes first.")
            if len(warehouse.WAREHOUSE_ROOMS) == 1:
                raise EntryError("This is the last warehouse. Add another one before removing it.")
            store.put("warehouse", wid, {"removed": True})
            with self.state_lock:
                self._apply_warehouse(wid, {"removed": True})


def create_blueprint(entries, is_owner):
    bp = Blueprint("entries", __name__)

    def owner_only():
        if not is_owner():
            raise EntryError("Only the owner can remove this.", status=403)

    @bp.route("/api/trucks", methods=["POST"])
    def add_truck():
        return jsonify({"ok": True, "id": entries.save_truck(json_body())}), 201

    @bp.route("/api/trucks/<vid>", methods=["PUT", "DELETE"])
    def change_truck(vid):
        if request.method == "DELETE":
            owner_only()
            entries.remove_truck(vid)
        else:
            entries.save_truck(json_body(), vid)
        return jsonify({"ok": True, "id": vid})

    @bp.route("/api/warehouses", methods=["POST"])
    def add_warehouse():
        return jsonify({"ok": True, "id": entries.save_warehouse(json_body())}), 201

    @bp.route("/api/warehouses/<wid>", methods=["PUT", "DELETE"])
    def change_warehouse(wid):
        if request.method == "DELETE":
            owner_only()
            entries.remove_warehouse(wid)
        else:
            entries.save_warehouse(json_body(), wid)
        return jsonify({"ok": True, "id": wid})

    return bp
