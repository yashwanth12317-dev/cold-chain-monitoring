"""Accounts people create in the browser.

The owner is the login from DASHBOARD_USERNAME. Anyone can ask for an account on /signup, but it
cannot sign in until the owner approves it, because the dashboard shows drivers' names and phone
numbers. Members can add and edit trucks and warehouses; only the owner can remove things and
manage people.
"""
import hmac
import re
import threading
import time

from flask import Blueprint, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash

from entries import EntryError, clean_text, json_body
from store import StoreError, store

HASH_METHOD = "pbkdf2:sha256:600000"  # same as the owner's hash
USERNAME = re.compile(r"[a-z0-9][a-z0-9._-]{2,29}")
MAX_WAITING = 100          # accounts waiting for approval at once
SIGNUPS_PER_HOUR = 5       # per visitor

_dummy_hash = generate_password_hash("no such account", method=HASH_METHOD)
_recent = {}               # ip -> times of recent sign-ups
_lock = threading.Lock()


def verify(username, password, owner, owner_hash):
    """Return (user, problem). user is None unless the login is right and allowed."""
    name = username.lower()
    if hmac.compare_digest(name.encode(), owner.lower().encode()):
        return (owner, None) if check_password_hash(owner_hash, password) else (None, "wrong")
    acct = store.records["account"].get(name)
    # An unknown name takes as long as a wrong password, so names can't be guessed by timing.
    ok = check_password_hash(acct["password_hash"] if acct else _dummy_hash, password)
    if not (acct and ok):
        return None, "wrong"
    return (name, None) if acct["status"] == "active" else (None, "waiting")


def start_session(user):
    session["user"] = user
    session["acct"] = store.records["account"].get(user, {}).get("created")


def is_owner(owner):
    return bool(owner) and session.get("user") == owner and session.get("acct") is None


def session_allowed(owner):
    """False as soon as the owner removes the account, even if its cookie is still valid."""
    if is_owner(owner):
        return True
    acct = store.records["account"].get(session.get("user"))
    return bool(acct) and acct["status"] == "active" and acct["created"] == session.get("acct")


def me(owner):
    if is_owner(owner):
        waiting = sum(a["status"] == "waiting" for a in list(store.records["account"].values()))
        return {"name": owner.capitalize(), "role": "Owner", "is_owner": True, "waiting": waiting}
    return {"name": store.records["account"][session["user"]]["name"], "role": "Team member", "is_owner": False, "waiting": 0}


def create_blueprint(owner, client_ip):
    bp = Blueprint("accounts", __name__)

    @bp.route("/api/signup", methods=["POST"])
    def signup():
        body = json_body()
        name = clean_text(body, "name", "Your name", 60)
        username = str(body.get("username") or "").strip().lower()
        password = str(body.get("password") or "")
        if not USERNAME.fullmatch(username):
            raise EntryError("Use 3 to 30 letters or numbers. Dots, dashes and underscores are fine too.", "username")
        if not 8 <= len(password) <= 200:
            raise EntryError("Use at least 8 characters.", "password")
        if password.lower() == username:
            raise EntryError("Pick a password that is different from your login ID.", "password")
        ip, now = client_ip(), time.time()
        with _lock:
            times = [t for t in _recent.get(ip, []) if now - t < 3600]
            if len(times) >= SIGNUPS_PER_HOUR:
                raise EntryError("Too many new accounts from here. Try again in an hour.", status=429)
            accounts = store.records["account"]
            if username == owner.lower() or username in accounts:
                raise EntryError("That login ID is taken. Try another one.", "username", 409)
            if sum(a["status"] == "waiting" for a in accounts.values()) >= MAX_WAITING:
                raise EntryError("Too many accounts are waiting for approval. Ask the owner to clear them first.", status=429)
            store.put("account", username, {"name": name, "status": "waiting", "created": int(now),
                                            "password_hash": generate_password_hash(password, method=HASH_METHOD)})
            for old in [k for k, v in _recent.items() if now - v[-1] >= 3600]:
                del _recent[old]
            _recent[ip] = times + [now]
        return jsonify({"ok": True}), 201

    def owner_only():
        if not is_owner(owner):
            raise EntryError("Only the owner can manage people.", status=403)

    @bp.route("/api/people")
    def people():
        owner_only()
        rows = [{"username": u, "name": a["name"], "status": a["status"], "created": a["created"]}
                for u, a in list(store.records["account"].items())]
        rows.sort(key=lambda r: (r["status"] != "waiting", r["name"].lower()))
        return jsonify({"owner": owner, "people": rows})

    @bp.route("/api/people/<username>", methods=["PUT", "DELETE"])
    def person(username):
        owner_only()
        with _lock:
            acct = store.records["account"].get(username)
            if not acct:
                raise EntryError("That account no longer exists.", status=404)
            if request.method == "DELETE":
                store.delete("account", username)
            else:
                store.put("account", username, {**acct, "status": "active"})
        return jsonify({"ok": True})

    return bp
