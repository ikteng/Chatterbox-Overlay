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
}

let initialSettings;

function watchPanel(element, onVisibility) {
  const panel = element.closest('.tab-panel');
  const update = () => onVisibility(!panel.hidden);
  panel.addEventListener('panel-visibility', update);
  update();
}

function wireSettingsForm(form, note, read, apply) {
  const button = form.querySelector('.btn-save');
  button.type = 'submit';
  let loaded = false;
  let loading = false;
  let saving = false;
  let revision = 0;

  function changed() {
    if (!loaded) return;
    revision++;
    setNote(note, 'Unsaved changes');
  }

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
      button.disabled = false;
    } catch (error) {
      setNote(note, error.message, true);
    } finally {
      loading = false;
    }
  });

  form.addEventListener('input', changed);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!loaded || saving) return;
    const savingRevision = revision;
    saving = true;
    button.disabled = true;
    setNote(note, 'Saving…');
    try {
      const saved = await postJson('/api/settings', read());
      form.dispatchEvent(new CustomEvent('settings-saved', { detail: saved }));
      setNote(note, revision === savingRevision ? 'Saved.' : 'Unsaved changes');
    } catch (error) {
      setNote(note, error.message, true);
    } finally {
      saving = false;
      button.disabled = false;
    }
  });
  return changed;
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

const builtInStyles = [
  { id: 'pill', name: 'Soft Pop', description: 'Rounded pastel cards' },
  { id: 'minimal', name: 'Broadcast', description: 'Compact, text-first' },
  { id: 'card', name: 'Studio', description: 'Dark cards with color accents' },
  { id: 'neon', name: 'Arcade', description: 'High-contrast retro styling' },
];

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

function renderThemeGallery(container, items, selected, select, buildTools) {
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
    if (item.description) {
      button.dataset.style = item.id;
      const swatch = document.createElement('span');
      swatch.className = 'theme-swatch';
      swatch.setAttribute('aria-hidden', 'true');
      const description = document.createElement('small');
      description.textContent = item.description;
      button.prepend(swatch);
      button.append(description);
    }
    button.setAttribute('aria-pressed', String(item.id === selected));
    button.addEventListener('click', () => select(item));
    card.append(button);
    if (buildTools) card.append(buildTools(item));
    container.append(card);
  }
}

wireOverlayLink('btn-copy-link', 'overlay-link', '/overlay/chat/index.html');
wireOverlayLink('btn-copy-alert-link', 'alert-link', '/overlay/alerts/index.html');
