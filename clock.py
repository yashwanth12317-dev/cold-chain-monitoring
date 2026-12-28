"""The time people see. The server runs on UTC, but FrostGuard's trucks and people are in India."""
from datetime import datetime, timedelta, timezone

INDIA = timezone(timedelta(hours=5, minutes=30))


def india(ts=None, fmt="%H:%M:%S"):
    """`ts` (seconds since 1970, or now) as text in India time."""
    now = datetime.now(INDIA) if ts is None else datetime.fromtimestamp(ts, INDIA)
    return now.strftime(fmt)
