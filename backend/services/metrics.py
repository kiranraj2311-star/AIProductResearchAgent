
"""Custom Prometheus metrics for ResearchAI FastAPI backend.

Reuses the existing default Prometheus registry exposed by
prometheus-fastapi-instrumentator at /metrics.

Privacy:
- No passwords, tokens, emails, or personal data are exposed.
- Metrics use real SQLite database queries.
- Active users are tracked from authenticated activity.
"""

import threading
import time
from typing import Dict

from prometheus_client import REGISTRY
from prometheus_client.core import GaugeMetricFamily

from database import get_db


# Consider a user active if seen within the last 15 minutes.
ACTIVE_USER_TTL_SECONDS = 15 * 60

# Separate locks prevent deadlocks during Prometheus registration.
_lock = threading.Lock()
_registration_lock = threading.Lock()

_active_sessions: Dict[int, float] = {}
_collector_registered = False


def record_user_activity(user_id: int) -> None:
    """Record authenticated user activity."""
    now = time.time()

    with _lock:
        _active_sessions[int(user_id)] = now
        _prune_locked(now)


def remove_user_activity(user_id: int) -> None:
    """Remove a user after logout."""
    with _lock:
        _active_sessions.pop(int(user_id), None)


def _prune_locked(now: float) -> None:
    """Remove expired active sessions. Caller must hold _lock."""
    cutoff = now - ACTIVE_USER_TTL_SECONDS

    expired = [
        uid for uid, timestamp in _active_sessions.items()
        if timestamp < cutoff
    ]

    for uid in expired:
        _active_sessions.pop(uid, None)


def get_active_user_count() -> int:
    """Return the number of recently active users."""
    now = time.time()

    with _lock:
        _prune_locked(now)
        return len(_active_sessions)


def _read_db_stats() -> dict:
    """Read live SQLite database statistics."""
    try:
        with get_db() as conn:
            conn.execute("SELECT 1").fetchone()

            users_count = conn.execute(
                "SELECT COUNT(*) FROM users"
            ).fetchone()[0]

            products_count = conn.execute(
                "SELECT COUNT(*) FROM products"
            ).fetchone()[0]

            comparisons_count = conn.execute(
                "SELECT COUNT(*) FROM saved_comparisons"
            ).fetchone()[0]

        return {
            "db_connected": 1,
            "registered_users": int(users_count),
            "products_indexed": int(products_count),
            "saved_comparisons": int(comparisons_count),
        }

    except Exception:
        return {
            "db_connected": 0,
            "registered_users": 0,
            "products_indexed": 0,
            "saved_comparisons": 0,
        }


class ResearchAICollector:
    """Prometheus collector for ResearchAI."""

    def collect(self):
        stats = _read_db_stats()
        active_users = get_active_user_count()

        metrics = [
            (
                "researchai_app_health",
                "ResearchAI backend health (1 = healthy)",
                1,
            ),
            (
                "researchai_db_connected",
                "SQLite connection status",
                stats["db_connected"],
            ),
            (
                "researchai_registered_users_total",
                "Total registered users",
                stats["registered_users"],
            ),
            (
                "researchai_active_users",
                "Users active within the last 15 minutes",
                active_users,
            ),
            (
                "researchai_products_indexed_total",
                "Total indexed products",
                stats["products_indexed"],
            ),
            (
                "researchai_saved_comparisons_total",
                "Total saved comparisons",
                stats["saved_comparisons"],
            ),
        ]

        for name, description, value in metrics:
            metric = GaugeMetricFamily(
                name,
                description,
            )
            metric.add_metric([], value)
            yield metric


def register_metrics() -> None:
    """Register the collector exactly once."""

    global _collector_registered

    with _registration_lock:

        if _collector_registered:
            return

        REGISTRY.register(ResearchAICollector())

        _collector_registered = True
