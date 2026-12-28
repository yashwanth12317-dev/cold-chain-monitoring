"""When a truck needs attention, and the alerts about it.

A truck has at most one open alert. It is updated while the trouble lasts, and it stays open after the truck
has recovered, so nobody misses that it happened. Acknowledging it moves it to the resolved list and
keeps the same trouble quiet until it has been over for RECOVER_SEC, or gets worse, or another kind of trouble starts.

Everything here is called with spaces.state_lock held.
"""
import time

from clock import india

FROZEN = (None, -18.0)      # coldest and warmest allowed for a truck without its own limits; None = no such limit
CRITICAL_OVER = 3.0         # this far outside the limits is critical, less is a warning
THAW_OVER = 8.0
OFFLINE_ALERT_SEC = 300     # a sensor that worked and has been silent this long
RECOVER_SEC = 120           # all good for this long means it is over, so a value going up and down is one alert
KEEP_RESOLVED = 50
DAY_TIME = "%d %b, %H:%M"
RANK = {"Warning": 2, "Critical": 3}


def limit_text(v):
    if v["temp_min"] is None:
        return f"{v['temp_max']:g}°C or colder"
    return f"{v['temp_min']:g} to {v['temp_max']:g}°C"


def classify(v):
    """Set deviation, alert_level and condition from the zone furthest outside this truck's limits."""
    if v["temp_avg"] is not None:
        v["deviation"] = round(v["temp_avg"] - v["temp_max"], 2)
    temps = [t for t in (v["temp_front"], v["temp_mid"], v["temp_rear"]) if t is not None]
    if not temps:
        v["alert_level"], v["condition"] = "No Data", "No temperature"
        return
    over = round(max(temps) - v["temp_max"], 2)
    under = round(v["temp_min"] - min(temps), 2) if v["temp_min"] is not None else 0
    if over <= 0 and under <= 0:
        v["alert_level"], v["condition"] = "No Alert", "Safe"
    elif over >= under:
        v["alert_level"] = "Critical" if over > CRITICAL_OVER else "Warning"
        v["condition"] = ("Thawing Risk" if over >= THAW_OVER and v["temp_max"] < 0
                          else "High Risk" if over > CRITICAL_OVER else "Too warm")
    else:
        v["alert_level"] = "Critical" if under > CRITICAL_OVER else "Warning"
        v["condition"] = "Freezing Risk" if under > CRITICAL_OVER else "Too cold"


def _troubles(v, now):
    """What is wrong right now, as {kind: how bad}, and the kinds that can't be judged right now."""
    bad, unknown = {}, set()
    if v["alert_level"] == "No Data":
        unknown.add("temp")
    elif v["alert_level"] in RANK:
        bad["temp"] = RANK[v["alert_level"]]
    if v["door_status"] == "Open":
        bad["door"] = 1
    if v["sensor_id"] and not v.get("sensor_last_seen"):
        unknown.add("offline")      # nothing from it since the server started
    elif v["sensor_id"] and now - v["sensor_last_seen"] >= OFFLINE_ALERT_SEC:
        bad["offline"] = 2
    return bad, unknown


def _describe(v, bad):
    kind = max(bad, key=bad.get)
    if kind == "temp":
        text = f"Limit is {limit_text(v)}." + (" The door is open." if "door" in bad else "")
        return v["condition"], text
    if kind == "offline":
        return "Sensor stopped", f"No reading from {v['sensor_id']} since {india(v['sensor_last_seen'], '%H:%M')}. Check its power and signal."
    return "Door open", "The temperature is still within the limit."


def _show(alert, v):
    alert.update({k: v[k] for k in ("temp_front", "temp_mid", "temp_rear", "door_status")},
                 gradient=v["thermal_gradient"], route=v["route_name"])


def watch(space, v, now=None):
    """Open, update or finish the alert of one truck."""
    now = time.time() if now is None else now
    vid = v["vehicle_id"]
    alert = next((a for a in space.alerts if a["vehicle_id"] == vid), None)
    quiet = space.quiet.get(vid, {})        # kind -> [how bad it was when acknowledged, when it stopped or None]
    bad, unknown = _troubles(v, now)

    for kind, state in list(quiet.items()):
        if kind in bad or kind in unknown:
            state[1] = None
        elif state[1] is None:
            state[1] = now
        elif now - state[1] >= RECOVER_SEC:
            del quiet[kind]
            space.unsaved = True
    if not quiet:
        space.quiet.pop(vid, None)

    if alert is None:
        if any(rank > quiet.get(kind, [0])[0] for kind, rank in bad.items()):
            condition, text = _describe(v, bad)
            alert = {"id": f"ALT-{vid}-{int(now * 1000)}", "vehicle_id": vid, "timestamp": india(now, DAY_TIME), "raw_time": now,
                     "alert_level": "Critical" if max(bad.values()) == RANK["Critical"] else "Warning",
                     "condition": condition, "event_class": text, "kinds": dict(bad), "ok_since": None, "recovered": None}
            _show(alert, v)
            space.alerts.insert(0, alert)
            space.raised.append(dict(alert))
            space.unsaved = True
        return

    if bad or unknown & set(alert["kinds"]):
        alert["ok_since"] = None
        if bad and alert["recovered"]:
            alert["recovered"] = None
            space.unsaved = True
        if any(rank > alert["kinds"].get(kind, 0) for kind, rank in bad.items()):
            if max(bad.values()) >= max(alert["kinds"].values()):     # the card tells the worst of it
                alert["condition"], alert["event_class"] = _describe(v, bad)
            alert["kinds"] = {k: max(bad.get(k, 0), alert["kinds"].get(k, 0)) for k in {*bad, *alert["kinds"]}}
            if max(alert["kinds"].values()) == RANK["Critical"] and alert["alert_level"] != "Critical":
                alert["alert_level"] = "Critical"
                space.raised.append({**alert, "temp_mid": v["temp_mid"]})
            space.unsaved = True
        if "temp" not in unknown:
            _show(alert, v)
    elif alert["ok_since"] is None:
        alert["ok_since"] = now
        _show(alert, v)
    elif now - alert["ok_since"] >= RECOVER_SEC:
        _show(alert, v)
        if not alert["recovered"]:
            alert["recovered"] = india(alert["ok_since"], "%H:%M")
            space.unsaved = True


def acknowledge(space, alert_id, who, note):
    """Move an open alert to the resolved list. Returns it, or None when there is no such alert."""
    alert = next((a for a in space.alerts if a["id"] == alert_id), None)
    if not alert:
        return None
    space.alerts.remove(alert)
    alert.update(acknowledged=True, responder=who, action_taken=note, ack_time=india(fmt=DAY_TIME))
    space.audit.insert(0, alert)
    del space.audit[KEEP_RESOLVED:]
    if not alert["recovered"]:
        quiet = space.quiet.setdefault(alert["vehicle_id"], {})
        for kind, rank in alert["kinds"].items():
            quiet[kind] = [max(rank, quiet.get(kind, [0])[0]), alert["ok_since"]]
    space.unsaved = True
    return alert


def forget_truck(space, vid):
    space.alerts[:] = [a for a in space.alerts if a["vehicle_id"] != vid]
    space.quiet.pop(vid, None)
    space.unsaved = True
