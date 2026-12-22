"""Run with: python -m unittest discover tests"""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from werkzeug.security import generate_password_hash

os.environ.update(DASHBOARD_USERNAME="Boss", DASHBOARD_PASSWORD_HASH=generate_password_hash("owner-pass", method="pbkdf2:sha256:1000"),
                  SUPABASE_URL="", SUPABASE_KEY="", APP_STORE_SECRET="",
                  APP_STORE_FILE=os.path.join(tempfile.mkdtemp(), "data.json"))
os.environ.pop("RENDER", None)

import accounts
import app as site
import warehouse
from store import Store, StoreError, store

TRUCK = {"vehicle_id": "tn 99 zz 1234", "name": "Test Truck", "driver": "D'Souza", "driver_phone": "+91 98422 71045",
         "product": "Milk", "cargo_load_kg": "1200", "cargo_val_inr": 50000, "route_color": "#3b82f6",
         "from_hub": "erode", "to_hub": "salem"}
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

    def test_truck_is_added_edited_saved_and_removed(self):
        r = self.owner.post("/api/trucks", json=TRUCK)
        self.assertEqual((r.status_code, r.json["id"]), (201, "TN-99-ZZ-1234"))
        v = self.owner.get("/api/fleet/state").json["fleet"]["TN-99-ZZ-1234"]
        self.assertGreater(len(v["waypoints"]), 2)  # reuses the known Erode to Salem road
        salem = next(w for w in self.owner.get("/api/warehouse/state").json["warehouses"] if w["id"] == "salem")
        self.assertIn("TN-99-ZZ-1234", [t["vehicle_id"] for t in salem["trucks"]["incoming"]])
        self.assertEqual(self.owner.post("/api/trucks", json=TRUCK).status_code, 409)
        self.assertEqual(self.owner.put("/api/trucks/TN-99-ZZ-1234", json={**TRUCK, "driver": "New Driver"}).status_code, 200)
        again = Store(); again.load(lambda: None)
        self.assertEqual(again.records["truck"]["TN-99-ZZ-1234"]["driver"], "New Driver")
        self.assertEqual(self.owner.post("/api/telemetry", json={"vehicle_id": "TN-99-ZZ-1234", "temp_mid": -19}).status_code, 201)
        self.assertEqual(self.owner.delete("/api/trucks/TN-99-ZZ-1234").status_code, 200)
        self.assertNotIn("TN-99-ZZ-1234", self.owner.get("/api/fleet/state").json["fleet"])

    def test_bad_truck_names_the_field(self):
        for key, bad in (("vehicle_id", "HELLO"), ("name", ""), ("name", "<b>x"), ("driver_phone", "abc"), ("cargo_load_kg", "-1"),
                         ("cargo_val_inr", "nan"), ("route_color", "red"), ("from_hub", "nowhere"), ("to_hub", "erode")):
            r = self.owner.post("/api/trucks", json={**TRUCK, key: bad})
            self.assertEqual((r.status_code, r.json["field"]), (400, key), bad)

    def test_built_in_truck_keeps_its_road_when_only_details_change(self):
        before = dict(site.FLEET_LORRIES["TN-33-CC-618"])   # runs to a place that is not a warehouse
        body = {**{k: before[k] for k in TRUCK if k != "vehicle_id"}, "driver": "Somebody Else"}
        self.assertEqual(self.owner.put("/api/trucks/TN-33-CC-618", json=body).status_code, 200)
        after = site.FLEET_LORRIES["TN-33-CC-618"]
        self.assertEqual((after["driver"], after["waypoints"], after["route_name"]), ("Somebody Else", before["waypoints"], before["route_name"]))

    def test_warehouse_is_added_edited_and_protected_while_in_use(self):
        r = self.owner.post("/api/warehouses", json=HOUSE)
        self.assertEqual((r.status_code, r.json["id"]), (201, "hosur"))
        self.assertEqual(self.owner.get("/warehouse/hosur").status_code, 200)
        self.assertEqual(self.owner.get("/api/warehouse/history?warehouse=hosur&room=cold-a&hours=1").status_code, 200)
        self.assertEqual(self.owner.post("/api/trucks", json={**TRUCK, "vehicle_id": "TN-99-ZZ-1", "to_hub": "hosur"}).status_code, 201)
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
