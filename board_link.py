"""Lets the website change a board's Wi-Fi while the board is online.

The board asks every few seconds whether there is something to do. Both sides lock every message with a key that only
this server and that board have (AES-256-GCM), so nobody else can read a password, send a change to a board or answer
in its name. The key is worked out from the sensor's ID and a secret of this server. It goes into the board once, over
the USB cable, from the "Connect a device" page.

A Wi-Fi password is held in memory only, until the board has used it or the change runs out. It is never saved or logged.
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from urllib.parse import quote, urlencode

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from flask import Blueprint, Response, jsonify, request

from entries import EntryError, clean_sensor, json_body

ONLINE_SEC = 45        # a board that asked this recently can take a change
CHANGE_SEC = 240       # joining, testing and going back can take a few minutes
WATCHED_SEC = 12       # someone has the sheet open, so the board should ask more often
MAX_BODY = 12000
STATES = {"ok", "badpass", "notfound", "noip", "nointernet", "failed", "inuse"}


def make_key(secret, sensor):
    return hmac.new(secret.encode(), f"board-link:{sensor}".encode(), hashlib.sha256).digest()


def seal(key, sender, sensor, text):
    nonce = os.urandom(12)
    return base64.b64encode(nonce + AESGCM(key).encrypt(nonce, text.encode(), f"{sender}:{sensor}".encode())).decode()


def unseal(key, sender, sensor, body):
    """The text, or None when it was not locked with this key."""
    try:
        raw = base64.b64decode(body, validate=True)
        return AESGCM(key).decrypt(raw[:12], raw[12:], f"{sender}:{sensor}".encode()).decode("utf-8", "replace")
    except (InvalidTag, ValueError):
        return None


def _text(value, limit):
    return value[:limit] if isinstance(value, str) else ""


def _number(value):
    return int(value) if isinstance(value, (int, float)) and not isinstance(value, bool) and abs(value) < 2e9 else 0


def _networks(rows):
    return [{"ssid": _text(r.get("ssid"), 32), "rssi": _number(r.get("rssi")), "lock": bool(r.get("lock")), "login": bool(r.get("login"))}
            for r in rows[:20] if isinstance(r, dict) and r.get("ssid")] if isinstance(rows, list) else None


class Links:
    def __init__(self):
        self.lock = threading.Lock()
        self.boards = {}    # sensor -> what its board last said, the waiting change and the last result

    def heard(self, sensor, said):
        """The board asked. Returns the answer, or None for an old message that someone sent again."""
        with self.lock:
            b = self.boards.setdefault(sensor, {"order": (0, 0), "change": None, "result": None, "networks": None, "watched": 0})
            order = (_number(said.get("boot")), _number(said.get("count")))
            if order <= b["order"]:
                return None
            b.update(order=order, seen=time.time(), ssid=_text(said.get("ssid"), 32), rssi=_number(said.get("rssi")),
                     saved=[_text(s, 32) for s in said["saved"][:5]] if isinstance(said.get("saved"), list) else [])
            found = _networks(said.get("networks"))
            if found is not None:
                b["networks"] = found
            change = b["change"]
            if change and said.get("done") == change["id"]:
                state = said.get("state")
                if change["do"] != "scan":
                    b["result"] = {"id": change["id"], "do": change["do"], "ssid": change["ssid"], "reason": _number(said.get("reason")),
                                   "state": state if state in STATES else "failed"}
                b["change"] = change = None
            answer = {"echo": _text(said.get("echo"), 40)}
            if time.time() - b["watched"] < WATCHED_SEC:
                answer["soon"] = "1"
            if change:
                answer.update({k: change[k] for k in ("id", "do", "ssid", "pass") if change.get(k) is not None})
            return urlencode(answer, quote_via=quote, safe="")

    def ask(self, sensor, do, ssid="", password=None):
        change = {"id": secrets.token_hex(6), "do": do, "ssid": ssid, "pass": password}
        with self.lock:
            b = self.boards.get(sensor)
            if not b or time.time() - b["seen"] > ONLINE_SEC:
                raise EntryError("This board has no internet now, so the website can't reach it.", status=409)
            if b["change"]:
                if do == "scan":
                    return b["change"]["id"]
                if b["change"]["do"] != "scan":
                    raise EntryError("The board is still busy with the last change. Wait a moment.", status=409)
            if password is None and do == "join" and ssid not in b["saved"]:
                raise EntryError("Type the Wi-Fi password.", "password")
            b["change"] = change
            if do != "scan":
                b["result"] = None
        t = threading.Timer(CHANGE_SEC, self._run_out, (sensor, change["id"]))
        t.daemon = True
        t.start()
        return change["id"]

    def _run_out(self, sensor, change_id):
        with self.lock:
            b = self.boards.get(sensor)
            if b and b["change"] and b["change"]["id"] == change_id:
                if b["change"]["do"] != "scan":
                    b["result"] = {"id": change_id, "do": b["change"]["do"], "ssid": b["change"]["ssid"], "reason": 0, "state": "lost"}
                b["change"] = None

    def show(self, sensor, watch=False):
        """What the website may know. Never the password."""
        with self.lock:
            b = self.boards.get(sensor)
            if not b:
                return {"linked": False, "online": False}
            if watch:
                b["watched"] = time.time()
            ago = time.time() - b["seen"]
            change = b["change"]
            return {"linked": True, "online": ago < ONLINE_SEC, "seconds_ago": round(ago), "ssid": b["ssid"], "rssi": b["rssi"],
                    "saved": b["saved"], "networks": b["networks"], "result": b["result"],
                    "busy": {"id": change["id"], "do": change["do"], "ssid": change["ssid"]} if change else None}


def create_blueprint(secret, is_mine):
    """`secret` gives the server's secret; `is_mine(sensor)` says whether the signed-in person owns that sensor ID."""
    bp = Blueprint("board_link", __name__)
    links = Links()
    bp.links = links

    def mine(raw):
        sensor = clean_sensor(raw)
        if not sensor or not is_mine(sensor):
            raise EntryError("That sensor isn't yours.", status=404)
        return sensor

    @bp.route("/api/device/sync", methods=["POST"])
    def sync():
        """For boards, without sign-in: the key is the proof."""
        sensor = clean_sensor(request.args.get("id"))
        if not secret() or not sensor or (request.content_length or 0) > MAX_BODY:
            return "", 403
        key = make_key(secret(), sensor)
        try:
            said = json.loads(unseal(key, "board", sensor, request.get_data()) or "null", strict=False)
        except ValueError:
            said = None
        if not isinstance(said, dict):
            return "", 403
        answer = links.heard(sensor, said)
        if answer is None:
            return "", 409
        return Response(seal(key, "site", sensor, answer), mimetype="text/plain")

    @bp.route("/api/sensors/<sensor>/link", methods=["POST"])
    def link(sensor):
        """The key for the owner's own board. The Connect a device page passes it on over the USB cable."""
        sensor = mine(sensor)
        if not secret():
            raise EntryError("The server has no APP_STORE_SECRET, so boards can't be linked.", status=503)
        return jsonify({"ok": True, "key": make_key(secret(), sensor).hex()})

    @bp.route("/api/sensors/wifi")
    def all_wifi():
        with links.lock:
            ids = list(links.boards)
        rows = {s: links.show(s) for s in ids if is_mine(s)}
        return jsonify({"wifi": {s: {k: r[k] for k in ("online", "ssid")} for s, r in rows.items()}})

    @bp.route("/api/sensors/<sensor>/wifi")
    def wifi(sensor):
        return jsonify(links.show(mine(sensor), watch=True))

    @bp.route("/api/sensors/<sensor>/wifi", methods=["POST"])
    def change_wifi(sensor):
        sensor, body = mine(sensor), json_body()
        do, ssid, password = body.get("do"), body.get("ssid"), body.get("password")
        if do == "scan":
            return jsonify({"ok": True, "id": links.ask(sensor, "scan")})
        if do not in ("join", "add", "forget"):
            raise EntryError("The form could not be read. Reload the page and try again.")
        if not isinstance(ssid, str) or not 1 <= len(ssid.encode()) <= 32 or not ssid.isprintable():
            raise EntryError("Pick a Wi-Fi, or type its name (1 to 32 characters).", "ssid")
        if do == "forget":
            password = None
        elif password is not None:
            if not isinstance(password, str) or (password and not 8 <= len(password.encode()) <= 63) or not password.isprintable():
                raise EntryError("A Wi-Fi password has 8 to 63 characters.", "password")
        elif do == "add":
            raise EntryError("Type the Wi-Fi password.", "password")
        return jsonify({"ok": True, "id": links.ask(sensor, do, ssid, password)})

    return bp
