# Chatterbox Overlay

Free, local, unified chat overlay for YouTube and Twitch live streams — no API keys, tokens, or logins required. Paste a stream URL and go.

## How it works

- **YouTube**: scrapes the public `live_chat` page and polls YouTube's internal continuation endpoint (same data the embedded chat iframe uses), polling every 0.5 seconds while messages are arriving and easing off to every 2 seconds when chat is quiet.
- **Twitch**: connects anonymously to Twitch IRC over WebSocket (`justinfan` guest login) — Twitch officially allows this for read-only chat, so messages arrive the instant Twitch sends them (no polling).

Both platforms also surface non-text chat events — Twitch subs/resubs/gift subs/raids (`USERNOTICE`), YouTube memberships/Super Stickers/gift memberships — as a distinct event stream alongside regular chat messages.

The alert box also shows alerts Chatterbox makes from data it already has, still without a login: Super Chats and Bits, Twitch first-time chatters (Twitch's own "first message in this channel" flag), and optional milestones every N chat messages or N viewers across platforms. Milestones are off by default. A viewer milestone only fires on a new high, and the count at connect time is a starting point rather than an alert. Follower and YouTube subscriber alerts are not possible without a login.

With a channel address (`@handle` or a channel URL), Chatterbox checks the channel's mobile `/live` page every minute (reading only its first few KB), joins the chat when a stream starts, and waits for the next stream when it ends.

While the chat overlay or the stream info overlay is open, Chatterbox also reads live status, viewer count and title every 30 seconds: from the request YouTube's watch page uses to refresh "watching now", and from Twitch's public web API. Start time and category are read once per stream, and Twitch also gives the follower count. Neither needs a login. YouTube does not give a subscriber count this way.

Both normalize chat and events and send them over a local WebSocket to the control panel and the transparent OBS browser sources.

Chatterbox includes a plain default chat overlay and alert box. You can also import ZIP templates and standalone CSS files to control their appearance and layout.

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

- **Overview** is everything you need on stream day: connect Twitch (channel name or URL) and YouTube (`@handle`, channel URL, or live video URL or ID), watch incoming chat and events, and copy all three OBS URLs. A YouTube channel stays connected between streams. The panel remembers the last submitted source in the current browser.
- **Chat overlay** includes the default and imported templates, a preview that shows your live chat when it is coming in (sample messages otherwise), and message limits and timing.
- **Alerts** includes automatic silent samples, a manual sound test, duration and sound controls, a choice of which alert types to show, and chat and viewer milestones.
- **Stream info** chooses which platforms to show, whether to combine them into one, and which items to show: viewers, title, uptime, category, Twitch followers, messages and chatters this stream, messages per minute, and the latest Super Chat or Bits, member and raid. Each item has its own Copy URL, so it can be placed as a separate OBS source.
- **Filters** supports blocked words and usernames plus TXT import and export.

The live chat floats at the bottom right of every page; click the chat button to hide or show it. Changes apply to OBS as soon as you make them: checkboxes and template picks at once, typed values after a short pause. "Applied to OBS" appears in the top bar, and the template OBS is showing is marked **Live in OBS**. Chat overlay, Alerts and Stream info each have their OBS URL at the top of the page. Settings persist across app restarts.

## Custom templates

In **Chat overlay**, drag template ZIPs or standalone CSS files into the drop area or use **Browse files**. You can import multiple files at once. Use ZIP for templates that include HTML or other assets, and extract template collections before importing their individual ZIPs. You can also copy a template folder into `templates/`.

Three kinds of template work:

- **CSS-only themes**: `manifest.json` + `style.css`. The app supplies the page and the `.cs-row` markup.
- **OneComme (わんコメ) templates**: import the OneComme template `.zip` as it is. Its `../__origin/js/onesdk.js` is answered by Chatterbox's OneSDK shim, so it receives YouTube and Twitch chat from this app with no changes. No `manifest.json` is needed.
- **Fully custom pages**: your own `index.html`. Load `/overlay/chat/onesdk.js` and use the same `OneSDK` API.

The CSS-only markup and variables match the chat_skins OneComme templates, so a chat_skins `style.css` also works as a CSS-only theme. See [public/templates-bundled/THEME_AUTHORING.md](public/templates-bundled/THEME_AUTHORING.md) for the markup, the variables and what the OneSDK shim supports.

Use **Delete** below an imported template to remove it. If it is active in OBS, Chatterbox switches to **Default chat**.

### Alert templates

In **Alerts**, drop a standalone CSS file or a ZIP with `style.css` and any supporting assets. The CSS styles Chatterbox's alert box, including `.alert-card`, `.alert-icon`, `.alert-title`, `.alert-main`, and `.alert-sub`. Each `.alert-card` has `data-type` (for example `superchat`, `raid` or `viewerMilestone`) and `data-platform`, so a template can style alert types differently. A ZIP can include an optional `manifest.json` with a display name.

Selecting an imported template applies it to the existing OBS alert URL straight away. Deleting an active alert template switches to **Default alerts**.

## Using in OBS

1. Open **Chat overlay** and select a template.
2. Copy the **OBS browser source** URL at the top of the page (or from **Add to OBS** on **Overview**).
3. In OBS, add a **Browser Source** and paste the URL. Repeat with the **Alert box** URL if you want stream alerts, and the **Stream info** URL for a live viewer count.

The stream info overlay shows nothing while no connected platform is live. Its options are set on the **Stream info** page; to make one OBS source differ, add `?total=1`/`?total=0`, `?platform=youtube`/`?platform=twitch`, `?<item>=1`/`?<item>=0` (for example `?uptime=0`), or `?only=<item>` to show a single item. Item names: `viewers`, `title`, `uptime`, `category`, `followers`, `messages`, `chatters`, `perMinute`, `latestPaid`, `latestMember`, `latestRaid`. `?preview=1` shows sample numbers while nothing is live.

The chat URL follows the selected template as soon as you pick it. URLs for previously bundled styles open the default chat.

The default overlays use system fonts. Add `?fonts=1` to the chat URL to load the web font declared by an imported CSS template. Imported HTML and CSS can also load their own resources.

## Filtering (NG words / users)

The control panel's "Filters" tab — one blocked word or username per line. Matching messages are dropped server-side before they ever reach the overlay (substring match, case-insensitive). Settings are saved to `settings.json` next to the app and persist across restarts.

## Language support

Chat text is passed through as-is (UTF-8), so Chinese, English, and any mixed-language chat display correctly with no configuration.

## Notes / limitations

- This has to stay running locally (dev mode or the packaged .exe) while you stream — it's not a hosted service.
- YouTube relies on scraping a public page/endpoint; if YouTube changes its site structure, the adapter may need updating. Twitch viewer counts come from Twitch's unofficial public web API, which can also change.
- YouTube like counts are not available without loading the full watch page, so they are not shown.
