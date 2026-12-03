// Standalone alert-box overlay — a second OBS Browser Source alongside the
// chat overlay. Listens to the same event stream (Twitch subs/resubs/gift
// subs/raids, YouTube memberships/Super Stickers/gift memberships) that
// the chat overlay already renders inline, and pops each one as a toast.
const params = new URLSearchParams(location.search);
const isPreview = params.get('preview') === '1';
const isMuted = params.get('mute') === '1';
const stage = document.getElementById('alert-stage');

let cfg = {
  enabled: true,
  duration: 6000,
  sound: true,
  volume: 0.5,
  types: null, // null = all event types enabled
  theme: 'pill',
  layout: 'side',
  showIcon: true,
};

function applyTheme() {
  document.body.dataset.theme = cfg.theme || 'pill';
  document.body.dataset.alertLayout = cfg.layout || 'side';
  document.body.dataset.alertShowIcon = cfg.showIcon === false ? 'false' : 'true';
}

const queue = [];
const maxQueuedAlerts = 20;
let finishCurrentAlert;

const iconPaths = {
  'mdi:star': 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  'mdi:gift': 'M3 12h18V8H3zm2 0v9h14v-9M12 8v13m0-13H8a2.5 2.5 0 1 1 2.4-3.2zm0 0h4a2.5 2.5 0 1 0-2.4-3.2z',
  'mdi:rocket-launch': 'M10 16l-3-3c3-7 8-10 14-10 0 6-3 11-10 14zm-3-3H3l2-4 5-1m1 9v4l4-2 1-5m-10 2c-2 1-3 3-3 5 2 0 4-1 5-3m7-8h.01',
  'mdi:diamond-stone': 'M3 9l4-5h10l4 5-9 11zM3 9h18M9 9l3 11 3-11',
  'mdi:cash': 'M3 6h18v12H3zm12 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  'mdi:bell': 'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8m-8 12a2 2 0 0 0 4 0',
};

const PRESETS = {
  sub: { title: 'New Subscriber', glow: 'rgba(145, 70, 255, 0.55)', accent: '#c9a6ff', icon: 'mdi:star' },
  resub: { title: 'Resubscribed', glow: 'rgba(145, 70, 255, 0.55)', accent: '#c9a6ff', icon: 'mdi:star' },
  subgift: { title: 'Gift Sub', glow: 'rgba(255, 110, 180, 0.55)', accent: '#ffb0d8', icon: 'mdi:gift' },
  submysterygift: { title: 'Mystery Gift Subs', glow: 'rgba(255, 110, 180, 0.55)', accent: '#ffb0d8', icon: 'mdi:gift' },
  giftpaidupgrade: { title: 'Gift Upgraded', glow: 'rgba(255, 110, 180, 0.55)', accent: '#ffb0d8', icon: 'mdi:gift' },
  anongiftpaidupgrade: { title: 'Gift Upgraded', glow: 'rgba(255, 110, 180, 0.55)', accent: '#ffb0d8', icon: 'mdi:gift' },
  raid: { title: 'Raid!', glow: 'rgba(255, 170, 60, 0.55)', accent: '#ffd08a', icon: 'mdi:rocket-launch' },
  membership: { title: 'New Member', glow: 'rgba(90, 200, 255, 0.55)', accent: '#9fe3ff', icon: 'mdi:diamond-stone' },
  giftMembershipPurchase: { title: 'Gift Memberships', glow: 'rgba(90, 200, 255, 0.55)', accent: '#9fe3ff', icon: 'mdi:gift' },
  giftMembershipRedeemed: { title: 'Membership Redeemed', glow: 'rgba(90, 200, 255, 0.55)', accent: '#9fe3ff', icon: 'mdi:diamond-stone' },
  paidSticker: { title: 'Super Sticker', glow: 'rgba(255, 210, 60, 0.55)', accent: '#ffe79a', icon: 'mdi:cash' },
};

function presetFor(evt) {
  return PRESETS[evt.eventType] || { title: evt.eventType || 'Event', glow: 'rgba(150, 90, 255, 0.45)', accent: '#ffd56b', icon: 'mdi:bell' };
}

function mainLine(evt, preset) {
  const data = evt.data || {};
  switch (evt.eventType) {
    case 'sub':
      return `<span class="alert-author">${escapeHtml(evt.author)}</span> just subscribed!`;
    case 'resub': {
      const months = data.cumulativeMonths;
      return `<span class="alert-author">${escapeHtml(evt.author)}</span> resubscribed${months ? ` (${months} mo)` : ''}!`;
    }
    case 'subgift':
      return `<span class="alert-author">${escapeHtml(evt.author)}</span> gifted a sub to ${escapeHtml(data.recipient || 'someone')}!`;
    case 'submysterygift':
      return `<span class="alert-author">${escapeHtml(evt.author)}</span> gifted ${data.giftCount || ''} subs!`;
    case 'raid':
      return `<span class="alert-author">${escapeHtml(data.raidFromChannel || evt.author)}</span> raided with ${data.raidViewerCount || '?'} viewers!`;
    case 'membership':
      return `<span class="alert-author">${escapeHtml(evt.author)}</span> became a member!`;
    case 'paidSticker':
      return `<span class="alert-author">${escapeHtml(evt.author)}</span> sent a Super Sticker!`;
    default:
      return `<span class="alert-author">${escapeHtml(evt.author)}</span> ${escapeHtml(evt.systemMessage || '')}`;
  }
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let audioCtx = null;
function playSound() {
  if (!cfg.sound || isMuted || cfg.volume === 0) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = audioCtx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(cfg.volume ?? 0.5, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  } catch {
    // Audio unavailable (e.g. autoplay policy before any user gesture) — skip silently.
  }
}

function renderCard(evt) {
  const preset = presetFor(evt);
  const card = document.createElement('div');
  card.className = 'alert-card';
  card.style.setProperty('--alert-glow', preset.glow);
  card.style.setProperty('--alert-accent', preset.accent);

  const icon = document.createElement('div');
  icon.className = 'alert-icon';
  if (evt.data && evt.data.stickerUrl) {
    const img = document.createElement('img');
    img.src = evt.data.stickerUrl;
    img.className = 'alert-sticker';
    icon.appendChild(img);
  } else {
    const path = iconPaths[preset.icon] || iconPaths['mdi:bell'];
    icon.innerHTML = `<svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  }
  card.appendChild(icon);

  const body = document.createElement('div');
  body.className = 'alert-body';

  const title = document.createElement('div');
  title.className = 'alert-title';
  title.textContent = preset.title;
  body.appendChild(title);

  const main = document.createElement('div');
  main.className = 'alert-main';
  main.innerHTML = mainLine(evt, preset);
  body.appendChild(main);

  if (evt.message) {
    const sub = document.createElement('div');
    sub.className = 'alert-sub';
    sub.textContent = evt.message;
    body.appendChild(sub);
  } else if (evt.amount) {
    const sub = document.createElement('div');
    sub.className = 'alert-sub';
    sub.textContent = evt.amount;
    body.appendChild(sub);
  }

  card.appendChild(body);
  return card;
}

function showNext() {
  if (finishCurrentAlert || !queue.length) return;
  const { evt, silent } = queue.shift();
  const card = renderCard(evt);
  stage.appendChild(card);
  if (!silent) playSound();

  requestAnimationFrame(() => card.classList.add('show'));

  const duration = Math.max(1500, cfg.duration || 6000);
  let timer;
  finishCurrentAlert = () => {
    clearTimeout(timer);
    card.remove();
    finishCurrentAlert = undefined;
    showNext();
  };
  timer = setTimeout(() => {
    card.classList.remove('show');
    card.classList.add('hide');
    timer = setTimeout(finishCurrentAlert, 320);
  }, duration);
}

function enqueue(evt, silent = false) {
  if (!cfg.enabled) return false;
  if (Array.isArray(cfg.types) && !cfg.types.includes(evt.eventType)) return false;
  if (queue.length === maxQueuedAlerts) queue.shift();
  queue.push({ evt, silent });
  showNext();
  return true;
}

window.applyPreviewConfig = (alerts) => {
  cfg = { ...cfg, ...alerts };
  applyTheme();
};

if (isPreview) {
  window.previewAlertEvent = (evt, { silent = false } = {}) => {
    if (silent && finishCurrentAlert) return false;
    if (!silent) finishCurrentAlert?.();
    return enqueue(evt, silent);
  };
} else {
  connectReconnectingWs((data) => {
    if (data.type === 'event') enqueue(data.event);
    else if (data.type === 'settings') window.applyPreviewConfig(data.alerts);
  }, 2000, { path: '/ws?view=alerts' });
}
