import asyncio
import json
import re
import time
from collections import OrderedDict

import aiohttp

from urllib.parse import quote

from url_parse import extract_youtube_channel, extract_youtube_id

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
# The mobile site names the live video ~2 KB into the page instead of ~900 KB.
MOBILE_UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"

_API_KEY_RE = re.compile(r'"INNERTUBE_API_KEY":"([^"]+)"')
_CLIENT_VERSION_RE = re.compile(r'"INNERTUBE_CLIENT_VERSION":"([^"]+)"')
_CANONICAL_VIDEO_RE = re.compile(r'<link rel="canonical" href="https://www\.youtube\.com/watch\?v=([A-Za-z0-9_-]{11})"')

# How often a followed channel is checked for a new live stream.
CHANNEL_CHECK_SECONDS = 60
# Live chat polling: quick while messages are arriving, easing off when quiet.
ACTIVE_POLL_MS = 500
IDLE_POLL_MS = 2000
_HEAD_LIMIT = 256 * 1024


def find_json(html, marker):
    idx = html.find(marker)
    if idx == -1:
        return None
    start = html.find("{", idx)
    if start == -1:
        return None
    depth = 0
    for i in range(start, len(html)):
        c = html[i]
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(html[start:i + 1])
                except (json.JSONDecodeError, ValueError):
                    return None
    return None


def extract_innertube_api_key(html):
    m = _API_KEY_RE.search(html)
    return m.group(1) if m else None


def extract_client_version(html):
    m = _CLIENT_VERSION_RE.search(html)
    return m.group(1) if m else "2.20240101.00.00"


def get_initial_continuation(yt_initial_data):
    try:
        contents = yt_initial_data["contents"]["liveChatRenderer"]["continuations"][0]
        key = (
            contents.get("invalidationContinuationData")
            or contents.get("timedContinuationData")
            or contents.get("reloadContinuationData")
        )
        return key["continuation"]
    except (KeyError, IndexError, TypeError):
        return None


def parse_runs(runs):
    parts = []
    message_parts = []
    for r in runs or []:
        if "text" in r:
            parts.append(r["text"])
            message_parts.append({"type": "text", "text": r["text"]})
        elif "emoji" in r:
            emoji = r.get("emoji") or {}
            shortcuts = emoji.get("shortcuts") or []
            fallback = shortcuts[0] if shortcuts else (emoji.get("emojiId") or "")
            thumbs = (emoji.get("image") or {}).get("thumbnails") or []
            image_url = thumbs[-1]["url"] if thumbs else None
            if emoji.get("isCustomEmoji"):
                parts.append(fallback)
                message_parts.append({"type": "emote", "text": fallback, "url": image_url})
            else:
                # emojiId is the literal Unicode glyph for standard emoji.
                glyph = emoji.get("emojiId") or ""
                parts.append(glyph)
                message_parts.append({"type": "text", "text": glyph})
    return "".join(parts), message_parts


def extract_badge(renderer):
    badge = None
    for b in renderer.get("authorBadges") or []:
        tooltip = (b.get("liveChatAuthorBadgeRenderer") or {}).get("tooltip")
        if tooltip:
            badge = tooltip
    return badge


def _argb_to_css(value):
    """YouTube encodes Super Chat colors as ARGB ints (e.g. 4280191205)."""
    if not isinstance(value, int):
        return None
    a = ((value >> 24) & 0xFF) / 255
    r, g, b = (value >> 16) & 0xFF, (value >> 8) & 0xFF, value & 0xFF
    return f"rgba({r}, {g}, {b}, {a:.3g})"


def _paid_colors(bg, fg):
    bg, fg = _argb_to_css(bg), _argb_to_css(fg)
    return {"background": bg, "text": fg} if bg else None


def extract_author(renderer):
    """Avatar URL, badge images and normalized role flags for a chat item's author."""
    thumbs = (renderer.get("authorPhoto") or {}).get("thumbnails") or []
    badges = []
    roles = {"isOwner": False, "isModerator": False, "isMember": False, "isVip": False}
    for b in renderer.get("authorBadges") or []:
        r = b.get("liveChatAuthorBadgeRenderer") or {}
        icon_type = (r.get("icon") or {}).get("iconType")
        custom = (r.get("customThumbnail") or {}).get("thumbnails") or []
        if icon_type == "OWNER":
            roles["isOwner"] = True
        elif icon_type == "MODERATOR":
            roles["isModerator"] = True
        elif custom:
            # Channel membership badges are the only ones with a custom image.
            roles["isMember"] = True
        badges.append({"label": r.get("tooltip") or "", "url": custom[-1]["url"] if custom else None})
    return {
        "authorId": renderer.get("authorExternalChannelId"),
        "avatar": thumbs[-1]["url"] if thumbs else None,
        "badges": badges,
        **roles,
    }


def parse_actions(actions, seen):
    messages = []
    events = []
    if not actions:
        return messages, events
    for action in actions:
        item = (action.get("addChatItemAction") or {}).get("item")
        if not item:
            continue

        renderer = item.get("liveChatTextMessageRenderer") or item.get("liveChatPaidMessageRenderer")
        if renderer:
            msg_id = renderer.get("id")
            if msg_id in seen:
                continue
            seen.add(msg_id)

            author = (renderer.get("authorName") or {}).get("simpleText") or "Unknown"
            message, message_parts = parse_runs((renderer.get("message") or {}).get("runs"))
            is_paid = bool(item.get("liveChatPaidMessageRenderer"))
            amount = (renderer.get("purchaseAmountText") or {}).get("simpleText") if is_paid else None

            messages.append({
                "platform": "youtube",
                "id": msg_id,
                "author": author,
                "message": message,
                "messageParts": message_parts,
                "color": None,
                "badge": extract_badge(renderer),
                "isPaid": is_paid,
                "amount": amount,
                "paidColors": _paid_colors(renderer.get("bodyBackgroundColor"), renderer.get("bodyTextColor")) if is_paid else None,
                **extract_author(renderer),
                "timestamp": int(time.time() * 1000),
            })
            continue

        event = parse_event_item(item, seen)
        if event:
            events.append(event)
    return messages, events


def parse_event_item(item, seen):
    renderer = item.get("liveChatMembershipItemRenderer")
    if renderer:
        evt_id = renderer.get("id")
        if evt_id in seen:
            return None
        seen.add(evt_id)
        author = (renderer.get("authorName") or {}).get("simpleText") or "Unknown"
        header, header_parts = parse_runs((renderer.get("headerSubtext") or {}).get("runs"))
        message, message_parts = parse_runs((renderer.get("message") or {}).get("runs"))
        return {
            "platform": "youtube",
            "eventType": "membership",
            "id": evt_id,
            "author": author,
            "message": message,
            "messageParts": message_parts,
            "color": None,
            "badge": extract_badge(renderer),
            "systemMessage": header,
            "isPaid": False,
            **extract_author(renderer),
            "data": {"headerParts": header_parts},
            "timestamp": int(time.time() * 1000),
        }

    renderer = item.get("liveChatPaidStickerRenderer")
    if renderer:
        evt_id = renderer.get("id")
        if evt_id in seen:
            return None
        seen.add(evt_id)
        author = (renderer.get("authorName") or {}).get("simpleText") or "Unknown"
        amount = (renderer.get("purchaseAmountText") or {}).get("simpleText") or ""
        sticker_thumbs = ((renderer.get("sticker") or {}).get("thumbnails") or [])
        sticker_url = sticker_thumbs[-1]["url"] if sticker_thumbs else None
        return {
            "platform": "youtube",
            "eventType": "paidSticker",
            "id": evt_id,
            "author": author,
            "message": "",
            "messageParts": [],
            "color": None,
            "badge": extract_badge(renderer),
            "systemMessage": amount,
            "isPaid": True,
            "amount": amount,
            "paidColors": _paid_colors(renderer.get("backgroundColor"), renderer.get("authorNameTextColor")),
            **extract_author(renderer),
            "data": {"amount": amount, "stickerUrl": sticker_url},
            "timestamp": int(time.time() * 1000),
        }

    renderer = item.get("liveChatSponsorshipsGiftPurchaseAnnouncementRenderer")
    if renderer:
        evt_id = renderer.get("id")
        if evt_id in seen:
            return None
        seen.add(evt_id)
        header = renderer.get("header", {}).get("liveChatSponsorshipsHeaderRenderer", {})
        author = (header.get("authorName") or {}).get("simpleText") or "Unknown"
        message, message_parts = parse_runs((header.get("primaryText") or {}).get("runs"))
        return {
            "platform": "youtube",
            "eventType": "giftMembershipPurchase",
            "id": evt_id,
            "author": author,
            "message": message,
            "messageParts": message_parts,
            "color": None,
            "badge": None,
            "systemMessage": message,
            "isPaid": True,
            **extract_author(header),
            "data": {},
            "timestamp": int(time.time() * 1000),
        }

    renderer = item.get("liveChatSponsorshipsGiftRedemptionAnnouncementRenderer")
    if renderer:
        evt_id = renderer.get("id")
        if evt_id in seen:
            return None
        seen.add(evt_id)
        author = (renderer.get("authorName") or {}).get("simpleText") or "Unknown"
        message, message_parts = parse_runs((renderer.get("message") or {}).get("runs"))
        return {
            "platform": "youtube",
            "eventType": "giftMembershipRedeemed",
            "id": evt_id,
            "author": author,
            "message": message,
            "messageParts": message_parts,
            "color": None,
            "badge": extract_badge(renderer),
            "systemMessage": message,
            "isPaid": False,
            **extract_author(renderer),
            "data": {},
            "timestamp": int(time.time() * 1000),
        }

    return None


def parse_updated_metadata(data, previous=None):
    """Viewer count and title from youtubei/v1/updated_metadata, the request
    the YouTube watch page itself repeats to refresh "N watching now".
    Follow-up replies only carry what changed, so start from `previous`."""
    meta = dict(previous or {"live": False, "viewers": None, "title": None})
    for action in (data or {}).get("actions") or []:
        viewership = action.get("updateViewershipAction")
        if viewership:
            counter = (viewership.get("viewCount") or {}).get("videoViewCountRenderer") or {}
            meta["live"] = bool(counter.get("isLive"))
            meta["viewers"] = None
            if meta["live"]:
                try:
                    meta["viewers"] = int(counter.get("originalViewCount"))
                except (TypeError, ValueError):
                    pass
        title = action.get("updateTitleAction")
        if title:
            meta["title"] = "".join(r.get("text", "") for r in (title.get("title") or {}).get("runs") or []) or None
    return meta


def metadata_continuation(data):
    cont = (data or {}).get("continuation") or {}
    for kind in ("timedContinuationData", "invalidationContinuationData"):
        token = (cont.get(kind) or {}).get("continuation")
        if token:
            return token
    return None


class RecentChatIds:
    def __init__(self, limit=4096):
        self.limit = limit
        self.ids = OrderedDict()

    def __contains__(self, chat_id):
        return chat_id in self.ids

    def add(self, chat_id):
        self.ids[chat_id] = None
        if len(self.ids) > self.limit:
            self.ids.popitem(last=False)


def find_live_video_id(html):
    """A channel's /live page names its current live (or upcoming) video as
    the canonical URL; when the channel is offline it names the channel."""
    m = _CANONICAL_VIDEO_RE.search(html)
    return m.group(1) if m else None


class ChannelNotFound(Exception):
    pass


class YouTubeAdapter:
    def __init__(self, url, on_message, on_status, on_event=None):
        self.video_id = extract_youtube_id(url)
        self.channel = None if self.video_id else extract_youtube_channel(url)
        self.on_message = on_message
        self.on_status = on_status
        self.on_event = on_event
        self.seen = RecentChatIds()
        self.running = False
        self.api_key = None
        self.client_version = None
        self.continuation = None
        self._meta = None
        self._meta_continuation = None
        self._details = None
        self._task = None

    @property
    def channel_label(self):
        return self.channel if self.channel and self.channel.startswith("@") else "the channel"

    async def start(self):
        if self.channel:
            self.running = True
            self.on_status("connecting", f"Looking for a live stream on {self.channel_label}…")
            self._task = asyncio.ensure_future(self._follow_channel())
            return
        if not self.video_id:
            self.on_status("error", "Could not parse YouTube video ID from URL")
            return
        self.running = True
        problem = await self._open_chat()
        if problem:
            self.on_status("error", problem)
            self.running = False
            return
        self.on_status("connected", "YouTube chat connected")
        self._task = asyncio.ensure_future(self._run_video())

    async def _run_video(self):
        problem = await self.poll()
        if problem and self.running:
            self.on_status("error", problem)
        self.running = False

    async def _follow_channel(self):
        finished = None  # /live can keep pointing at a stream for a while after it ends
        while self.running:
            try:
                video_id = await self._find_live_video()
            except ChannelNotFound:
                self.on_status("error", f"YouTube channel {self.channel_label} was not found")
                self.running = False
                return
            except Exception as err:
                video_id = None
                self.on_status("reconnecting", f"Could not check {self.channel_label}: {err}")

            note = f"Waiting for {self.channel_label} to go live"
            if video_id and video_id != finished:
                self.video_id = video_id
                problem = await self._open_chat()
                if not problem:
                    self.on_status("connected", f"YouTube chat connected ({self.channel_label})")
                    await self.poll()
                    finished = video_id
                    note = f"Stream ended. Waiting for {self.channel_label} to go live again"
                else:
                    note = f"{problem}. Checking again in a minute"
                self.video_id = None
                self.api_key = None
            if not self.running:
                return
            self.on_status("waiting", note)
            await asyncio.sleep(CHANNEL_CHECK_SECONDS)

    async def _find_live_video(self):
        # Read only until the canonical link instead of the whole page.
        async with aiohttp.ClientSession() as session:
            async with session.get(
                f"https://m.youtube.com/{quote(self.channel, safe='/@')}/live",
                headers={"User-Agent": MOBILE_UA, "Accept-Language": "en-US,en"},
            ) as res:
                if res.status == 404:
                    raise ChannelNotFound()
                res.raise_for_status()
                head = b""
                async for chunk in res.content.iter_chunked(16 * 1024):
                    head += chunk
                    tag = head.find(b'rel="canonical"')
                    if (tag != -1 and head.find(b">", tag) != -1) or b"</head>" in head or len(head) > _HEAD_LIMIT:
                        break
                return find_live_video_id(head.decode("utf-8", "replace"))

    async def _open_chat(self):
        """Load the video's chat page. Returns None when ready, else why not."""
        self.seen = RecentChatIds()
        self._meta = None
        self._meta_continuation = None
        self._details = None
        try:
            async with aiohttp.ClientSession() as session:
                async with session.get(
                    f"https://www.youtube.com/live_chat?v={self.video_id}",
                    headers={"User-Agent": UA, "Accept-Language": "en-US,en"},
                ) as res:
                    html = await res.text()
        except Exception as err:
            return f"YouTube connect failed: {err}"
        self.api_key = extract_innertube_api_key(html)
        self.client_version = extract_client_version(html)
        yt_initial_data = find_json(html, "ytInitialData")
        if not yt_initial_data or not self.api_key:
            return "Live chat not available (stream may not be live or has chat disabled)"
        self.continuation = get_initial_continuation(yt_initial_data)
        if not self.continuation:
            return "Could not find live chat continuation (is the stream live?)"
        return None

    async def poll(self):
        """Read chat until it ends. Returns why it ended, or None when stopped."""
        idle_ms = ACTIVE_POLL_MS
        async with aiohttp.ClientSession() as session:
            while self.running:
                try:
                    async with session.post(
                        f"https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key={self.api_key}",
                        headers={"Content-Type": "application/json", "User-Agent": UA},
                        json={
                            "context": {"client": {"clientName": "WEB", "clientVersion": self.client_version}},
                            "continuation": self.continuation,
                        },
                    ) as res:
                        data = await res.json()

                    cont_actions = (data.get("continuationContents") or {}).get("liveChatContinuation")
                    if not cont_actions:
                        return "YouTube chat stream ended"

                    actions = cont_actions.get("actions")
                    msgs, evts = parse_actions(actions, self.seen)
                    for m in msgs:
                        self.on_message(m)
                    if self.on_event:
                        for e in evts:
                            self.on_event(e)

                    conts = cont_actions.get("continuations") or []
                    cont = conts[0] if conts else None
                    next_cont = None
                    is_invalidation = False
                    if cont:
                        invalidation = cont.get("invalidationContinuationData")
                        next_cont = (
                            invalidation
                            or cont.get("timedContinuationData")
                            or cont.get("reloadContinuationData")
                        )
                        is_invalidation = invalidation is not None
                    if not next_cont:
                        return "YouTube chat ended (no continuation)"

                    self.continuation = next_cont["continuation"]
                    delay = next_cont.get("timeoutMs") or 1500
                    if is_invalidation:
                        # invalidationContinuationData's timeoutMs is a "come back by"
                        # ceiling, not a mandated wait. Poll sooner, but only quickly
                        # while chat is active: an idle chat settles at IDLE_POLL_MS.
                        idle_ms = ACTIVE_POLL_MS if actions else min(idle_ms * 2, IDLE_POLL_MS)
                        delay = min(delay, idle_ms)
                    else:
                        delay = min(delay, 1500)
                    await asyncio.sleep(delay / 1000)
                except asyncio.CancelledError:
                    raise
                except Exception as err:
                    self.on_status("error", f"YouTube poll error: {err}")
                    await asyncio.sleep(3)
        return None

    async def fetch_meta(self, session):
        if not self.api_key or not self.video_id:
            return {"live": False, "viewers": None, "title": None}
        # The first reply is ~70 KB (description, merch shelf…); continuing from
        # its token returns only what changed, usually ~4 KB.
        video_id = self.video_id
        body = {"context": {"client": {"clientName": "WEB", "clientVersion": self.client_version, "hl": "en"}}}
        if self._meta_continuation:
            body["continuation"] = self._meta_continuation
        else:
            body["videoId"] = video_id
        try:
            async with session.post(
                f"https://www.youtube.com/youtubei/v1/updated_metadata?key={self.api_key}",
                headers={"Content-Type": "application/json", "User-Agent": UA},
                json=body,
            ) as res:
                data = await res.json()
        except Exception:
            self._meta_continuation = None
            raise
        if video_id != self.video_id:
            return None
        self._meta = parse_updated_metadata(data, self._meta)
        self._meta_continuation = metadata_continuation(data)
        if self._details is None and self._meta.get("live"):
            self._details = await self._fetch_details(session, video_id)
        return {**self._meta, **(self._details or {})}

    async def _fetch_details(self, session, video_id):
        """Start time and category, read once per stream (~20 KB)."""
        try:
            async with session.post(
                f"https://www.youtube.com/youtubei/v1/player?key={self.api_key}",
                headers={"Content-Type": "application/json", "User-Agent": UA},
                json={
                    "context": {"client": {"clientName": "WEB", "clientVersion": self.client_version, "hl": "en"}},
                    "videoId": video_id,
                },
            ) as res:
                data = await res.json()
        except Exception:
            return None  # try again at the next refresh
        micro = (data.get("microformat") or {}).get("playerMicroformatRenderer") or {}
        return {
            "startedAt": (micro.get("liveBroadcastDetails") or {}).get("startTimestamp"),
            "category": micro.get("category"),
        }

    def stop(self):
        self.running = False
        if self._task:
            self._task.cancel()
