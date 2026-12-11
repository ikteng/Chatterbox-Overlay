const platformCards = new Map();
const statusLabels = {
  connected: 'Connected',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  waiting: 'Waiting for stream',
  error: 'Needs attention',
  stopped: 'Disconnected',
};

for (const card of document.querySelectorAll('.platform-card')) {
  const platform = card.dataset.platform;
  const input = card.querySelector('[data-url]');
  const connect = card.querySelector('.btn-connect');
  const stop = card.querySelector('.btn-stop');
  const source = {
    card, input, connect, stop,
    detail: card.querySelector('.status-text'),
    error: card.querySelector('.source-error'),
    badge: card.querySelector('.count-badge'),
    summary: document.querySelector('[data-source-summary="' + platform + '"]'),
    status: 'stopped',
    active: false,
    pendingAction: '',
  };
  platformCards.set(platform, source);

  const storageKey = 'chatterbox-source-' + platform;
  try {
    input.value = localStorage.getItem(storageKey) || '';
  } catch {
    // Connecting works when storage is unavailable.
  }

  card.addEventListener('submit', async (event) => {
    event.preventDefault();
    const url = input.value.trim();
    if (!url || source.pendingAction) return;
    source.pendingAction = 'Connecting…';
    setSourceError(source, '');
    renderSourceButtons(source);
    try {
      await postJson('/api/connect', { platform, url });
      try { localStorage.setItem(storageKey, url); } catch { /* optional preference */ }
    } catch (error) {
      setSourceError(source, error.message);
    } finally {
      source.pendingAction = '';
      renderSourceButtons(source);
    }
  });

  stop.addEventListener('click', async () => {
    source.pendingAction = 'Disconnecting…';
    setSourceError(source, '');
    renderSourceButtons(source);
    try {
      await postJson('/api/disconnect', { platform });
      updateSource(platform, { status: 'stopped', text: 'Disconnected', active: false, count: 0 });
    } catch (error) {
      setSourceError(source, error.message);
    } finally {
      source.pendingAction = '';
      renderSourceButtons(source);
    }
  });
}

function setSourceError(source, message) {
  source.error.hidden = !message;
  source.error.textContent = message;
}

function renderSourceButtons(source) {
  source.connect.disabled = Boolean(source.pendingAction) || ['connecting', 'reconnecting'].includes(source.status);
  source.stop.disabled = Boolean(source.pendingAction) || !source.active;
  source.connect.textContent = source.pendingAction === 'Connecting…' ? source.pendingAction : ['connected', 'waiting'].includes(source.status) ? 'Reconnect' : 'Connect';
  source.stop.querySelector('.btn-label').textContent = source.pendingAction === 'Disconnecting…' ? source.pendingAction : 'Disconnect';
}

function updateSource(platform, { status, text, active, count }) {
  const source = platformCards.get(platform);
  if (!source) return;
  source.status = status;
  source.active = active ?? status !== 'stopped';
  source.card.dataset.status = status;
  source.detail.textContent = text || statusLabels[status] || status;
  source.summary.dataset.status = status;
  source.summary.querySelector('.source-state span:last-child').textContent = statusLabels[status] || status;
  if (count !== undefined) updateCount(platform, count);
  renderSourceButtons(source);
  const connected = Array.from(platformCards.values()).filter(item => item.status === 'connected').length;
  document.getElementById('source-summary').textContent = connected + ' of ' + platformCards.size + ' connected';
}

function updateCount(platform, count) {
  const source = platformCards.get(platform);
  if (source) source.badge.textContent = count + (count === 1 ? ' message' : ' messages');
}
