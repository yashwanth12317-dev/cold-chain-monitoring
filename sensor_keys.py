"""The secret key of each sensor, so that nobody else can send readings in its name.

A key is worked out from the sensor's ID and a secret that only this server has, so none is stored. The website
shows it in the truck's form, and it is typed into the device next to the ID. If a key leaks, give the device a new ID.
"""
import base64
import hashlib
import hmac


def make_key(secret, sensor):
    digest = hmac.new(secret.encode(), f"sensor:{sensor}".encode(), hashlib.sha256).digest()
    return base64.b32encode(digest).decode()[:20]


def key_fits(secret, sensor, key):
    return hmac.compare_digest(make_key(secret, sensor).encode(), str(key or "").strip().upper().encode())
