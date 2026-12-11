async function requestJson(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error || 'Could not complete the request. Check that Chatterbox is running.');
  }
  return data;
}

function postJson(path, body) {
  return requestJson(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function setNote(note, message, isError = false) {
  note.textContent = message;
  note.dataset.error = String(isError);
  if (note.id !== 'apply-status') return;
  // The top-bar status fades out after a success; errors stay until fixed.
  clearTimeout(note.fadeTimer);
  note.dataset.visible = String(Boolean(message));
  if (message && !isError && !message.endsWith('…')) {
    note.fadeTimer = setTimeout(() => { note.dataset.visible = 'false'; }, 2500);
  }
}

let initialSettings;

function watchPanel(element, onVisibility) {
  const panel = element.closest('.tab-panel');
  const update = () => onVisibility(!panel.hidden);
  panel.addEventListener('panel-visibility', update);
  update();
}

// Settings apply as soon as they change: checkboxes and template picks at
// once, typing after a short pause. `note` shows the outcome.
function wireSettingsForm(form, note, read, apply) {
  const TYPING_DELAY = 500;
  let loaded = false;
  let loading = false;
  let saving = false;
  let queued = false;
  let timer;

  function setSaving(value) {
    saving = value;
    form.dataset.saving = String(value);
  }

  function changed(event) {
    if (!loaded) return;
    clearTimeout(timer);
    const target = event?.target;
    const typing = target && (target.tagName === 'TEXTAREA' || ['text', 'number', 'range'].includes(target.type));
    setNote(note, 'Applying…');
    timer = setTimeout(save, typing ? TYPING_DELAY : 0);
  }

  async function save() {
    timer = undefined;
    if (saving) {
      queued = true;
      return;
    }
    if (!form.checkValidity()) {
      const field = form.querySelector(':invalid');
      setNote(note, (field?.labels?.[0]?.textContent.trim() || 'A field') + ': ' + field?.validationMessage, true);
      return;
    }
    setSaving(true);
    try {
      const saved = await postJson('/api/settings', read());
      form.dispatchEvent(new CustomEvent('settings-saved', { detail: saved }));
      if (!queued && timer === undefined) setNote(note, form.dataset.appliedText || 'Applied to OBS');
    } catch (error) {
      setNote(note, error.message, true);
    } finally {
      setSaving(false);
      if (queued) {
        queued = false;
        save();
      }
    }
  }

  // A change still waiting for its pause is sent if the window closes.
  window.addEventListener('pagehide', () => {
    if (timer === undefined || !loaded) return;
    clearTimeout(timer);
    navigator.sendBeacon('/api/settings', new Blob([JSON.stringify(read())], { type: 'application/json' }));
  });

  watchPanel(form, async (visible) => {
    if (!visible || loaded || loading) return;
    loading = true;
    try {
      initialSettings ??= requestJson('/api/settings').catch((error) => {
        initialSettings = undefined;
        throw error;
      });
      await apply(await initialSettings);
      loaded = true;
    } catch (error) {
      setNote(note, error.message, true);
    } finally {
      loading = false;
    }
  });

  form.addEventListener('input', changed);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(timer);
    save();
  });
  return () => changed();
}

function wireOverlayLink(buttonId, linkId, path) {
  const button = document.getElementById(buttonId);
  const link = document.getElementById(linkId);
  const label = button.querySelector('.btn-label');
  const url = new URL(path, location.origin).href;
  link.href = url;
  link.textContent = url;
  link.title = url;
  let reset;
  button.addEventListener('click', async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(url);
      label.textContent = 'Copied!';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(link);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      label.textContent = 'Press Ctrl+C';
    }
    reset = setTimeout(() => { label.textContent = 'Copy URL'; }, 2400);
  });
}

function createPreviewPlayback(button, play, interval) {
  let timer;
  let paused = false;
  let available = false;

  function sync() {
    if (!available || paused || document.hidden) {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    } else if (timer === undefined) {
      play();
      timer = setInterval(play, interval);
    }
  }

  button.addEventListener('click', () => {
    paused = !paused;
    button.textContent = paused ? 'Resume samples' : 'Pause samples';
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  return (ready) => {
    available = ready;
    button.disabled = !ready;
    sync();
  };
}

function renderThemeGallery(container, items, selected, select, buildTools, liveId) {
  container.replaceChildren();
  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'theme-card';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-card-btn';
    const title = document.createElement('strong');
    title.textContent = item.name;
    button.append(title);
    if (item.id === liveId) {
      const live = document.createElement('span');
      live.className = 'theme-live';
      live.textContent = 'Live in OBS';
      button.append(live);
    }
    button.setAttribute('aria-pressed', String(item.id === selected));
    button.addEventListener('click', () => select(item));
    card.append(button);
    const tools = buildTools(item);
    if (tools) card.append(tools);
    container.append(card);
  }
}

wireOverlayLink('btn-copy-link', 'overlay-link', '/overlay/chat/index.html');
wireOverlayLink('btn-copy-alert-link', 'alert-link', '/overlay/alerts/index.html');
wireOverlayLink('btn-copy-stats-link', 'stats-link', '/overlay/stats/index.html');
wireOverlayLink('btn-copy-overlay-page', 'overlay-page-link', '/overlay/chat/index.html');
wireOverlayLink('btn-copy-alert-page', 'alert-page-link', '/overlay/alerts/index.html');
wireOverlayLink('btn-copy-stats-page', 'stats-page-link', '/overlay/stats/index.html');
