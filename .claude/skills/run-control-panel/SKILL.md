---
description: Launch the Chatterbox Overlay control panel and visually verify it with headless Chromium (Playwright). Use whenever a control-panel UI change (public/control/**) needs to be confirmed as actually rendering correctly, not just reasoned about from CSS.
---

# Running and visually verifying the control panel

This project serves a vanilla HTML/CSS/JS app with no build step — edits
under `public/control/` are reflected immediately by the running server.
There is no `chromium-cli` in this environment, so this skill uses a small
local Playwright driver instead.

## 1. Start the server (if not already running)

```bash
# From the repository root:
python scripts/app.py &
timeout 30 bash -c 'until curl -sf http://localhost:4848/control/control.html >/dev/null; do sleep 1; done'
```

- The default port is **4848**. Set `PORT` before launch to use a separate
  instance for testing.
- Open `http://localhost:4848/` to reach the control panel.
- Stop the server you started when the check is finished.

## 2. Playwright driver

No `chromium-cli` is available. Instead, use an isolated npm project (a bare
`npx playwright install` with no local project silently no-ops):

```bash
mkdir -p /tmp/pw-driver && cd /tmp/pw-driver   # or any scratch dir
npm init -y >/dev/null
npm install playwright >/dev/null
npx playwright install chromium   # only needed once; binaries cache under
                                   # ~/AppData/Local/ms-playwright/ (Windows)
```

Driver script template (`check.js`) — navigates, switches to a tab via JS
`click()` (a real mouse click can fail if the nav sidebar scrolls the button
out of the viewport), inspects computed layout, and screenshots:

```js
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
  await page.goto('http://localhost:4848/#overlay');
  await page.frameLocator('#preview-frame').locator('.cs-row').first().waitFor();

  await page.screenshot({ path: 'out.png' });
  await browser.close();
})();
```

Run with `node check.js` and inspect `out.png` for blank or clipped content.
At narrow widths, use **Toggle navigation** to open the sidebar before
testing its links. For a scrollable element, use `page.evaluate` to compare
its `scrollHeight` with its `clientHeight`.
