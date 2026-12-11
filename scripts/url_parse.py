import re
from urllib.parse import parse_qs, unquote, urlsplit

_YOUTUBE_ID = re.compile(r"[A-Za-z0-9_-]{11}")
_TWITCH_CHANNEL = re.compile(r"[A-Za-z0-9_]+")
_YOUTUBE_HANDLE = re.compile(r"@[\w.\-]{1,100}")
_YOUTUBE_CHANNEL_ID = re.compile(r"UC[A-Za-z0-9_-]{22}")
_YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com"}


def _split_address(address):
    try:
        return urlsplit(address if "://" in address else f"https://{address}")
    except ValueError:
        return None


def extract_youtube_id(url):
    value = url.strip()
    if _YOUTUBE_ID.fullmatch(value):
        return value

    address = _split_address(value)
    if not address:
        return None

    path = address.path.strip("/").split("/")
    candidate = ""
    if address.hostname == "youtu.be":
        candidate = path[0]
    elif address.hostname in _YOUTUBE_HOSTS:
        if path[0] in {"watch", "live_chat"}:
            candidate = parse_qs(address.query).get("v", [""])[0]
        elif len(path) == 2 and path[0] in {"live", "embed"}:
            candidate = path[1]
    return candidate if _YOUTUBE_ID.fullmatch(candidate) else None


def extract_youtube_channel(url):
    """The channel part of a YouTube channel address, for following its
    live streams: "@handle" or "channel/UC…". None for video addresses."""
    value = url.strip()
    if _YOUTUBE_HANDLE.fullmatch(value):
        return value
    if _YOUTUBE_CHANNEL_ID.fullmatch(value):
        return f"channel/{value}"

    address = _split_address(value)
    if not address or address.hostname not in _YOUTUBE_HOSTS:
        return None
    path = [unquote(part) for part in address.path.strip("/").split("/")]
    if _YOUTUBE_HANDLE.fullmatch(path[0]):
        return path[0]
    if len(path) >= 2 and path[0] == "channel" and _YOUTUBE_CHANNEL_ID.fullmatch(path[1]):
        return f"channel/{path[1]}"
    if len(path) >= 2 and path[0] in {"c", "user"} and re.fullmatch(r"[\w.\-]+", path[1]):
        return f"{path[0]}/{path[1]}"
    return None


def extract_twitch_channel(url):
    value = url.strip().removeprefix("@")
    if _TWITCH_CHANNEL.fullmatch(value):
        return value.lower()

    address = _split_address(value)
    if address and address.hostname in {"twitch.tv", "www.twitch.tv", "m.twitch.tv"}:
        channel = address.path.strip("/").split("/")[0]
        if _TWITCH_CHANNEL.fullmatch(channel):
            return channel.lower()
    return None
