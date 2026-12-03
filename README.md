# Chatterbox Overlay

Free, local, unified chat overlay for YouTube and Twitch live streams — no API keys, tokens, or logins required. Paste a stream URL and go.

## How it works

- **YouTube**: scrapes the public `live_chat` page and polls YouTube's internal continuation endpoint (same data the embedded chat iframe uses), honoring its low-latency "invalidation" hint to poll again almost immediately when new activity is pending.
- **Twitch**: connects anonymously to Twitch IRC over WebSocket (`justinfan` guest login) — Twitch officially allows this for read-only chat, so messages arrive the instant Twitch sends them (no polling).

Both platforms also surface non-text chat events — Twitch subs/resubs/gift subs/raids (`USERNOTICE`), YouTube memberships/Super Stickers/gift memberships — as a distinct event stream alongside regular chat messages.

Both normalize chat and events and send them over a local WebSocket to the control panel and the transparent OBS browser sources.

The overlay's look comes from a **template**. Four matching chat and alert styles ship built in (Soft Pop, Broadcast, Studio, and Arcade), and you can import your own chat template as a ZIP. Built-in chat styles also support scrolling (Danmaku-style) messages.

## Setup

```
python -m pip install -r scripts/requirements.txt
python scripts/app.py
```

Open [Chatterbox Overlay](http://localhost:4848/) once the server starts.

### Building a standalone .exe

```
python -m pip install pywebview pyinstaller
python -m PyInstaller chatterbox.spec
```

The packaged app (`dist/ChatterboxOverlay.exe`) opens its own native window via pywebview — no browser or console needed.

## Control panel

- **Overview** shows incoming chat and stream events, connection status, and both OBS URLs. Filter the feed by platform or clear the view locally.
- **Connections** accepts a Twitch channel name or URL and a YouTube live video URL or ID. The panel remembers the last submitted source in the current browser.
- **Chat overlay** includes built-in and imported templates, an automatic sample feed, stacked or scrolling chat, and message limits and timing.
- **Alerts** includes matching themes, automatic silent samples, a manual sound test, and duration and sound controls.
- **Filters** supports blocked words and usernames plus TXT import and export.

Use **Save settings** on each editor to apply its changes. Saved settings persist across app restarts.

## Custom templates

Import a ZIP from **Chat overlay**, or copy a folder into `templates/`. Three kinds of template work:

- **CSS-only themes**: `manifest.json` + `style.css`. The app supplies the page and the `.cs-row` markup.
- **OneComme (わんコメ) templates**: import the OneComme template `.zip` as it is. Its `../__origin/js/onesdk.js` is answered by Chatterbox's OneSDK shim, so it receives YouTube and Twitch chat from this app with no changes. No `manifest.json` is needed.
- **Fully custom pages**: your own `index.html`. Load `/overlay/chat/onesdk.js` and use the same `OneSDK` API.

The CSS-only markup and variables match the chat_skins OneComme templates, so a chat_skins `style.css` also works as a CSS-only theme. See [public/templates-bundled/THEME_AUTHORING.md](public/templates-bundled/THEME_AUTHORING.md) for the markup, the variables and what the OneSDK shim supports.

Imported templates can be deleted from the gallery at any time (except the one currently selected).

## Using in OBS

1. Open **Chat overlay**, select a template, and click **Save settings**.
2. In **Overview**, go to **Add to OBS** and copy the **Chat overlay** URL.
3. In OBS, add a **Browser Source** and paste the URL. Repeat with the **Alert box** URL if you want stream alerts.

The chat URL follows the selected template when you save it. Existing direct template URLs still open their specific templates.

Built-in overlays use local assets and system fonts by default. Add `?fonts=1` to the chat URL to load the web font declared by your chosen theme. Imported HTML and CSS can load their own resources.

## Filtering (NG words / users)

The control panel's "Filters" tab — one blocked word or username per line. Matching messages are dropped server-side before they ever reach the overlay (substring match, case-insensitive). Settings are saved to `settings.json` next to the app and persist across restarts.

## Language support

Chat text is passed through as-is (UTF-8), so Chinese, English, and any mixed-language chat display correctly with no configuration.

## Notes / limitations

- This has to stay running locally (dev mode or the packaged .exe) while you stream — it's not a hosted service.
- YouTube relies on scraping a public page/endpoint; if YouTube changes its site structure, the adapter may need updating.
