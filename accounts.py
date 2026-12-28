"""Accounts people create in the browser.

The owner is the login from DASHBOARD_USERNAME. A new person signs up on /signup with their Gmail
address and a FrostGuard password, and is signed in at once. Nothing is sent to the address, so it
is a login ID and no proof of who typed it. That is safe because every account only sees its own
space (spaces.py), which starts empty. Accounts from before that have a plain login ID and a space
too. The owner can remove an account, which also deletes its space.
"""
import hashlib
import hmac
import re
import secrets
import threading
import time

from flask import Blueprint, jsonify, request, session
from werkzeug.security import check_password_hash, generate_password_hash

import spaces
from entries import EntryError, clean_text, json_body
from store import StoreError, store

HASH_METHOD = "pbkdf2:sha256:600000"  # same as the owner's hash
GMAIL = re.compile(r"([a-z0-9][a-z0-9.]{0,63})(\+[a-z0-9._+-]{0,63})?@(gmail|googlemail)\.com")
MAX_ACCOUNTS = 500         # sign-up is open to the internet, so it has to stop somewhere
SIGNUPS_PER_HOUR = 5       # per visitor
ALL_SIGNUPS_PER_HOUR = 40  # from everyone together

_dummy_hash = generate_password_hash("no such account", method=HASH_METHOD)
_recent = {}               # ip -> times of recent sign-ups
_lock = threading.Lock()


def login_key(typed):
    """The name an account is saved under. Gmail ignores capitals, dots and +tags, so these do too."""
    text = typed.strip().lower()
    m = GMAIL.fullmatch(text)
    return m[1].replace(".", "") + "@gmail.com" if m else text


def verify(username, password, owner, owner_hash):
    """Return the account's name if the login is right, else None."""
    name = login_key(username)
    if hmac.compare_digest(name.encode(), owner.lower().encode()):
        return owner if check_password_hash(owner_hash, password) else None
    acct = store.records["account"].get(name)
    # An unknown name takes as long as a wrong password, so names can't be guessed by timing.
    ok = check_password_hash(acct["password_hash"] if acct else _dummy_hash, password)
    return name if acct and ok else None


def space_code(acct):
    """The code of an account's private space. Accounts made before spaces existed get a fixed one."""
    return acct.get("space") or hashlib.sha256(acct["password_hash"].encode()).hexdigest()[:8].upper()


def open_spaces():
    """Start every account's space, so its trips and sensors run while nobody is looking."""
    for acct in list(store.records["account"].values()):
        spaces.open_member(space_code(acct))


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
    return bool(acct) and acct["created"] == session.get("acct")


def me(owner):
    if is_owner(owner):
        return {"name": owner.capitalize(), "role": "Owner", "is_owner": True}
    acct = store.records["account"][session["user"]]
    return {"name": acct["name"], "role": acct.get("email", session["user"]), "is_owner": False}


def create_blueprint(owner, client_ip, sign_in):
    bp = Blueprint("accounts", __name__)

    @bp.route("/api/signup", methods=["POST"])
    def signup():
        body = json_body()
        name = clean_text(body, "name", "Your name", 60)
        email = str(body.get("email") or "").strip().lower()
        password = str(body.get("password") or "")
        if not GMAIL.fullmatch(email):
            raise EntryError("Enter a Gmail address, like asha@gmail.com.", "email")
        username = login_key(email)
        if not 8 <= len(password) <= 200:
            raise EntryError("Use at least 8 characters.", "password")
        if password.lower() in (email, username):
            raise EntryError("Pick a password that is different from your Gmail address.", "password")
        ip, now = client_ip(), time.time()
        with _lock:
            times = [t for t in _recent.get(ip, []) if now - t < 3600]
            everyone = sum(now - t < 3600 for ts in _recent.values() for t in ts)
            if len(times) >= SIGNUPS_PER_HOUR or everyone >= ALL_SIGNUPS_PER_HOUR:
                raise EntryError("Too many new accounts right now. Try again in an hour.", status=429)
            accounts = store.records["account"]
            if username == login_key(owner) or username in accounts:
                raise EntryError("This Gmail already has an account. Sign in instead.", "email", 409)
            if len(accounts) >= MAX_ACCOUNTS:
                raise EntryError("FrostGuard can't take more accounts right now. Ask the owner to remove old ones first.", status=429)
            store.put("account", username, {"name": name, "email": email, "space": secrets.token_hex(4).upper(), "created": int(now),
                                            "password_hash": generate_password_hash(password, method=HASH_METHOD)})
            for old in [k for k, v in _recent.items() if now - v[-1] >= 3600]:
                del _recent[old]
            _recent[ip] = times + [now]
        sign_in(username)
        return jsonify({"ok": True}), 201

    def owner_only():
        if not is_owner(owner):
            raise EntryError("Only the owner can manage people.", status=403)

    @bp.route("/api/people")
    def people():
        owner_only()
        rows = [{"username": u, "login": a.get("email", u), "name": a["name"], "created": a["created"]}
                for u, a in list(store.records["account"].items())]
        rows.sort(key=lambda r: r["name"].lower())
        return jsonify({"owner": owner, "people": rows})

    @bp.route("/api/people/<username>", methods=["DELETE"])
    def person(username):
        owner_only()
        with _lock:
            acct = store.records["account"].get(username)
            if not acct:
                raise EntryError("That account no longer exists.", status=404)
            store.delete("account", username)
            spaces.delete_member(space_code(acct))
        return jsonify({"ok": True})

    return bp
