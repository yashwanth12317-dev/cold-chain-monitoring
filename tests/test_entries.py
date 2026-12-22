"""Run with: python -m unittest discover tests"""
import json
import os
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
                "print('OUT' + json.dumps([f, app.ENTRIES.trips]))")
        out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=os.path.dirname(site.__file__)).stdout
        return json.loads(out.split("OUT")[1])

    def test_one_probe_device_is_not_padded_with_made_up_values(self):
        vid = "TN-33-CC-618"
        r = self.owner.post("/api/telemetry", json={"sensor_id": vid, "temperature": -18.6, "gps_lat": 11.3, "gps_lng": 77.7})
        self.assertEqual(r.status_code, 201)
        v = self.truck(vid)
        self.assertEqual({v["temp_front"], v["temp_mid"], v["temp_rear"]}, {-18.6})
        self.assertEqual((v["data_source"], v["sensor_fields"], v["alert_level"]), ("sensor", ["temperature", "gps"], "No Alert"))

    def test_acknowledged_alert_returns_only_when_it_gets_worse(self):
        v = {**site.FLEET_LORRIES["TN-38-CC-181"], "vehicle_id": "TEST", "alert_level": "Warning", "door_status": "Closed", "data_source": "simulated"}
        mine = lambda: [a for a in site.ACTIVE_ALERTS if a["vehicle_id"] == "TEST"]
        with site.state_lock:
            site.update_alert(v, 1000); site.update_alert(v, 1100)
        self.assertEqual(len(mine()), 1)
        r = self.owner.post("/api/alerts/acknowledge", json={"alert_id": mine()[0]["id"], "action_note": "Checked"})
        self.assertEqual((r.status_code, r.json["alert"]["responder"]), (200, "Boss"))
        with site.state_lock:
            site.update_alert(v, 1200)
            self.assertEqual(mine(), [])
            site.update_alert({**v, "alert_level": "Critical"}, 1300)
            self.assertEqual(len(mine()), 1)
            site.update_alert({**v, "alert_level": "No Alert"}, 1400)
            self.assertFalse(mine()[0]["ongoing"])
            # an unmeasured door on a real sensor raises nothing
            site.ACTIVE_ALERTS[:] = [a for a in site.ACTIVE_ALERTS if a["vehicle_id"] != "TEST"]
            site.update_alert({**v, "alert_level": "No Alert", "door_status": "Open", "data_source": "sensor", "sensor_fields": ["temperature"]}, 1500)
            self.assertEqual(mine(), [])

    def test_dashboard_pages_and_light_state(self):
        for path in ("/", "/fleet", "/warehouse", "/warehouse/salem"):
            with self.owner.get(path) as r:
                self.assertEqual(r.status_code, 200, path)
        self.assertEqual(site.app.test_client().get("/fleet").status_code, 302)
        self.assertNotIn("fleet_history", self.owner.get("/api/fleet/state?history=0").json)
        self.assertIn("fleet_history", self.owner.get("/api/fleet/state").json)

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
        post = lambda **k: self.owner.post("/api/telemetry", json=k)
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
        self.assertLessEqual(len(site.ENTRIES.heard), entries.MAX_HEARD + 9)
        for vid in ("TN-99-ZZ-1234", "TN-99-ZZ-2"):
            self.owner.delete(f"/api/trucks/{vid}")

    def test_readings_written_straight_to_supabase_reach_the_chosen_truck(self):
        rows = [{"id": 7, "sensor_id": "fg-direct", "temperature": -19.5, "gps_lat": 11.341, "gps_lng": 77.7172, "speed_kmh": 40, "age_sec": 4}]
        with mock.patch.object(site.store, "new_readings", return_value=rows) as new:
            self.assertEqual(site.pull_readings(3), 7)
            new.assert_called_with(3, site.SENSOR_TIMEOUT_SEC)
            self.assertIn("FG-DIRECT", [s["id"] for s in self.owner.get("/api/sensors").json["sensors"]])   # can be picked for a truck
            self.owner.post("/api/trucks", json={**TRUCK, "sensor_id": "FG-DIRECT"})
            site.pull_readings(3)
            v = self.truck("TN-99-ZZ-1234")
            self.assertEqual((v["temp_mid"], v["gps_lat"], v["speed_kmh"], v["data_source"]), (-19.5, 11.341, 40, "sensor"))
            self.assertAlmostEqual(site.time.time() - v["sensor_last_seen"], 4, delta=1)
            new.return_value = []
            self.assertEqual(site.pull_readings(7), 7)
        self.owner.delete("/api/trucks/TN-99-ZZ-1234")

    def test_trucks_saved_before_trips_existed_keep_everything(self):
        old = {k: v for k, v in {**TRIP, "name": "Old Truck", "route_color": "#3b82f6", "cargo_load_kg": 1200}.items() if k != "vehicle_id"}
        store.put("truck", "TN-99-ZZ-3", old)
        with site.state_lock:
            site.ENTRIES._apply_truck("TN-99-ZZ-3", old)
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

    def test_account_waits_for_the_owner_and_loses_access_when_removed(self):
        new = {"name": "Asha", "username": "Asha", "password": "long-enough"}
        visitor = site.app.test_client()
        r = visitor.post("/api/signup", json=new)
        self.assertEqual(r.status_code, 201)
        self.assertNotIn("long-enough", str(store.records["account"]))
        self.assertEqual(visitor.get("/api/fleet/state").status_code, 401)
        self.assertEqual(login("asha", "long-enough")[1].status_code, 403)
        self.assertEqual(login("asha", "wrong-pass")[1].status_code, 401)
        self.assertEqual(self.owner.get("/api/me").json["waiting"], 1)
        self.assertNotIn("password_hash", str(self.owner.get("/api/people").json))
        self.assertEqual(self.owner.put("/api/people/asha").status_code, 200)

        member, r = login("asha", "long-enough")
        self.assertEqual(r.status_code, 200)
        self.assertEqual((member.get("/api/me").json["name"], member.get("/api/me").json["is_owner"]), ("Asha", False))
        self.assertEqual(member.get("/classic").status_code, 200)
        self.assertEqual(member.post("/api/trucks", json={**TRUCK, "vehicle_id": "TN-99-ZZ-7"}).status_code, 201)
        for method, url in (("delete", "/api/trucks/TN-99-ZZ-7"), ("delete", "/api/warehouses/salem"), ("get", "/api/people"),
                            ("put", "/api/people/asha"), ("delete", "/api/people/asha")):
            self.assertEqual(getattr(member, method)(url).status_code, 403, url)
        self.owner.delete("/api/trucks/TN-99-ZZ-7")
        self.owner.delete("/api/people/asha")
        self.assertEqual(member.get("/api/fleet/state").status_code, 401)

    def test_signup_limits(self):
        visitor = site.app.test_client()
        for change, status in (({"username": "boss"}, 409), ({"username": "a b"}, 400), ({"password": "short"}, 400), ({"name": ""}, 400)):
            self.assertEqual(visitor.post("/api/signup", json={"name": "X", "username": "xx1", "password": "long-enough", **change}).status_code, status)
        codes = [visitor.post("/api/signup", json={"name": "X", "username": f"user{i}", "password": "long-enough"}).status_code for i in range(6)]
        self.assertEqual(codes, [201] * 5 + [429])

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
