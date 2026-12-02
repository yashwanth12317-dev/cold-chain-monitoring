"""Make a password hash for the FrostGuard dashboard login.

Usage:
    python scripts/make_password_hash.py
It asks for the new password (input hidden) and prints a hash. Put the hash in
render.yaml as DASHBOARD_PASSWORD_HASH (and in .env for local runs), push, then run
"Manual sync" on the frostguard Blueprint in Render.
"""
import getpass

from werkzeug.security import generate_password_hash

pw = getpass.getpass("New dashboard password: ")
if len(pw) < 10:
    raise SystemExit("Use at least 10 characters.")
if pw != getpass.getpass("Repeat it: "):
    raise SystemExit("Passwords don't match.")
print(generate_password_hash(pw, method="pbkdf2:sha256:600000"))
