import copy
import json
import os
import sys
import tempfile
import threading

BASE_DIR = os.path.dirname(sys.executable) if getattr(sys, "frozen", False) else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SETTINGS_PATH = os.path.join(BASE_DIR, "settings.json")
DEFAULT_CHAT_TEMPLATE = "default"
RETIRED_TEMPLATE_IDS = {"pill", "minimal", "card", "neon", "soft-pop", "broadcast", "studio", "arcade"}

DEFAULT_SETTINGS = {
    "ngWords": [],
    "ngUsers": [],
    "overlay": {
        "templateId": DEFAULT_CHAT_TEMPLATE,
        "max": 20,
        "lifetime": 0,
    },
    "alerts": {
        "templateId": DEFAULT_CHAT_TEMPLATE,
        "enabled": True,
        "duration": 6000,
        "sound": True,
        "volume": 0.5,
        # Alert every N chat messages / N viewers this stream; 0 = off.
        "chatMilestone": 0,
        "viewerMilestone": 0,
    },
    # Stream info overlay. URL options override these per OBS source:
    # ?platform=, ?total=, ?<item>=1/0, and ?only=<item> for a single item.
    "stats": {
        "platform": "all",
        "total": False,
        "show": {"viewers": True},
    },
}
STATS_PLATFORMS = {"all", "youtube", "twitch"}
STATS_ITEMS = (
    "viewers", "title", "uptime", "category", "followers",
    "messages", "chatters", "perMinute",
    "latestPaid", "latestMember", "latestRaid",
)

ALERT_EVENT_TYPES = {
    "sub", "resub", "subgift", "submysterygift", "giftpaidupgrade", "anongiftpaidupgrade",
    "raid", "membership", "giftMembershipPurchase", "giftMembershipRedeemed", "paidSticker",
    # Made by Chatterbox from chat and stream info rather than sent by the platform.
    "superchat", "cheer", "firstChatter", "chatMilestone", "viewerMilestone",
}
MAX_MILESTONE = 1_000_000


def _as_float(v):
    try:
        f = float(v)
        if f != f or f in (float("inf"), float("-inf")):
            return None
        return f
    except (TypeError, ValueError):
        return None


def canonical_template_id(value):
    if not isinstance(value, str) or not value.strip() or value in RETIRED_TEMPLATE_IDS:
        return DEFAULT_CHAT_TEMPLATE
    return value


def sanitize_overlay(o):
    o = o or {}
    base = DEFAULT_SETTINGS["overlay"]
    max_val = _as_float(o.get("max"))
    lifetime = _as_float(o.get("lifetime"))
    template_id = canonical_template_id(o.get("templateId"))
    return {
        "templateId": template_id,
        "max": max(1, min(100, int(max_val))) if max_val is not None else base["max"],
        "lifetime": max(0, lifetime) if lifetime is not None else base["lifetime"],
    }


def _milestone(value, default):
    n = _as_float(value)
    return max(0, min(MAX_MILESTONE, int(n))) if n is not None else default


def sanitize_alerts(a):
    a = a or {}
    base = DEFAULT_SETTINGS["alerts"]
    duration = _as_float(a.get("duration"))
    volume = _as_float(a.get("volume"))
    types = a.get("types")
    template_id = a.get("templateId")
    sanitized = {
        "templateId": template_id if isinstance(template_id, str) and template_id.strip() else base["templateId"],
        "enabled": bool(a.get("enabled", base["enabled"])),
        "duration": max(1500, min(30000, int(duration))) if duration is not None else base["duration"],
        "sound": bool(a.get("sound", base["sound"])),
        "volume": max(0.0, min(1.0, volume)) if volume is not None else base["volume"],
        "chatMilestone": _milestone(a.get("chatMilestone"), base["chatMilestone"]),
        "viewerMilestone": _milestone(a.get("viewerMilestone"), base["viewerMilestone"]),
    }
    if isinstance(types, list):
        # An empty list is kept: every alert type switched off.
        sanitized["types"] = [t for t in types if t in ALERT_EVENT_TYPES]
    return sanitized


def sanitize_stats(s):
    s = s or {}
    base = DEFAULT_SETTINGS["stats"]
    platform = s.get("platform")
    shown = s.get("show") if isinstance(s.get("show"), dict) else {**base["show"], "title": bool(s.get("title"))}
    return {
        "platform": platform if platform in STATS_PLATFORMS else base["platform"],
        "total": bool(s.get("total", base["total"])),
        "show": {item: bool(shown.get(item)) for item in STATS_ITEMS},
    }


def _merge_settings(source, base_ngwords, base_ngusers, base_overlay, base_alerts, base_stats):
    source = source or {}
    overlay = {**base_overlay, **(source.get("overlay") or {})}
    alerts = {**base_alerts, **(source.get("alerts") or {})}
    stats_source = source.get("stats") or {}
    stats = {**base_stats, **stats_source}
    if "show" not in stats_source and "title" in stats_source:
        # Settings saved before items were added had a single "title" switch.
        stats["show"] = {**(base_stats.get("show") or {}), "title": bool(stats_source["title"])}
    return {
        "ngWords": source.get("ngWords") if isinstance(source.get("ngWords"), list) else base_ngwords,
        "ngUsers": source.get("ngUsers") if isinstance(source.get("ngUsers"), list) else base_ngusers,
        "overlay": sanitize_overlay(overlay),
        "alerts": sanitize_alerts(alerts),
        "stats": sanitize_stats(stats),
    }


def load():
    try:
        with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
            parsed = json.load(f)
        return _merge_settings(parsed, [], [], DEFAULT_SETTINGS["overlay"], DEFAULT_SETTINGS["alerts"], DEFAULT_SETTINGS["stats"])
    except Exception:
        defaults = copy.deepcopy(DEFAULT_SETTINGS)
        save(defaults)
        return defaults


def save(settings):
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=BASE_DIR, delete=False) as f:
            temp_path = f.name
            json.dump(settings, f, indent=2)
        os.replace(temp_path, SETTINGS_PATH)
    finally:
        if temp_path and os.path.exists(temp_path):
            os.unlink(temp_path)


current = load()
_update_lock = threading.Lock()


def get():
    return current


def update(partial, template_exists=None):
    global current
    with _update_lock:
        updated = _merge_settings(partial, current["ngWords"], current["ngUsers"], current["overlay"], current["alerts"], current["stats"])
        if template_exists:
            for section in ("overlay", "alerts"):
                if ("templateId" in (partial.get(section) or {})
                        and not template_exists(updated[section]["templateId"], alerts=section == "alerts")):
                    raise ValueError("That template is no longer available. Choose another template.")
        save(updated)
        current = updated
        return updated


def reset_deleted_template(template_id, *, alerts=False):
    global current
    section = "alerts" if alerts else "overlay"
    with _update_lock:
        if os.path.normcase(current[section]["templateId"]) != os.path.normcase(template_id):
            return False
        updated = {**current, section: {**current[section], "templateId": DEFAULT_CHAT_TEMPLATE}}
        save(updated)
        current = updated
        return True


def is_blocked(message):
    ng_words = current["ngWords"]
    ng_users = current["ngUsers"]
    author = (message.get("author") or "").lower()
    if any(u.lower() == author for u in ng_users):
        return True
    text = (message.get("message") or "").lower()
    if any(w and w.lower() in text for w in ng_words):
        return True
    return False
