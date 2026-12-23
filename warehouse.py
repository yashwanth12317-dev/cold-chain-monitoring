"""FrostGuard Warehouse: the cold-storage division, served at /warehouse.

Each hub in KONGU_HUBS is one warehouse with its own temperature-controlled rooms. People can add and
edit warehouses in the browser; entries.py puts those on top of the ones below.

There are no warehouse sensors yet. Only the owner sees SAMPLE DATA; for everyone else a room has no
readings and the page says that no sensor is installed. The sample readings are a pure function of the
clock, so the live value and the history chart always agree, survive a restart and need no
background thread or database. To go live, replace `reading()` with real sensor rows.
The trucks listed for a warehouse are the same ones shown on the truck dashboard.
"""
import math
import time
import zlib

from flask import Blueprint, jsonify, request

# Allowed temperature range per kind of room, in degrees C. A room up to WARN_MARGIN outside
# its range is a warning; further out is critical.
ROOM_KINDS = {
    "blast":   {"name": "Blast freezer", "min": -40.0, "max": -28.0, "humidity": 62},
    "frozen":  {"name": "Frozen store",  "min": -26.0, "max": -18.0, "humidity": 70},
    "chiller": {"name": "Chiller",       "min": 1.0,   "max": 8.0,   "humidity": 82},
    "dock":    {"name": "Loading dock",  "min": 0.0,   "max": 12.0,  "humidity": 66},
}
WARN_MARGIN = 3.0
HISTORY_HOURS = {1, 6, 24}
HISTORY_POINTS = 120
HUB_MATCH_DEG = 0.02  # a route that starts or ends this close to a hub belongs to it


def _room(rid, kind, base, used, capacity, stock, name=None, door_stuck=False):
    return {"id": rid, "kind": kind, "name": name or ROOM_KINDS[kind]["name"], "base": base,
            "pallets_used": used, "pallets_capacity": capacity, "stock": stock, "door_stuck": door_stuck}


# The owner's warehouses. base = the temperature the room settles at with its door shut
WAREHOUSE_ROOMS = {
    "coimbatore": [
        _room("blast", "blast", -33.5, 14, 24, "Fresh ice cream, hardening"),
        _room("frozen-a", "frozen", -21.8, 88, 120, "Ice cream pints", "Frozen store A"),
        _room("frozen-b", "frozen", -20.9, 61, 96, "Artisanal ice cream", "Frozen store B"),
        _room("chiller", "chiller", 4.2, 42, 60, "Milk, curd and butter"),
        _room("dock", "dock", 6.8, 9, 24, "Goods in and out"),
    ],
    "tirupur": [
        _room("frozen", "frozen", -21.2, 47, 72, "Kulfi and frozen yogurt"),
        _room("chiller", "chiller", 4.6, 22, 40, "Curd and paneer"),
        _room("dock", "dock", 12.4, 11, 16, "Goods in and out", door_stuck=True),
    ],
    "perundurai": [
        _room("frozen", "frozen", -22.1, 39, 80, "Overflow ice cream stock"),
        _room("chiller", "chiller", 3.8, 12, 32, "Butter"),
        _room("dock", "dock", 6.2, 4, 16, "Goods in and out"),
    ],
    "erode": [
        _room("frozen-a", "frozen", -21.4, 71, 96, "Soft ice cream and bars", "Frozen store A"),
        _room("frozen-b", "frozen", -22.3, 35, 64, "Frozen desserts", "Frozen store B"),
        _room("chiller", "chiller", 4.4, 28, 48, "Milk and curd"),
        _room("dock", "dock", 7.1, 8, 20, "Goods in and out"),
    ],
    "salem": [
        _room("blast", "blast", -34.1, 11, 24, "Gelato, hardening"),
        _room("frozen-a", "frozen", -22.0, 104, 128, "Dairy ice cream", "Frozen store A"),
        _room("frozen-b", "frozen", -21.1, 77, 112, "Gelato and sorbet", "Frozen store B"),
        _room("chiller", "chiller", 4.0, 51, 72, "Milk, butter and cheese"),
        _room("dock", "dock", 6.5, 14, 28, "Goods in and out"),
    ],
    "namakkal": [
        _room("frozen", "frozen", -20.8, 44, 72, "Frozen dairy desserts"),
        _room("chiller", "chiller", 3.6, 49, 56, "Fresh milk"),
        _room("dock", "dock", 7.4, 7, 16, "Goods in and out"),
    ],
    "karur": [
        _room("frozen", "frozen", -16.4, 58, 64, "Ice cream cakes"),
        _room("chiller", "chiller", 4.9, 19, 40, "Paneer and butter"),
        _room("dock", "dock", 7.6, 6, 16, "Goods in and out"),
    ],
    "ooty": [
        _room("blast", "blast", -35.2, 18, 32, "Artisanal ice cream, hardening"),
        _room("frozen", "frozen", -22.6, 52, 80, "Artisanal ice cream"),
        _room("chiller", "chiller", 3.4, 16, 32, "Mountain cheese"),
        _room("dock", "dock", 5.4, 5, 16, "Goods in and out"),
    ],
}

# Door cycle per kind: every `every` seconds the door is open for `open` seconds, and the room
# heads up by at most `rise` degrees while it is.
_DOOR = {
    "blast":   {"every": 7200, "open": 150, "rise": 2.6},
    "frozen":  {"every": 3600, "open": 120, "rise": 1.6},
    "chiller": {"every": 2700, "open": 150, "rise": 1.4},
    "dock":    {"every": 2400, "open": 420, "rise": 3.6},
}
_WARM_SEC, _COOL_SEC = 180.0, 420.0


def reading(wid, room, t):
    """Sample reading for one room at unix time `t`."""
    seed = zlib.crc32(f"{wid}/{room['id']}".encode())
    phase = [((seed >> s) & 0xFF) / 255.0 for s in (0, 8, 16, 24)]
    wave = lambda period, k: math.sin(2 * math.pi * (t / period + phase[k]))
    temp = room["base"] + 0.35 * wave(5400, 0) + 0.2 * wave(1260, 1) + 0.25 * wave(86400, 2)

    door = _DOOR[room["kind"]]
    into = (t + phase[3] * door["every"]) % door["every"]  # seconds since the door last opened
    if room["door_stuck"]:
        door_open, heat = True, door["rise"]
    elif into < door["open"]:
        door_open, heat = True, door["rise"] * (1 - math.exp(-into / _WARM_SEC))
    else:
        peak = door["rise"] * (1 - math.exp(-door["open"] / _WARM_SEC))
        door_open, heat = False, peak * math.exp(-(into - door["open"]) / _COOL_SEC)
    humidity = ROOM_KINDS[room["kind"]]["humidity"] + 2.5 * wave(4100, 1) + 2 * heat
    return {"temp": round(temp + heat, 1), "humidity": round(humidity), "door_open": door_open}


def room_level(kind, temp):
    """Return (level, degrees outside the range); level is ok, warn or crit."""
    k = ROOM_KINDS[kind]
    off = round(max(k["min"] - temp, temp - k["max"], 0.0), 1)
    return ("ok" if off == 0 else "warn" if off <= WARN_MARGIN else "crit"), off


def is_near(point, hub):
    return abs(point[0] - hub["lat"]) < HUB_MATCH_DEG and abs(point[1] - hub["lng"]) < HUB_MATCH_DEG


def trucks_for(wid, fleet):
    """Trucks on a trip to (incoming) or from (outgoing) this warehouse, and those parked at it."""
    incoming, outgoing, parked = [], [], []
    for v in fleet:
        entry = {k: v.get(k) for k in ("vehicle_id", "name", "product", "eta", "temp_avg", "alert_level",
                                       "progress", "status_label", "route_color",
                                       "temp_front", "temp_mid", "temp_rear", "temp_min", "temp_max", "driver", "driver_phone",
                                       "cargo_load_kg", "cargo_val_inr", "route_name", "from_hub", "to_hub",
                                       "trip_id", "at_hub", "at_city", "sensor_id", "data_source", "sensor_last_seen")}
        if v["to_hub"] == wid:
            incoming.append(entry)
        elif v["from_hub"] == wid:
            outgoing.append(entry)
        elif v["at_hub"] == wid:
            parked.append(entry)
    return {"incoming": incoming, "outgoing": outgoing, "parked": parked}


def warehouse_state(wid, hub, room_defs, fleet, t, sample):
    rooms = []
    for r in room_defs:
        kind = ROOM_KINDS[r["kind"]]
        if sample:
            now = reading(wid, r, t)
            level, off = room_level(r["kind"], now["temp"])
        else:
            now, level, off = {"temp": None, "humidity": None, "door_open": None}, "none", None
        rooms.append({**{k: r[k] for k in ("id", "kind", "name", "stock", "pallets_used", "pallets_capacity")},
                      "min": kind["min"], "max": kind["max"], "level": level, "off_by": off, **now})
    levels = [r["level"] for r in rooms]
    return {
        "id": wid, "name": hub["name"], "city": hub["city"], "lat": hub["lat"], "lng": hub["lng"], "rooms": rooms,
        "level": "crit" if "crit" in levels else "warn" if "warn" in levels else "ok" if "ok" in levels else "none",
        "pallets_used": sum(r["pallets_used"] for r in rooms),
        "pallets_capacity": sum(r["pallets_capacity"] for r in rooms),
        "trucks": trucks_for(wid, fleet),
    }


def create_blueprint(my_space, get_fleet):
    """`my_space` returns the space of whoever is signed in, `get_fleet` a snapshot list of its live trucks."""
    bp = Blueprint("warehouse", __name__)

    @bp.route("/api/warehouse/state")
    def state():
        space, t = my_space(), time.time()
        fleet, hubs = get_fleet(space), space.hubs
        sample = not space.real_only
        return jsonify({"server_time": t, "sample_data": sample,
                        "warehouses": [warehouse_state(wid, hubs[wid], rooms, fleet, t, sample)
                                       for wid, rooms in list(space.rooms.items()) if wid in hubs]})

    @bp.route("/api/warehouse/history")
    def history():
        wid = request.args.get("warehouse", "")
        space = my_space()
        room = next((r for r in space.rooms.get(wid, []) if r["id"] == request.args.get("room")), None)
        if room is None:
            return jsonify({"status": "error", "message": "Unknown warehouse or room"}), 404
        hours = request.args.get("hours", 6, type=int)
        if hours not in HISTORY_HOURS:
            hours = 6
        now, step = time.time(), hours * 3600 / HISTORY_POINTS
        times = [now - step * i for i in range(HISTORY_POINTS, -1, -1)]
        return jsonify({"status": "ok", "sample_data": not space.real_only, "warehouse": wid, "room": room["id"], "hours": hours,
                        "points": [{"t": round(t), "temp": reading(wid, room, t)["temp"]} for t in ([] if space.real_only else times)]})

    return bp
