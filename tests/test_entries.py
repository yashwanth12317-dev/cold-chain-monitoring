"""Run with: python -m unittest discover tests"""
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from werkzeug.security import generate_password_hash

os.environ.update(DASHBOARD_USERNAME="Boss", DASHBOARD_PASSWORD_HASH=generate_password_hash("owner-pass", method="pbkdf2:sha256:1000"),
                  SUPABASE_URL="", SUPABASE_KEY="", APP_STORE_SECRET="",
                  APP_STORE_FILE=os.path.join(tempfile.mkdtemp(), "data.json"))
os.environ.pop("RENDER", None)

import accounts
import app as site
import alerts
import entries
import warehouse
from store import Store, StoreError, store

TRUCK = {"vehicle_id": "tn 99 zz 1234", "name": "Test Truck", "route_color": "#3b82f6", "at_hub": "erode", "sensor_id": ""}
TRIP = {"vehicle_id": "TN-99-ZZ-1234", "driver": "D'Souza", "driver_phone": "+91 98422 71045", "product": "Milk",
        "cargo_load_kg": "1200", "cargo_val_inr": 50000, "from_hub": "erode", "to_hub": "salem"}
ROOMS = [{"kind": "frozen", "name": "Cold A", "stock": "Ice cream", "pallets_used": 5, "pallets_capacity": 20},
         {"kind": "dock", "name": "Dock", "stock": "", "pallets_used": 0, "pallets_capacity": 4}]
HOUSE = {"city": "Hosur", "name": "Hosur Cold Store", "lat": 12.74, "lng": 77.82, "rooms": ROOMS}


def login(username="boss", password="owner-pass"):
    c = site.app.test_client()
    return c, c.post("/login", json={"username": username, "password": password})


def reading(**k):
    """Send a reading like a device that has the right key."""
    sensor = entries.clean_sensor(k.get("sensor_id") or k.get("vehicle_id")) or ""
    return site.app.test_client().post("/api/telemetry", json={"sensor_key": site.sensor_keys.make_key(site._sensor_secret(), sensor), **k})


class ColourTest(unittest.TestCase):
    def test_form_and_server_offer_the_same_colours_and_each_has_a_picture(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        with open(os.path.join(root, "frontend", "src", "lib", "fleet.js"), encoding="utf-8") as f:
            rows = re.findall(r"hex: '(#\w+)', name: '[^']+', pic: '([^']+)'", f.read())
        self.assertEqual({h for h, _ in rows}, entries.COLOURS)
        for _, pic in rows:
            self.assertTrue(os.path.exists(os.path.join(root, "static", "app", "trucks", pic + ".webp")), pic)


class CachingTest(unittest.TestCase):
    def test_browsers_keep_website_files_but_never_data(self):
        c, _ = login()
        page = c.get("/").get_data(as_text=True)
        script = re.search(r'src="(/static/app/assets/[^"]+)"', page).group(1)
        for path, keep in ((script, "immutable"), ("/static/app/intro/intro_wide.mp4", "max-age=604800"),
                           ("/", "no-store"), ("/static/app/index.html", "no-store"), ("/api/me", "no-store"),
                           ("/static/app/assets/missing.js", "no-store")):
            with self.subTest(path), c.get(path) as r:
                self.assertIn(keep, r.headers["Cache-Control"])
                self.assertNotEqual((keep, "Pragma" in r.headers), ("no-store", False))


class EntriesTest(unittest.TestCase):
    def setUp(self):
        accounts._recent.clear()
        site._login_fails.clear()
        self.owner, r = login()
        self.assertEqual(r.status_code, 200)

    def truck(self, vid):
        return self.owner.get("/api/fleet/state").json["fleet"].get(vid)

    def restart(self):
        """What a fresh server would show from the saved records and the built-in fleet."""
        code = ("import json, app; f = app.FLEET_LORRIES; "
                "print('OUT' + json.dumps([f, app.OWNER.entries.trips]))")
        out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=os.path.dirname(site.__file__)).stdout
        return json.loads(out.split("OUT")[1])

    def test_truck_then_trip_then_parked(self):
        r = self.owner.post("/api/trucks", json=TRUCK)
        vid = r.json["id"]
        self.assertEqual((r.status_code, vid), (201, "TN-99-ZZ-1234"))
        v = self.truck(vid)
        self.assertEqual((v["trip_id"], v["at_hub"], v["driver"], v["sensor_id"], v["route_name"]), (None, "erode", "", None, "Parked at Erode"))
        parked = lambda wid, k: [t["vehicle_id"] for w in self.owner.get("/api/warehouse/state").json["warehouses"] if w["id"] == wid for t in w["trucks"][k]]
        self.assertIn(vid, parked("erode", "parked"))
        self.assertEqual(self.owner.post("/api/trucks", json=TRUCK).status_code, 409)

        r = self.owner.post("/api/trips", json=TRIP)
        self.assertEqual(r.status_code, 201)
        tid = r.json["id"]
        v = self.truck(vid)
        self.assertGreater(len(v["waypoints"]), 2)  # reuses the known Erode to Salem road
        self.assertEqual((v["trip_id"], v["driver"], v["to_hub"], v["at_hub"]), (tid, "D'Souza", "salem", None))
        self.assertIn(vid, parked("salem", "incoming"))
        self.assertEqual(self.owner.post("/api/trips", json=TRIP).json["field"], "vehicle_id")   # one trip at a time

        self.assertEqual(self.owner.put(f"/api/trucks/{vid}", json={**TRUCK, "name": "Renamed"}).status_code, 200)
        self.assertEqual(self.owner.put(f"/api/trips/{tid}", json={**TRIP, "driver": "New Driver"}).status_code, 200)
        fleet, _ = self.restart()
        self.assertEqual([fleet[vid][k] for k in ("name", "driver", "trip_id", "to_hub")], ["Renamed", "New Driver", tid, "salem"])

        self.assertEqual(self.owner.post(f"/api/trips/{tid}/end").status_code, 200)
        self.assertEqual(self.owner.post(f"/api/trips/{tid}/end").status_code, 409)
        self.assertEqual(self.owner.get("/api/fleet/state").json["past_trips"][0]["driver"], "New Driver")
        for v in (self.truck(vid), self.restart()[0][vid]):
            self.assertEqual((v["trip_id"], v["at_hub"], v["driver"]), (None, "salem", ""))
        self.assertIn(vid, parked("salem", "parked"))
        self.assertEqual(self.owner.delete(f"/api/trucks/{vid}").status_code, 200)
        self.assertIsNone(self.truck(vid))

    def test_trip_moves_with_the_clock_and_arrives(self):
        v = {"trip_started": 1000, "trip_minutes": 100}
        for now, share, eta, label in ((1000, 0, "1h 40m", "On Route"), (4000, .5, "0h 50m", "On Route"), (99999, 1, "Arrived", "Arrived")):
            entries.trip_clock(v, now)
            self.assertEqual((v["progress"], v["eta"], v["status_label"]), (share, eta, label))

    def test_bad_truck_or_trip_names_the_field(self):
        for key, bad in (("vehicle_id", "HELLO"), ("name", ""), ("name", "<b>x"), ("route_color", "red"), ("at_hub", "nowhere"), ("at_hub", ""), ("sensor_id", "<x>")):
            r = self.owner.post("/api/trucks", json={**TRUCK, key: bad})
            self.assertEqual((r.status_code, r.json["field"]), (400, key), bad)
        self.owner.post("/api/trucks", json=TRUCK)
        for key, bad in (("vehicle_id", "x"), ("driver", ""), ("driver_phone", "abc"), ("cargo_load_kg", "-1"),
                         ("cargo_val_inr", "nan"), ("from_hub", "nowhere"), ("to_hub", "erode")):
            r = self.owner.post("/api/trips", json={**TRIP, key: bad})
            self.assertEqual((r.status_code, r.json["field"]), (400, key), bad)
        self.owner.delete("/api/trucks/TN-99-ZZ-1234")

    def test_built_in_trip_keeps_its_road_until_it_ends(self):
        vid = "TN-33-CC-618"                               # runs to a place that is not a warehouse
        before = dict(site.FLEET_LORRIES[vid])
        body = {**{k: before[k] for k in TRIP}, "driver": "Somebody Else"}
        self.assertEqual(self.owner.put(f"/api/trips/first-{vid}", json=body).status_code, 200)
        after = site.FLEET_LORRIES[vid]
        self.assertEqual((after["driver"], after["waypoints"], after["route_name"]), ("Somebody Else", before["waypoints"], before["route_name"]))
        self.assertEqual(self.owner.post(f"/api/trips/first-{vid}/end").status_code, 200)
        for v in (self.truck(vid), self.restart()[0][vid]):
            self.assertEqual((v["trip_id"], v["at_hub"], v["at_city"]), (None, None, "Kallakurichi"))
        body = {"name": "Same Place", "route_color": before["route_color"], "at_hub": "", "sensor_id": vid}
        self.assertEqual(self.owner.put(f"/api/trucks/{vid}", json=body).status_code, 200)
        self.assertEqual(self.truck(vid)["at_city"], "Kallakurichi")

    def test_a_sensor_is_chosen_for_a_truck_and_moves(self):
        post = reading
        self.assertEqual(post(vehicle_id="TN-39-CC-735", temp_mid=-19).json["vehicle_id"], "TN-39-CC-735")   # sensors set up before still work
        self.assertEqual(post(sensor_id="fg-01", temperature=-19.5).status_code, 202)                        # heard, in no truck yet
        self.assertEqual(post(sensor_id="<b>").status_code, 400)
        row = lambda: next(s for s in self.owner.get("/api/sensors").json["sensors"] if s["id"] == "FG-01")
        self.assertEqual((row()["vehicle_id"], row()["temp"]), (None, -19.5))
        self.owner.post("/api/trucks", json={**TRUCK, "sensor_id": "fg-01"})
        self.assertEqual(post(sensor_id="FG-01", temperature=-20).json["vehicle_id"], "TN-99-ZZ-1234")
        self.owner.post("/api/trucks", json={**TRUCK, "vehicle_id": "TN-99-ZZ-2", "sensor_id": "FG-01"})
        self.assertEqual((self.truck("TN-99-ZZ-1234")["sensor_id"], row()["vehicle_id"]), (None, "TN-99-ZZ-2"))
        self.assertEqual(self.restart()[0]["TN-99-ZZ-1234"]["sensor_id"], None)
        for i in range(80):
            post(sensor_id=f"spam-{i}")
        self.assertLessEqual(len(site.OWNER.entries.heard), entries.MAX_HEARD + 9)
        for vid in ("TN-99-ZZ-1234", "TN-99-ZZ-2"):
            self.owner.delete(f"/api/trucks/{vid}")

    def test_sensors_from_before_a_restart_can_be_put_in_a_truck_from_the_list(self):
        a, b = "TN-39-CC-735", "TN-33-CC-618"
        key = lambda sid: site.sensor_keys.make_key(site._sensor_secret(), sid)
        rows = [{"sensor_id": "fg-old", "temperature": 32.4, "age_sec": 7200, "sensor_key": key("FG-OLD")},
                {"sensor_id": "FG-OLD", "temperature": 30, "age_sec": 9000, "sensor_key": key("FG-OLD")},
                {"sensor_id": "FG-OLD", "temperature": 99, "age_sec": 5, "sensor_key": "WRONG"},        # a made-up row does not hide it
                {"sensor_id": "FG-FAKE", "temperature": 1, "age_sec": 5, "sensor_key": key("FG-OLD")},
                {"sensor_id": "FG-NOKEY", "temperature": 1, "age_sec": 5},
                {"sensor_id": "FG-LIVE", "temperature": -19, "age_sec": 3, "sensor_key": key("FG-LIVE")}]
        with mock.patch.object(site.store, "known_sensors", return_value=rows):
            site.remember_sensors()
        row = lambda sid: next(s for s in self.owner.get("/api/sensors").json["sensors"] if s["id"] == sid)
        self.assertEqual((row("FG-OLD")["temp"], row("FG-OLD")["vehicle_id"]), (32.4, None))
        self.assertAlmostEqual(row("FG-OLD")["seconds_ago"], 7200, delta=2)
        self.assertFalse({"FG-FAKE", "FG-NOKEY"} & {s["id"] for s in self.owner.get("/api/sensors").json["sensors"]})
        put = lambda sid, vid, c=self.owner: c.put(f"/api/sensors/{sid}", json={"vehicle_id": vid})
        self.assertEqual(put("FG-OLD", a).status_code, 200)
        self.assertEqual((self.truck(a)["sensor_id"], row("FG-OLD")["vehicle_id"]), ("FG-OLD", a))
        self.assertEqual(put("FG-OLD", b).status_code, 200)                          # moving it empties the first truck
        self.assertEqual((self.truck(a)["sensor_id"], self.truck(b)["sensor_id"]), (None, "FG-OLD"))
        self.assertEqual(self.restart()[0][b]["sensor_id"], "FG-OLD")
        self.assertEqual(put("FG-LIVE", b).status_code, 200)                         # one sensor per truck
        self.assertEqual((self.truck(b)["sensor_id"], row("FG-OLD")["vehicle_id"]), ("FG-LIVE", None))
        self.assertEqual(put("FG-LIVE", "").status_code, 200)
        self.assertIsNone(self.truck(b)["sensor_id"])
        self.assertEqual([put("NEVER-SEEN", a).status_code, put("FG-OLD", "TN-00-XX-0").status_code, put("<b>", a).status_code], [404, 404, 404])
        asha, _ = self.signup("asha")
        self.assertEqual(put("FG-OLD", a, asha).status_code, 404)                    # another account cannot reach it
        self.owner.delete("/api/people/asha@gmail.com")
        for vid in (a, b):
            put(vid, vid)
            self.owner.put(f"/api/trucks/{vid}", json={**{k: self.truck(vid)[k] for k in ("name", "route_color")}, "at_hub": self.truck(vid)["at_hub"] or "", "sensor_id": vid})

    def test_readings_written_straight_to_supabase_reach_the_chosen_truck(self):
        rows = [{"id": 7, "sensor_id": "fg-direct", "temperature": -19.5, "gps_lat": 11.341, "gps_lng": 77.7172, "speed_kmh": 40, "battery_percent": 81.5, "age_sec": 4,
                 "sensor_key": site.sensor_keys.make_key(site._sensor_secret(), "FG-DIRECT")},
                {"id": 8, "sensor_id": "fg-fake", "temperature": 5, "age_sec": 1, "sensor_key": None}]
        with mock.patch.object(site.store, "new_readings", return_value=rows) as new:
            self.assertEqual(site.pull_readings(3), 8)
            new.assert_called_with(3, site.SENSOR_TIMEOUT_SEC)
            self.assertNotIn("FG-FAKE", site.OWNER.entries.heard)          # anyone can add a row, but not with the right key
            self.assertIn("FG-DIRECT", [s["id"] for s in self.owner.get("/api/sensors").json["sensors"]])   # can be picked for a truck
            self.owner.post("/api/trucks", json={**TRUCK, "sensor_id": "FG-DIRECT"})
            site.pull_readings(3)
            v = self.truck("TN-99-ZZ-1234")
            self.assertEqual((v["temp_mid"], v["gps_lat"], v["speed_kmh"], v["battery_percent"], v["data_source"]), (-19.5, 11.341, 40, 81.5, "sensor"))
            self.assertAlmostEqual(site.time.time() - v["sensor_last_seen"], 4, delta=1)
            new.return_value = []
            self.assertEqual(site.pull_readings(7), 7)
        self.owner.delete("/api/trucks/TN-99-ZZ-1234")

    def test_only_a_battery_level_the_sensor_sent_is_saved_as_real(self):
        with mock.patch.object(site.db, "sync_vehicle_and_telemetry") as save:
            def sent(**k):
                reading(vehicle_id="TN-39-CC-735", temp_mid=-19, **k)
                return next(c.args[0]["battery_percent"] for c in reversed(save.call_args_list) if c.kwargs.get("force"))
            v = site.OWNER.fleet["TN-39-CC-735"]
            self.assertIsNone(sent())                              # the made-up level of the demo truck is not a reading
            for bad in (-1, 101, "full", float("nan")):
                self.assertIsNone(sent(battery_percent=bad), bad)
            self.assertEqual(sent(battery_percent=55.5), 55.5)
            with site.state_lock:
                site.tick(site.OWNER, "00:00:00")
            self.assertEqual(v["battery_percent"], 55.5)           # and it does not drain like the made-up one
            self.assertEqual(sent(battery_percent=0), 0)
            v.update(battery_percent=90.0, battery_seen=0, sensor_last_seen=0)

    def test_trucks_saved_before_trips_existed_keep_everything(self):
        old = {k: v for k, v in {**TRIP, "name": "Old Truck", "route_color": "#3b82f6", "cargo_load_kg": 1200}.items() if k != "vehicle_id"}
        site.OWNER.entries.saved.put("truck", "TN-99-ZZ-3", old)
        with site.state_lock:
            site.OWNER.entries._apply_truck("TN-99-ZZ-3", old)
        for v in (self.truck("TN-99-ZZ-3"), self.restart()[0]["TN-99-ZZ-3"]):
            self.assertEqual((v["driver"], v["trip_id"], v["sensor_id"], v["to_hub"]), ("D'Souza", "first-TN-99-ZZ-3", "TN-99-ZZ-3", "salem"))
        self.owner.put("/api/trucks/TN-99-ZZ-3", json={**TRUCK, "name": "New Name"})
        v = self.restart()[0]["TN-99-ZZ-3"]
        self.assertEqual((v["name"], v["driver"], v["trip_id"]), ("New Name", "D'Souza", "first-TN-99-ZZ-3"))
        self.owner.delete("/api/trucks/TN-99-ZZ-3")

    def test_every_saved_row_is_read(self):
        s, rows = Store(), [{"kind": "trip", "id": str(i), "data": {}} for i in range(2500)]
        s.mode = "supabase"
        s._rpc = lambda name, q: rows[q["offset"]:q["offset"] + q["limit"]]
        self.assertEqual(len(s._read()), 2500)

    def test_warehouse_is_added_edited_and_protected_while_in_use(self):
        r = self.owner.post("/api/warehouses", json=HOUSE)
        self.assertEqual((r.status_code, r.json["id"]), (201, "hosur"))
        self.assertEqual(self.owner.get("/warehouse/hosur").status_code, 200)
        self.assertEqual(self.owner.get("/api/warehouse/history?warehouse=hosur&room=cold-a&hours=1").status_code, 200)
        self.assertEqual(self.owner.post("/api/trucks", json={**TRUCK, "vehicle_id": "TN-99-ZZ-1", "at_hub": "hosur"}).status_code, 201)
        self.assertIn("TN-99-ZZ-1", self.owner.delete("/api/warehouses/hosur").json["message"])
        rooms = [dict(r) for r in warehouse.WAREHOUSE_ROOMS["hosur"]]
        rooms[0]["pallets_used"] = 9
        self.assertEqual(self.owner.put("/api/warehouses/hosur", json={**HOUSE, "lat": 0, "rooms": rooms}).status_code, 200)
        self.assertEqual((warehouse.WAREHOUSE_ROOMS["hosur"][0]["id"], site.KONGU_HUBS["hosur"]["lat"]), ("cold-a", 12.74))
        self.owner.delete("/api/trucks/TN-99-ZZ-1")
        self.assertEqual(self.owner.delete("/api/warehouses/hosur").status_code, 200)
        self.assertEqual(self.owner.get("/api/warehouse/state").status_code, 200)

    def test_bad_warehouse(self):
        for change, field in (({"city": "salem"}, "city"), ({"lat": "x"}, "lat"), ({"rooms": []}, "rooms"), ({"rooms": ROOMS[1:]}, "rooms"),
                              ({"rooms": [ROOMS[0], ROOMS[1], ROOMS[1]]}, "rooms"),
                              ({"rooms": [{**ROOMS[0], "pallets_used": 99}]}, "rooms.0.pallets_used")):
            r = self.owner.post("/api/warehouses", json={**HOUSE, **change})
            self.assertEqual((r.status_code, r.json["field"]), (400, field))

    def test_gmail_signup_is_signed_in_at_once_and_loses_access_when_removed(self):
        member = site.app.test_client()
        r = member.post("/api/signup", json={"name": "Asha", "email": "Asha.K@Gmail.com", "password": "long-enough"})
        self.assertEqual(r.status_code, 201)
        self.assertNotIn("long-enough", str(store.records["account"]))
        self.assertEqual((member.get("/api/me").json["name"], member.get("/api/me").json["is_owner"]), ("Asha", False))
        row = next(p for p in self.owner.get("/api/people").json["people"] if p["username"] == "ashak@gmail.com")
        self.assertEqual(row["login"], "asha.k@gmail.com")
        self.assertNotIn("password_hash", row)
        for same in ("asha.k@gmail.com", "ASHAK@gmail.com ", "ashak+work@googlemail.com"):
            self.assertEqual(login(same, "long-enough")[1].status_code, 200, same)
            again = site.app.test_client().post("/api/signup", json={"name": "Not Asha", "email": same, "password": "other-password"})
            self.assertEqual((again.status_code, again.json["field"]), (409, "email"))
        self.assertEqual(login("asha.k@gmail.com", "wrong-pass")[1].status_code, 401)
        for method, url in (("get", "/api/people"), ("delete", "/api/people/ashak@gmail.com"), ("get", "/api/db/status"),
                            ("post", "/api/config/geoapify")):
            self.assertEqual(getattr(member, method)(url, json={}).status_code, 403, url)
        self.assertEqual(member.get("/classic").status_code, 302)
        self.owner.delete("/api/people/ashak@gmail.com")
        self.assertEqual(member.get("/api/fleet/state").status_code, 401)

    def test_accounts_from_before_gmail_can_sign_in_and_get_a_space(self):
        old = {"name": "Ravi", "status": "waiting", "created": 5, "password_hash": generate_password_hash("long-enough")}
        store.put("account", "ravi", old)
        ravi, r = login("Ravi", "long-enough")
        self.assertEqual((r.status_code, ravi.get("/api/fleet/state").json["fleet"]), (200, {}))
        self.assertEqual(ravi.post("/api/warehouses", json=HOUSE).status_code, 201)
        self.owner.delete("/api/people/ravi")

    def signup(self, name):
        c = site.app.test_client()
        self.assertEqual(c.post("/api/signup", json={"name": name, "email": f"{name}@gmail.com", "password": "long-enough"}).status_code, 201)
        return c, c.get("/api/sensors").json["prefix"]

    def test_each_account_has_its_own_space(self):
        """Two people use the same plate, city and trip; neither they nor the owner see each other's."""
        self.owner.post("/api/trucks", json={**TRUCK, "name": "Owner Secret"})
        before = self.owner.get("/api/fleet/state").json
        (asha, a_code), (zoya, z_code) = self.signup("asha"), self.signup("zoya")
        self.assertNotEqual(a_code, z_code)

        # A new account starts with nothing, wherever it looks
        state = asha.get("/api/fleet/state").json
        self.assertEqual([state[k] for k in ("fleet", "hubs", "past_trips", "active_alerts", "audit_log", "fleet_history", "active_vehicle")],
                         [{}, {}, [], [], [], {}, None])
        self.assertEqual(set(state["fleet_summary"].values()), {0})
        self.assertEqual(asha.get("/api/warehouse/state").json["warehouses"], [])
        self.assertEqual(asha.get("/api/sensors").json["sensors"], [])
        self.assertEqual(len(asha.get("/api/export/csv").text.splitlines()), 1)   # only the column names
        for url in ("/api/telemetry/history?vehicle_id=TN-33-CC-204", "/api/telemetry/history", "/api/warehouse/history?warehouse=salem&room=dock"):
            self.assertEqual(asha.get(url).status_code, 404, url)

        # and cannot change what it cannot see
        tid = "first-TN-33-CC-204"
        for method, url, body in (("put", "/api/trucks/TN-33-CC-204", TRUCK), ("delete", "/api/trucks/TN-33-CC-204", {}),
                                  ("put", f"/api/trips/{tid}", TRIP), ("post", f"/api/trips/{tid}/end", {}),
                                  ("put", "/api/warehouses/salem", HOUSE), ("delete", "/api/warehouses/salem", {}),
                                  ("post", "/api/vehicle/select", {"vehicle_id": "TN-33-CC-204"}),
                                  ("post", "/api/ai/diagnose", {"vehicle_id": "TN-33-CC-204"}), ("post", "/api/ai/diagnose", {})):
            self.assertEqual(getattr(asha, method)(url, json=body).status_code, 404, url)
        self.assertEqual(asha.post("/api/trucks", json=TRUCK).json["field"], "at_hub")   # the owner's warehouse is not hers

        for c, who in ((asha, "Asha"), (zoya, "Zoya")):
            for city in ("Erode", "Salem"):
                self.assertEqual(c.post("/api/warehouses", json={**HOUSE, "city": city, "name": f"{who} {city}", "lng": 77 + len(city)}).status_code, 201)
            self.assertEqual(c.post("/api/trucks", json={**TRUCK, "name": f"{who} Truck"}).status_code, 201)
            self.assertEqual(c.post("/api/trips", json={**TRIP, "driver": f"{who} Driver"}).status_code, 201)
        with site.state_lock:
            for space in site.spaces.MEMBERS.values():
                site.tick(space, "00:00:00")
        everything = lambda c: "".join(c.get(u).text for u in ("/api/fleet/state", "/api/warehouse/state", "/api/sensors", "/api/export/csv"))
        for c, own, others in ((asha, "Asha", ("Zoya", "Owner Secret", "TN-33-CC-204")), (zoya, "Zoya", ("Asha", "Owner Secret", "TN-33-CC-204")),
                               (self.owner, "Owner Secret", ("Asha", "Zoya"))):
            seen = everything(c)
            self.assertIn(own, seen)
            for other in others:
                self.assertNotIn(other, seen, seen[max(0, seen.find(other) - 80):][:160])
        self.assertEqual(self.owner.get("/api/fleet/state").json["fleet"].keys(), before["fleet"].keys())

        self.assertEqual(asha.get("/api/fleet/state").json["fleet_summary"]["total_transports"], 1)
        self.assertEqual(asha.post("/api/ai/diagnose", json={"vehicle_id": "TN-99-ZZ-1234"}).status_code, 409)   # no sensor, no advice

        # A restart puts everyone's things back in their own space
        out = subprocess.run([sys.executable, "-c", "import json, app; print('OUT' + json.dumps([app.FLEET_LORRIES['TN-99-ZZ-1234']['name'], "
                              "sorted((s.code + '-', s.fleet['TN-99-ZZ-1234']['driver'], sorted(s.rooms)) for s in app.spaces.MEMBERS.values())]))"],
                             capture_output=True, text=True, cwd=os.path.dirname(site.__file__)).stdout
        self.assertEqual(json.loads(out.split("OUT")[1]), ["Owner Secret", sorted([[a_code, "Asha Driver", ["erode", "salem"]], [z_code, "Zoya Driver", ["erode", "salem"]]])])

        # Removing an account deletes its things and nobody else's
        self.owner.delete("/api/people/asha@gmail.com")
        self.assertNotIn(a_code[:-1], str(store.records))
        self.assertEqual(asha.get("/api/fleet/state").status_code, 401)
        self.assertIn("Zoya Truck", everything(zoya))
        again, code = self.signup("asha")
        self.assertEqual((again.get("/api/fleet/state").json["fleet"], code == a_code), ({}, False))
        for vid in ("TN-99-ZZ-1234",):
            self.assertEqual(zoya.delete(f"/api/trucks/{vid}").status_code, 200)       # the last one may go too
            self.owner.delete(f"/api/trucks/{vid}")
        for wid in ("erode", "salem"):
            self.assertEqual(zoya.delete(f"/api/warehouses/{wid}").status_code, 200)
        for name in ("asha", "zoya"):
            self.owner.delete(f"/api/people/{name}@gmail.com")

    def test_a_sensor_only_reaches_the_space_whose_code_it_has(self):
        (asha, a_code), (zoya, z_code) = self.signup("asha"), self.signup("zoya")
        for c in (asha, zoya):
            c.post("/api/warehouses", json={**HOUSE, "city": "Erode"})
        r = asha.post("/api/trucks", json={**TRUCK, "sensor_id": "FG-SENSOR-01"})
        self.assertEqual((r.status_code, r.json["field"]), (400, "sensor_id"))
        self.assertEqual(asha.post("/api/trucks", json={**TRUCK, "sensor_id": f"{z_code}01"}).status_code, 400)
        self.assertEqual(asha.post("/api/trucks", json={**TRUCK, "sensor_id": f"{a_code}01"}).status_code, 201)
        zoya.post("/api/trucks", json={**TRUCK, "sensor_id": f"{z_code}01"})
        post = lambda sid, t: reading(sensor_id=sid, temperature=t)
        self.assertEqual(post(f"{a_code}01", -21.5).status_code, 201)
        self.assertEqual(post(f"{a_code}02", -5).status_code, 202)
        self.assertEqual(post("FG-SENSOR-01", -7).status_code, 202)
        ids = lambda c: {s["id"] for s in c.get("/api/sensors").json["sensors"]}
        temp = lambda c: c.get("/api/fleet/state").json["fleet"]["TN-99-ZZ-1234"]["temp_mid"]
        self.assertEqual(ids(asha), {f"{a_code}01", f"{a_code}02"})
        self.assertEqual(ids(zoya), {f"{z_code}01"})
        self.assertIn("FG-SENSOR-01", ids(self.owner))
        self.assertNotIn(a_code, str(ids(self.owner)))
        self.assertEqual(temp(asha), -21.5)
        self.assertNotEqual(temp(zoya), -21.5)
        for name in ("asha", "zoya"):
            self.owner.delete(f"/api/people/{name}@gmail.com")

    def test_only_the_owner_sees_made_up_data(self):
        """A member sees nothing until a real sensor reports, and then only what it sent."""
        asha, code = self.signup("asha")
        for city in ("Erode", "Salem"):
            asha.post("/api/warehouses", json={**HOUSE, "city": city, "lng": 77 + len(city)})
        asha.post("/api/trucks", json={**TRUCK, "sensor_id": f"{code}01"})
        vid, sensed = "TN-99-ZZ-1234", ("temp_front", "temp_mid", "temp_rear", "temp_avg", "thermal_gradient", "deviation", "humidity", "door_status", "battery_percent", "speed_kmh")
        state = lambda: asha.get("/api/fleet/state").json
        truck = lambda: state()["fleet"][vid]
        space = lambda: next(iter(site.spaces.MEMBERS.values()))
        def tick():
            with site.state_lock:
                site.tick(space(), "00:00:00")
        csv = lambda: asha.get("/api/export/csv").text.splitlines()[1:]
        points = lambda: asha.get(f"/api/telemetry/history?vehicle_id={vid}").json["points"]

        def nothing():
            tick()
            v = truck()
            self.assertEqual([v[k] for k in sensed], [None] * len(sensed))
            self.assertEqual((v["alert_level"], v["data_source"], state()["fleet_summary"]["no_data_count"], state()["fleet_summary"]["safe_count"]), ("No Data", "none", 1, 0))
            self.assertEqual((state()["active_alerts"], state()["fleet_history"][vid], points(), csv()), ([], [], [], []))
        nothing()
        self.assertEqual(truck()["gps_lat"], 12.74)                       # parked where the person said
        asha.post("/api/trips", json=TRIP)
        nothing()
        self.assertEqual([truck()[k] for k in ("gps_lat", "gps_lng", "progress", "eta")], [None] * 4)

        for w in asha.get("/api/warehouse/state").json["warehouses"]:
            self.assertEqual((w["level"], w["pallets_used"]), ("none", 5))   # pallets are what the person typed
            self.assertEqual({(r["temp"], r["humidity"], r["door_open"], r["level"]) for r in w["rooms"]}, {(None, None, None, "none")})
        self.assertEqual(asha.get("/api/warehouse/history?warehouse=erode&room=cold-a").json["points"], [])

        # Their board sends one temperature and GPS: one temperature it stays
        with mock.patch.object(store, "save_reading") as save:
            post = lambda **k: reading(sensor_id=f"{code}01", **k)
            self.assertEqual(post(temperature=-21.5, gps_lat=11.3, gps_lng=77.7).status_code, 201)
            self.assertEqual([save.call_args[0][1][k] for k in ("temp_front", "temp_mid", "temp_rear", "speed_kmh", "gps_lat")], [None, -21.5, None, None, 11.3])
            tick()
            v = truck()
            self.assertEqual([v[k] for k in sensed], [None, -21.5, None, -21.5, None, -3.5, None, None, None, None])
            self.assertEqual((v["gps_lat"], v["eta"], v["alert_level"], v["data_source"], len(points()), len(csv())), (11.3, None, "No Alert", "sensor", 1, 1))
            post(gps_lat=11.4, gps_lng=77.7)                                 # no temperature in this one, so none is saved or drawn
            self.assertIsNone(save.call_args[0][1]["temp_mid"])
            self.assertEqual((len(points()), truck()["gps_lat"]), (1, 11.4))
            self.assertIsNone(save.call_args[0][1]["battery_percent"])
            post(temperature=-21.5, battery_percent=64.26)
            self.assertEqual((save.call_args[0][1]["battery_percent"], truck()["battery_percent"]), (64.3, 64.3))
            post(temperature=-9)
            self.assertEqual((save.call_args[0][1]["battery_percent"], truck()["battery_percent"]), (None, 64.3))   # not saved twice
            self.assertEqual([(a["alert_level"], a["temp_mid"], a["temp_rear"]) for a in state()["active_alerts"]], [("Critical", -9, None)])
        self.assertIn("-9.0 C", asha.post("/api/ai/diagnose", json={"vehicle_id": vid}).json["advisory"])

        # When it goes quiet the last real value stays, marked as old, and nothing takes over
        space().fleet[vid]["sensor_last_seen"] -= site.SENSOR_TIMEOUT_SEC + 1
        tick()
        self.assertEqual([truck()[k] for k in ("data_source", "alert_level", "temp_avg")], ["offline", "No Data", -9])
        asha.put(f"/api/trucks/{vid}", json={**TRUCK, "sensor_id": f"{code}02"})
        self.assertEqual([truck()[k] for k in sensed], [None] * len(sensed))   # another sensor starts clean

        with site.state_lock:
            site.tick(site.OWNER, "00:00:00")
        mine = self.owner.get("/api/fleet/state").json
        self.assertTrue(all(v[k] is not None for v in mine["fleet"].values() for k in sensed))
        self.assertTrue(all(r["temp"] is not None for w in self.owner.get("/api/warehouse/state").json["warehouses"] for r in w["rooms"]))
        self.owner.delete("/api/people/asha@gmail.com")

    def test_a_reading_needs_the_key_of_its_sensor(self):
        asha, code = self.signup("asha")
        key = lambda c, sid: c.get(f"/api/sensors/key?sensor_id={sid}")
        mine = key(asha, f"{code}01").json["key"]
        before = self.truck("TN-43-CC-309")["temp_mid"]
        send = lambda **k: site.app.test_client().post("/api/telemetry", json={"temperature": 5, **k}).status_code
        self.assertEqual([send(sensor_id="TN-43-CC-309"), send(sensor_id="TN-43-CC-309", sensor_key=mine), send(sensor_id=f"{code}02", sensor_key=mine)], [401] * 3)
        self.assertEqual(send(), 400)                                       # no default truck
        self.assertLess(abs(self.truck("TN-43-CC-309")["temp_mid"] - before), 3)
        self.assertEqual(send(sensor_id=f"{code}01", sensor_key=mine), 202)
        self.assertEqual(send(sensor_id="FG-9", sensor_key=key(self.owner, "fg-9").json["key"]), 202)
        self.assertEqual([key(asha, "FG-9").status_code, key(self.owner, f"{code}01").status_code, key(site.app.test_client(), "FG-9").status_code], [400, 400, 401])
        self.owner.delete("/api/people/asha@gmail.com")

    def test_wrong_passwords_lock_the_account_for_strangers_only(self):
        self.addCleanup(site._login_fails.clear)
        def attempt(client, i, password="nope"):
            return client.post("/login", json={"username": "boss", "password": password}, headers={"X-Forwarded-For": f"9.9.9.{i}", "CF-Connecting-IP": f"8.8.8.{i}"}).status_code
        with mock.patch.object(site.time, "sleep"):
            one = [attempt(site.app.test_client(), i) for i in range(6)]        # a made-up address does not help
            self.assertEqual(one, [401] * 4 + [429] * 2)
            site._login_fails.clear()
            with mock.patch.dict(os.environ, RENDER="true"):
                many = [attempt(site.app.test_client(), i) for i in range(22)]  # nor do 22 real ones
                self.assertEqual((many.count(401), many[-1]), (19, 429))
                self.assertEqual(attempt(site.app.test_client(), 99, "owner-pass"), 429)
                self.owner.get("/logout")                                       # the owner's own browser still gets in
                self.assertEqual(attempt(self.owner, 1, "owner-pass"), 200)

    def test_cargo_limits(self):
        self.owner.post("/api/trucks", json={**TRUCK, "temp_min": 2, "temp_max": 8})
        vid = "TN-99-ZZ-1234"
        for change, field in (({"temp_max": ""}, "temp_max"), ({"temp_max": 2}, "temp_min"), ({"temp_min": "x"}, "temp_min")):
            r = self.owner.put(f"/api/trucks/{vid}", json={**TRUCK, "temp_min": 2, "temp_max": 8, **change})
            self.assertEqual((r.status_code, r.json["field"]), (400, field))
        with site.state_lock:
            site.tick(site.OWNER, "00:00:00")
        v = self.truck(vid)
        self.assertEqual((v["temp_min"], v["temp_max"], v["alert_level"]), (2, 8, "No Alert"))     # simulated inside the limits
        self.assertIn("2 to 8°C", self.owner.post("/api/ai/diagnose", json={"vehicle_id": vid}).json["advisory"])
        tid = self.owner.post("/api/trips", json={**TRIP, "temp_min": "", "temp_max": -20}).json["id"]        # this cargo needs something else
        for v in (self.truck(vid), self.restart()[0][vid]):
            self.assertEqual((v["temp_min"], v["temp_max"], v["trip_id"]), (None, -20, tid))
        self.owner.put(f"/api/trips/{tid}", json=TRIP)                                             # an older page doesn't send them
        self.owner.post(f"/api/trips/{tid}/end")
        self.assertEqual(self.truck(vid)["temp_max"], -20)
        self.owner.delete(f"/api/trucks/{vid}")

    def test_alerts_survive_a_restart(self):
        asha, code = self.signup("asha")
        asha.post("/api/warehouses", json=HOUSE)
        asha.post("/api/trucks", json={**TRUCK, "at_hub": "hosur", "sensor_id": f"{code}01"})
        reading(sensor_id=f"{code}01", temperature=-5)
        state = lambda: asha.get("/api/fleet/state").json
        a = state()["active_alerts"][0]
        self.assertEqual(asha.post("/api/alerts/acknowledge", json={"alert_id": a["id"], "action_note": "Fixed"}).status_code, 200)
        space = site.spaces.MEMBERS.pop(code[:-1])
        space.save_alerts()
        self.assertEqual([(r["condition"], r["action_taken"]) for r in state()["audit_log"]], [("Thawing Risk", "Fixed")])       # opens the space again
        reading(sensor_id=f"{code}01", temperature=-5)
        self.assertEqual(state()["active_alerts"], [])
        self.owner.delete("/api/people/asha@gmail.com")
        site.spaces.MEMBERS.clear()
        self.assertNotIn(code[:-1], str(store.records))

    def test_signup_limits(self):
        visitor = site.app.test_client()
        ok = {"name": "X", "email": "xx1@gmail.com", "password": "long-enough"}
        for change in ({"email": "asha"}, {"email": "asha@yahoo.com"}, {"email": "a b@gmail.com"}, {"email": "x@gmail.com.evil.com"},
                       {"password": "short"}, {"password": "xx1@gmail.com"}, {"name": ""}):
            r = visitor.post("/api/signup", json={**ok, **change})
            self.assertEqual((r.status_code, r.json["field"]), (400, next(iter(change))), change)
        self.assertEqual(visitor.get("/api/me").status_code, 401)
        codes = [visitor.post("/api/signup", json={**ok, "email": f"user{i}@gmail.com"}).status_code for i in range(6)]
        self.assertEqual(codes, [201] * 5 + [429])
        with mock.patch.object(accounts, "MAX_ACCOUNTS", 1):
            accounts._recent.clear()
            self.assertEqual(visitor.post("/api/signup", json={**ok, "email": "late@gmail.com"}).status_code, 429)

    def test_nothing_changes_without_login_or_when_saving_fails(self):
        visitor = site.app.test_client()
        self.assertEqual(visitor.post("/api/trucks", json=TRUCK).status_code, 401)
        self.assertEqual(visitor.post("/api/warehouses", json=HOUSE).status_code, 401)
        mode, store.mode = store.mode, "off"
        try:
            self.assertEqual(self.owner.post("/api/trucks", json={**TRUCK, "vehicle_id": "TN-99-ZZ-8"}).status_code, 503)
        finally:
            store.mode = mode
        self.assertNotIn("TN-99-ZZ-8", site.FLEET_LORRIES)
        self.assertRaises(StoreError, Store().put, "truck", "x", {})   # not loaded yet


if __name__ == "__main__":
    unittest.main()
