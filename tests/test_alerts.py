"""Run with: python -m unittest discover tests"""
import os
import sys
import types
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import alerts
from clock import india


class AlertsTest(unittest.TestCase):
    def setUp(self):
        self.now = 1_700_000_000
        self.space = types.SimpleNamespace(alerts=[], audit=[], quiet={}, raised=[], unsaved=False)
        self.v = {"vehicle_id": "TN-1", "sensor_id": "S1", "sensor_last_seen": self.now, "door_status": "Closed", "route_name": "A to B",
                  "thermal_gradient": 0, "temp_min": None, "temp_max": -18.0}

    def at(self, temp, after=2, silent=False, **change):
        """`after` seconds later the truck is at `temp`."""
        self.now += after
        self.v.update(temp_front=temp, temp_mid=temp, temp_rear=temp, temp_avg=temp, **change)
        if not silent:
            self.v["sensor_last_seen"] = self.now
        alerts.classify(self.v)
        if silent and self.now - self.v["sensor_last_seen"] >= 30:
            self.v["alert_level"] = "No Data"
        alerts.watch(self.space, self.v, self.now)
        return [(a["condition"], a["alert_level"], bool(a["recovered"])) for a in self.space.alerts]

    def ack(self):
        return alerts.acknowledge(self.space, self.space.alerts[0]["id"], "Me", "Closed the door")

    def test_levels(self):
        for low, high, temp, want in ((None, -18, -18, "Safe"), (None, -18, -17, "Too warm"), (None, -18, -15, "Too warm"), (None, -18, -14.9, "High Risk"),
                                      (None, -18, -10, "Thawing Risk"), (2, 8, 5, "Safe"), (2, 8, 9, "Too warm"), (2, 8, 20, "High Risk"),
                                      (2, 8, 1, "Too cold"), (2, 8, -2, "Freezing Risk")):
            self.at(temp, temp_min=low, temp_max=high)
            self.assertEqual(self.v["condition"], want, (low, high, temp))

    def test_one_alert_while_it_lasts(self):
        for _ in range(100):
            self.assertEqual(self.at(-16), [("Too warm", "Warning", False)])
        self.assertEqual(self.at(-12), [("High Risk", "Critical", False)])
        self.assertEqual(self.at(-17), [("High Risk", "Critical", False)])      # it tells the worst
        self.assertEqual(len(self.space.raised), 2)                             # opened, then became critical

    def test_quiet_after_acknowledging_until_worse_or_over(self):
        self.at(-16); self.ack()
        self.assertEqual([self.at(-16, 20) for _ in range(50)], [[]] * 50)
        self.assertEqual(self.at(-19), [])
        self.assertEqual(self.at(-17, 30), [])                                  # up and down around the limit
        self.assertEqual(self.at(-12), [("High Risk", "Critical", False)])      # worse
        self.ack()
        self.at(-20); self.at(-20, alerts.RECOVER_SEC)
        self.assertEqual(self.space.quiet, {})
        self.assertEqual(self.at(-16), [("Too warm", "Warning", False)])        # a new problem
        self.assertEqual(len(self.space.audit), 2)

    def test_stays_open_after_it_recovered(self):
        self.at(-16); self.at(-20)
        self.assertEqual(self.at(-20, 60), [("Too warm", "Warning", False)])
        self.assertEqual(self.at(-20, 60), [("Too warm", "Warning", True)])
        self.assertEqual(self.at(-16), [("Too warm", "Warning", False)])        # back again: the same alert
        self.at(-20); self.at(-20, 200); self.ack()
        self.assertEqual(self.at(-16), [("Too warm", "Warning", False)])        # it was over, so this one is new

    def test_sensor_stops(self):
        self.at(-20)
        self.assertEqual(self.at(-20, 200, silent=True), [])
        self.assertEqual(self.at(-20, 100, silent=True), [("Sensor stopped", "Warning", False)])
        self.assertIn(india(self.v["sensor_last_seen"], "%H:%M"), self.space.alerts[0]["event_class"])
        self.ack()
        self.assertEqual(self.at(-20, 5000, silent=True), [])
        self.assertEqual(self.at(-16), [("Too warm", "Warning", False)])        # another kind of trouble

    def test_silence_is_not_recovery(self):
        self.at(-5)
        self.assertEqual(self.at(-5, 250, silent=True), [("Thawing Risk", "Critical", False)])
        self.assertEqual(self.at(-5, 9000, silent=True), [("Thawing Risk", "Critical", False)])
        self.v["sensor_last_seen"] = 0                                          # the server started again
        self.assertEqual(self.at(-5, 9000, silent=True), [("Thawing Risk", "Critical", False)])

    def test_never_worked_or_door(self):
        self.v.update(sensor_last_seen=0)
        self.v.update(dict.fromkeys(("temp_front", "temp_mid", "temp_rear", "temp_avg")))
        alerts.classify(self.v); alerts.watch(self.space, self.v, self.now)
        self.assertEqual(self.space.alerts, [])
        self.assertEqual(self.at(-20, door_status="Open"), [("Door open", "Warning", False)])
        self.assertEqual(self.at(-16), [("Too warm", "Warning", False)])
        self.assertIn("door is open", self.space.alerts[0]["event_class"])

    def test_india_time(self):
        self.assertEqual(india(0), "05:30:00")


if __name__ == "__main__":
    unittest.main()
