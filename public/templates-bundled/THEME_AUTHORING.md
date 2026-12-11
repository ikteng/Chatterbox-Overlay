# Chat overlay themes

Chatterbox runs two kinds of theme:

1. **CSS-only themes**: `manifest.json` + `style.css`. The app supplies
   the page, the live chat connection and the markup. You only write CSS.
2. **OneComme (わんコメ) templates**: a folder with its own `index.html`
   that loads `../__origin/js/onesdk.js`. Import the OneComme `.zip` as
   it is and it runs unmodified (see [OneComme templates](#onecomme-templates)).

Both use the same `.cs-*` markup and `--cs-*` variables as the chat_skins
OneComme templates. A chat_skins `style.css` therefore also works as a
CSS-only theme: add a `manifest.json` next to it.

## CSS-only themes

A ready-to-copy starting point is in [`starter-theme/`](./starter-theme/).
Copy it, rename it, zip it and import it from **Chat overlay**.

```
your-theme/
  manifest.json
  style.css
```

The files can sit at the zip root or inside one top-level folder.

### manifest.json

```json
{
  "id": "my-theme",
  "name": "My Theme",
  "icon": "mdi:monitor-screenshot",
  "font": "Quicksand:wght@500;700"
}
```

- `id`: optional. A slug is generated from `name` if you leave it out.
- `name`: required. Shown in the theme gallery.
- `icon`: optional [Iconify](https://icon-sets.iconify.design/) name.
- `font`: optional Google Fonts family spec (the part after `family=` in
  a `fonts.googleapis.com/css2?family=` URL). The app loads it when the chat URL includes `fonts=1`.
  You can also use `@import` in `style.css`.
- `version`: used only by bundled themes. When the bundled version goes
  up, the installed copy is replaced and the old one is moved to
  `templates/__backup__/`.

### The markup your CSS targets

```html
<div class="cs-list">
  <div class="cs-row"
       data-service="youtube|twitch"
       data-owner="true|false" data-moderator="…" data-member="…"
       data-paid="…"   <!-- Super Chat / Bits -->
       data-join="…"   <!-- membership, sub, resub, gift redeemed -->
       data-gift="…"   <!-- gifted memberships / subs -->
       data-new="…"    <!-- first-time chatter -->
       data-alt="…"    <!-- every other normal row, for alternating colors -->
       data-event="resub"  <!-- only on events: the raw event type -->
       style="--cs-author-color:#ff9ac1; --lcv-background-color:…; --lcv-text-color:…">
    <div class="cs-avatar"><img></div>
    <div class="cs-block">
      <div class="cs-name">
        <span class="cs-service"><svg/></span>   <!-- Chatterbox only -->
        <span class="cs-name-text">SomeUser</span>
        <img class="cs-badge">
        <span class="cs-time">3:45 PM</span>       <!-- Chatterbox only -->
      </div>
      <div class="cs-amount">$5.00</div>           <!-- paid rows only -->
      <div class="cs-join-text">…subscribed…</div> <!-- join/gift rows only -->
      <div class="cs-text">message, emotes as <img></div>
    </div>
  </div>
</div>
```

### Variables

You can usually restyle a theme from `:root` alone. Every variable has a
default in the app's `base.css`, so set only the ones you need. The main
ones:

| Area | Variables |
| --- | --- |
| Text | `--cs-font`, `--cs-font-size`, `--cs-line-height`, `--cs-text-color`, `--cs-text-shadow`, `--cs-max-lines`, `--cs-emoji-size` |
| Name | `--cs-name-font`, `--cs-name-size`, `--cs-name-weight`, `--cs-name-color`, `--cs-name-shadow`, `--cs-name-prefix`, `--cs-name-suffix`, `--cs-name-max-width` |
| Row | `--cs-bg` (or `--cs-row-color`), `--cs-border`, `--cs-radius`, `--cs-shadow`, `--cs-padding`, `--cs-gap`, `--cs-backdrop`, `--cs-max-width`, `--cs-row-align`, `--cs-layout` |
| List | `--cs-list-padding`, `--cs-safe-top/right/bottom/left` |
| Colors | `--cs-main-color`, `--cs-sub-color`, `--cs-member-color`, `--cs-mod-color`, `--cs-owner-color`, `--cs-paid-color`, `--cs-join-color`, each with optional `-glow` and `-tint` variants |
| Role rows | `--cs-member-bg/-border`, `--cs-mod-bg/-border`, `--cs-owner-bg/-border` |
| Paid rows | `--cs-paid-body-bg`, `--cs-paid-border`, `--cs-paid-radius`, `--cs-paid-shadow`, `--cs-paid-name-color`, `--cs-paid-amount-color`, `--cs-paid-text-color`, `--cs-amount-font`, `--cs-amount-size` |
| Join rows | `--cs-join-bg`, `--cs-join-border`, `--cs-join-name-color`, `--cs-join-text-color` |
| Optional parts | `--cs-avatar-display/-size/-radius`, `--cs-badge-display/-size`, `--cs-time-display`, `--cs-service-display/-size/-padding/-radius/-bg/-fg`, `--cs-youtube-color`, `--cs-twitch-color`, `--cs-sticker-size` |
| Animation | `--cs-enter-animation`, `--cs-member-animation`, `--cs-mod-animation`, `--cs-owner-animation`, `--cs-paid-animation`, `--cs-join-animation`, `--cs-exit-animation` |

**Per-row values.** On every row, `--cs-accent`, `--cs-accent-glow` and
`--cs-accent-tint` are set to that row's color: the chatter's own color,
or the member, mod, owner, paid or join color for those rows. If
`--cs-main-color` and `--cs-name-color` are unset, normal rows use
`--cs-author-color` (the chatter's own name color).

### Layout

The renderer stacks new rows beneath earlier messages and applies lifetime fade-out (`.cs-row.fade-out`).
Templates can use CSS to lay out each row, including the username and message.

## OneComme templates

Import the template's ZIP from **Chat overlay**. A OneComme ZIP
usually wraps everything in one folder, for example
`chatskin-neon_cyber/index.html`. OneComme templates have no
`manifest.json`, so one is generated from the folder name. You can also
copy the folder straight into `templates/`.

The template's `<script src="../__origin/js/onesdk.js">` is served by
Chatterbox's OneSDK shim, which feeds it YouTube and Twitch chat from this
app. Supported: `OneSDK.setup`, `ready`, `connect`, `subscribe` for
`comments`, `config`, `deleted` and `meta`, `getCommentStyle`,
`usePermission`, `PERM` and `sortByTimestamp`. Comments use OneComme's shape (`service`,
`data.name`, `data.comment` as HTML, `data.profileImage`, `data.badges`,
`data.isOwner`/`isModerator`/`isMember`/`isFirstTime`, `data.paidText`,
`data.membership`, `data.hasGift`, `data.colors`). Chatterbox also
attaches the original message as `comment.chatterbox`.

`comment.meta` counts this viewer since the platform was connected:
`no` (the comment's number in the stream), `tc` (how many comments this
viewer has sent) and `interval` (ms since their previous comment, `0` for
the first). Subscribing to `meta` gives stream info per platform, refreshed
every 30 seconds while an overlay is open:
`{ youtube: { live, viewers, title }, twitch: { live, viewers, title } }`.
These names follow Chatterbox, not necessarily OneComme's own `meta` event.

### Stream info for other overlays

Any page can open `ws://localhost:4848/ws?view=meta` to receive only
`{ "type": "meta", "platform": "youtube", "meta": { "live": true, "viewers": 5851, "title": "…" } }`
messages. `meta` is `null` when that platform is disconnected. Stream info
is fetched only while such a page or the chat overlay is open.

The shim does not provide any other `__origin/` file that OneComme ships
(its bundled Vue build, preset CSS and so on). A template that depends on
those shows a warning on import. Copy the missing files into the template
folder and point the template's `<script>`/`<link>` tags at the copies.
