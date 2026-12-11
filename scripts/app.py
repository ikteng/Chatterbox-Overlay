import asyncio
import json
import os
import sys
import threading
import time
from collections import deque

import aiohttp
from aiohttp import web, WSMsgType

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import settings
import templates
from adapters.youtube import YouTubeAdapter
from adapters.twitch import TwitchAdapter
from url_parse import extract_twitch_channel, extract_youtube_channel, extract_youtube_id

PORT = int(os.environ.get("PORT", 4848))

if getattr(sys, "frozen", False):
    PUBLIC_DIR = os.path.join(os.path.dirname(sys.executable), "public")
    if not os.path.isdir(PUBLIC_DIR):
        PUBLIC_DIR = os.path.join(sys._MEIPASS, "public")
else:
    PUBLIC_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public")

ADAPTER_CLASSES = {
    "youtube": YouTubeAdapter,
    "twitch": TwitchAdapter,
}

WS_MESSAGES = {
    "chat": {"chat", "event", "settings", "meta"},
    "alerts": {"event", "alert", "settings"},
    "template": {"settings"},
    # The stream info overlay, or any other page that only needs viewer count and title.
    "meta": {"meta", "settings", "activity"},
}
ws_clients = {}
adapters = {}
message_counts = {}
source_statuses = {}

# Stream info (live, viewers, title) per platform, refreshed only while an
# overlay that asked for "meta" is open.
META_INTERVAL = 30
stream_meta = {}
meta_wakers = {}
# Per-viewer comment counts for this connection: platform -> {viewer: (count, last ms)}.
viewer_stats = {}
# Chat activity for the stream info overlay: message times over the last
# minute, and the latest supporter, member and raid seen since the app started.
ACTIVITY_INTERVAL = 2
recent_messages = deque()
latest = {}
last_activity = None

MEMBER_EVENTS = {
    "sub", "resub", "giftpaidupgrade", "anongiftpaidupgrade", "membership", "giftMembershipRedeemed",
    "subgift", "submysterygift", "giftMembershipPurchase",
}

# Highest chat / viewer milestone already announced (viewers: None until a baseline).
milestones = {"chat": 0, "chatEvery": 0, "viewers": None, "viewersEvery": 0}


def broadcast(msg_type, payload):
    targets = [
        ws for ws, messages in ws_clients.items()
        if not ws.closed and (messages is None or msg_type in messages)
    ]
    if targets:
        data = json.dumps({"type": msg_type, **payload})
        asyncio.ensure_future(asyncio.gather(*(ws.send_str(data) for ws in targets), return_exceptions=True))


def wants_meta():
    # The control panel receives everything (messages is None) but does not
    # show stream info, so it alone does not keep the poll running. An open
    # alert box needs it only for viewer milestones.
    viewer_goal = settings.get()["alerts"]["viewerMilestone"]
    return any(
        not ws.closed and messages and ("meta" in messages or (viewer_goal and "alert" in messages))
        for ws, messages in ws_clients.items()
    )


def send_alert(event):
    broadcast("alert", {"event": {"timestamp": int(time.time() * 1000), "data": {}, **event}})


def alert_from_message(message, event_type):
    return {**message, "id": f"{message.get('id')}:{event_type}", "eventType": event_type, "data": {}}


def check_chat_milestone():
    every = settings.get()["alerts"]["chatMilestone"]
    total = sum(message_counts.values())
    if not every:
        return
    reached = total // every * every
    if every != milestones["chatEvery"] or reached < milestones["chat"]:
        # Newly switched on, changed, or counts restarted after a reconnect:
        # start from here instead of announcing messages already sent.
        milestones["chat"], milestones["chatEvery"] = reached, every
    elif reached > milestones["chat"]:
        milestones["chat"] = reached
        send_alert({"id": f"chat-milestone-{reached}", "eventType": "chatMilestone", "platform": "",
                    "author": "", "data": {"count": reached}})


def check_viewer_milestone():
    every = settings.get()["alerts"]["viewerMilestone"]
    live = [m["viewers"] for m in stream_meta.values() if m and m.get("live") and isinstance(m.get("viewers"), int)]
    if not every or not live:
        milestones["viewers"] = None
        return
    reached = sum(live) // every * every
    # The first reading after connecting is a baseline, not an alert; after
    # that only new highs are announced, so dips and recoveries stay quiet.
    if milestones["viewers"] is None or every != milestones["viewersEvery"]:
        milestones["viewers"], milestones["viewersEvery"] = reached, every
    elif reached > milestones["viewers"]:
        milestones["viewers"] = reached
        send_alert({"id": f"viewer-milestone-{reached}", "eventType": "viewerMilestone", "platform": "",
                    "author": "", "data": {"count": reached}})


def note_latest(kind, item, **extra):
    latest[kind] = {"author": item.get("author") or "", "platform": item.get("platform") or "", **extra}


def activity_snapshot():
    cutoff = time.time() - 60
    while recent_messages and recent_messages[0] < cutoff:
        recent_messages.popleft()
    return {
        "messages": sum(message_counts.values()),
        "chatters": sum(len(viewers) for viewers in viewer_stats.values()),
        "perMinute": len(recent_messages),
        "latest": dict(latest),
    }


async def send_activity():
    # Throttled: chat can arrive many times a second, overlays need a refresh
    # every couple of seconds, and only while a stream info overlay is open.
    global last_activity
    while True:
        await asyncio.sleep(ACTIVITY_INTERVAL)
        if not any(not ws.closed and messages and "activity" in messages for ws, messages in ws_clients.items()):
            continue
        snapshot = activity_snapshot()
        if snapshot != last_activity:
            last_activity = snapshot
            broadcast("activity", {"activity": snapshot})


def wake_meta_polls():
    for waker in meta_wakers.values():
        waker.set()


def note_viewer(platform, message):
    viewers = viewer_stats.setdefault(platform, {})
    key = message.get("authorId") or message.get("author")
    count, last = viewers.get(key, (0, None))
    now = message.get("timestamp") or 0
    viewers[key] = (count + 1, now)
    return {
        "no": message_counts[platform],
        "count": count + 1,
        "interval": now - last if last else None,
    }


async def poll_meta(platform, adapter):
    waker = meta_wakers[platform] = asyncio.Event()
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as session:
        while adapters.get(platform) is adapter:
            if wants_meta():
                try:
                    meta = await adapter.fetch_meta(session)
                except Exception:
                    meta = None
                if meta is not None and adapters.get(platform) is adapter and meta != stream_meta.get(platform):
                    stream_meta[platform] = meta
                    broadcast("meta", {"platform": platform, "meta": meta})
                    check_viewer_milestone()
            try:
                await asyncio.wait_for(waker.wait(), META_INTERVAL)
            except asyncio.TimeoutError:
                pass
            waker.clear()
    if meta_wakers.get(platform) is waker:
        del meta_wakers[platform]


async def start_adapter(platform, url):
    await stop_adapter(platform)
    adapter_class = ADAPTER_CLASSES.get(platform)
    if not adapter_class:
        raise ValueError(f"Unknown platform: {platform}")

    message_counts[platform] = 0
    viewer_stats[platform] = {}

    def on_message(message):
        if adapters.get(platform) is not adapter:
            return
        message_counts[platform] = message_counts.get(platform, 0) + 1
        message["stats"] = note_viewer(platform, message)
        recent_messages.append(time.time())
        check_chat_milestone()
        if settings.is_blocked(message):
            return
        broadcast("chat", {"message": message, "count": message_counts[platform]})
        if message.get("isPaid"):
            note_latest("paid", message, amount=message.get("amount") or "")
            send_alert(alert_from_message(message, "superchat" if platform == "youtube" else "cheer"))
        if message.get("isFirstTime"):
            send_alert(alert_from_message(message, "firstChatter"))

    def on_event(event):
        if adapters.get(platform) is not adapter or settings.is_blocked(event):
            return
        broadcast("event", {"event": event})
        data = event.get("data") or {}
        if event.get("eventType") in MEMBER_EVENTS:
            note_latest("member", event)
        elif event.get("eventType") == "raid":
            note_latest("raid", {**event, "author": data.get("raidFromChannel") or event.get("author")},
                        viewers=data.get("raidViewerCount"))
        elif event.get("eventType") == "paidSticker":
            note_latest("paid", event, amount=event.get("amount") or "")

    def on_status(status, text):
        if adapters.get(platform) is adapter:
            set_source_status(platform, status, text)
            # A followed YouTube channel just went live (or stopped): refresh
            # stream info now rather than at the next 30-second check.
            if status in ("connected", "waiting") and platform in meta_wakers:
                meta_wakers[platform].set()

    adapter = adapter_class(url, on_message, on_status, on_event)
    adapters[platform] = adapter
    set_source_status(platform, "connecting", "Connecting…")
    try:
        await adapter.start()
        if adapters.get(platform) is adapter:
            asyncio.ensure_future(poll_meta(platform, adapter))
    except Exception:
        if adapters.get(platform) is adapter:
            await stop_adapter(platform)
        raise


def set_source_status(platform, status, text):
    source = {"status": status, "text": text, "active": platform in adapters}
    source_statuses[platform] = source
    broadcast("status", {"platform": platform, **source, "count": message_counts.get(platform, 0)})


async def stop_adapter(platform):
    adapter = adapters.pop(platform, None)
    if adapter:
        adapter.stop()
        message_counts.pop(platform, None)
        viewer_stats.pop(platform, None)
        waker = meta_wakers.get(platform)
        if waker:
            waker.set()
        if stream_meta.pop(platform, None) is not None:
            broadcast("meta", {"platform": platform, "meta": None})
            check_viewer_milestone()
        set_source_status(platform, "stopped", "Disconnected")


async def handle_connect(request):
    body = await request.json()
    platform = body.get("platform")
    url = body.get("url")
    if not isinstance(platform, str) or platform not in ADAPTER_CLASSES or not isinstance(url, str):
        return web.json_response({"error": "Choose Twitch or YouTube and enter a stream address."}, status=400)
    if platform == "twitch" and not extract_twitch_channel(url):
        return web.json_response({"error": "Enter a Twitch channel name or channel URL."}, status=400)
    if platform == "youtube" and not (extract_youtube_id(url) or extract_youtube_channel(url)):
        return web.json_response({"error": "Enter a YouTube channel (@handle or channel URL) or a live video URL."}, status=400)
    try:
        await start_adapter(platform, url)
        return web.json_response({"ok": True})
    except Exception as err:
        return web.json_response({"error": str(err)}, status=400)


async def handle_disconnect(request):
    body = await request.json()
    platform = body.get("platform")
    await stop_adapter(platform)
    return web.json_response({"ok": True})


async def handle_status(request):
    return web.json_response({"active": list(adapters.keys())})


async def handle_get_settings(request):
    return web.json_response(settings.get())


async def handle_post_settings(request):
    body = await request.json()
    loop = asyncio.get_event_loop()
    try:
        updated = await loop.run_in_executor(None, settings.update, body or {}, templates.template_exists)
    except ValueError as err:
        return web.json_response({"error": str(err)}, status=400)
    latest = settings.get()
    broadcast("settings", {"overlay": latest["overlay"], "alerts": latest["alerts"], "stats": latest["stats"]})
    wake_meta_polls()  # a viewer milestone may have just been switched on
    return web.json_response(updated)


async def handle_get_templates(request):
    return web.json_response(templates.list_templates(alerts=request.match_info["collection"] == "alert-templates"))


async def handle_post_templates(request):
    reader = await request.multipart()
    field = await reader.next()
    if field is None or not field.filename:
        return web.json_response({"error": "No file uploaded"}, status=400)
    data = bytearray()
    while chunk := await field.read_chunk():
        data.extend(chunk)
        if len(data) > templates.MAX_TEMPLATE_SIZE:
            return web.json_response({"error": "Template file is too large (max 10 MB)"}, status=400)
    try:
        importer = templates.import_css_template if field.filename.lower().endswith(".css") else templates.import_template
        manifest = importer(data, field.filename, alerts=request.match_info["collection"] == "alert-templates")
        return web.json_response(manifest)
    except ValueError as err:
        return web.json_response({"error": str(err)}, status=400)


async def handle_delete_template(request):
    template_id = request.match_info["id"]
    alerts = request.match_info["collection"] == "alert-templates"
    try:
        switched = templates.delete_template(template_id, alerts=alerts)
    except ValueError as err:
        return web.json_response({"error": str(err)}, status=400)
    except OSError:
        return web.json_response({"error": "Could not delete the template. Close any apps using its files and try again."}, status=409)
    current = settings.get()
    if switched:
        broadcast("settings", {"overlay": current["overlay"], "alerts": current["alerts"], "stats": current["stats"]})
    section = "alerts" if alerts else "overlay"
    return web.json_response({"ok": True, "templateId": current[section]["templateId"], "switched": switched})


async def handle_reveal_template(request):
    template_id = request.match_info["id"]
    try:
        templates.reveal_in_explorer(template_id, alerts=request.match_info["collection"] == "alert-templates")
        return web.json_response({"ok": True})
    except ValueError as err:
        return web.json_response({"error": str(err)}, status=400)


SHARED_CHAT_TEMPLATE = os.path.join(PUBLIC_DIR, "overlay", "chat", "chat-template.html")
ONESDK_SHIM = os.path.join(PUBLIC_DIR, "overlay", "chat", "onesdk.js")


async def handle_onesdk_shim(request):
    # OneComme templates load ../__origin/js/onesdk.js relative to their own
    # folder, i.e. /templates/__origin/js/onesdk.js. Answer with our shim.
    return web.FileResponse(ONESDK_SHIM, headers={"Content-Type": "application/javascript; charset=utf-8"})


async def handle_template_index(request):
    template_id = request.match_info["id"]
    if template_id.startswith("__") or any(c in template_id for c in ("/", "\\", "..")):
        raise web.HTTPNotFound()
    canonical_id = settings.canonical_template_id(template_id)
    if canonical_id != template_id:
        url = request.rel_url.with_path(f"/templates/{canonical_id}/index.html", keep_query=True)
        raise web.HTTPFound(url, headers={"Cache-Control": "no-store"})
    folder = os.path.join(templates.TEMPLATES_DIR, template_id)
    if not os.path.isdir(folder):
        raise web.HTTPNotFound()
    own_index = os.path.join(folder, "index.html")
    if templates.has_custom_html(folder):
        return web.FileResponse(own_index)
    return web.FileResponse(SHARED_CHAT_TEMPLATE)


async def handle_ws(request):
    ws = web.WebSocketResponse()
    await ws.prepare(request)
    view = request.query.get("view")
    ws_clients[ws] = WS_MESSAGES.get(view)
    try:
        if view in WS_MESSAGES:
            current = settings.get()
            if view == "template":
                await ws.send_json({"type": "settings", "overlay": {"templateId": current["overlay"]["templateId"]}})
            elif view == "meta":
                await ws.send_json({"type": "settings", "stats": current["stats"]})
                await ws.send_json({"type": "activity", "activity": activity_snapshot()})
            else:
                key = "alerts" if view == "alerts" else "overlay"
                await ws.send_json({"type": "settings", key: current[key]})
            if "meta" in WS_MESSAGES[view]:
                for platform, meta in stream_meta.items():
                    await ws.send_json({"type": "meta", "platform": platform, "meta": meta})
            if wants_meta() and any(platform not in stream_meta for platform in adapters):
                wake_meta_polls()
        elif view == "control":
            await ws.send_json({
                "type": "sources",
                "sources": {
                    platform: {
                        **source_statuses.get(platform, {"status": "stopped", "active": False}),
                        "count": message_counts.get(platform, 0),
                    }
                    for platform in ADAPTER_CLASSES
                },
            })
        async for msg in ws:
            if msg.type == WSMsgType.ERROR:
                break
    finally:
        ws_clients.pop(ws, None)
    return ws


@web.middleware
async def no_cache_middleware(request, handler):
    response = await handler(request)
    response.headers["Cache-Control"] = "no-cache" if isinstance(response, web.FileResponse) else "no-store"
    return response


async def handle_control_redirect(request):
    raise web.HTTPFound("/control/control.html")


async def start_background_tasks(app):
    app["activity_task"] = asyncio.ensure_future(send_activity())


def create_app():
    app = web.Application(middlewares=[no_cache_middleware])
    app.on_startup.append(start_background_tasks)
    app.router.add_get("/", handle_control_redirect)
    app.router.add_get("/control.html", handle_control_redirect)
    app.router.add_post("/api/connect", handle_connect)
    app.router.add_post("/api/disconnect", handle_disconnect)
    app.router.add_get("/api/status", handle_status)
    app.router.add_get("/api/settings", handle_get_settings)
    app.router.add_post("/api/settings", handle_post_settings)
    template_api = "/api/{collection:templates|alert-templates}"
    app.router.add_get(template_api, handle_get_templates)
    app.router.add_post(template_api, handle_post_templates)
    app.router.add_delete(template_api + "/{id}", handle_delete_template)
    app.router.add_post(template_api + "/{id}/reveal", handle_reveal_template)
    app.router.add_get("/ws", handle_ws)
    app.router.add_get("/templates/__origin/js/onesdk.js", handle_onesdk_shim)
    app.router.add_get("/templates/{id}/index.html", handle_template_index)
    app.router.add_static("/templates", templates.TEMPLATES_DIR, show_index=False)
    app.router.add_static("/", PUBLIC_DIR, show_index=False)
    return app


def run_server():
    templates.ensure_seeded()
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    app = create_app()
    runner = web.AppRunner(app)
    loop.run_until_complete(runner.setup())
    site = web.TCPSite(runner, "0.0.0.0", PORT)
    loop.run_until_complete(site.start())
    loop.run_forever()


def main():
    server_thread = threading.Thread(target=run_server, daemon=True)
    server_thread.start()

    url = f"http://localhost:{PORT}/control/control.html"
    print(f"Chatterbox Overlay running at http://localhost:{PORT}")
    print(f"  Control panel: http://localhost:{PORT}/control/control.html")
    print(f"  OBS overlay:   http://localhost:{PORT}/overlay/chat/index.html")

    if getattr(sys, "frozen", False):
        import webview
        webview.create_window("Chatterbox Overlay", url, width=1000, height=700)
        webview.start()
        os._exit(0)
    else:
        print(f"  Dev mode — open {url} in a browser.")
        try:
            server_thread.join()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
