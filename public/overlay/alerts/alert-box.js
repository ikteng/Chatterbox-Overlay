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
  templateId: 'default',
};

const templateStyle = document.createElement('link');
templateStyle.rel = 'stylesheet';

function applyTemplate() {
  if (!cfg.templateId || cfg.templateId === 'default') {
    templateStyle.remove();
    return;
  }
  const path = '/templates/__alerts__/' + encodeURIComponent(cfg.templateId) + '/style.css';
  if (templateStyle.getAttribute('href') !== path) templateStyle.href = path;
  if (!templateStyle.isConnected) document.head.append(templateStyle);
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
  'mdi:chat': 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-3.3A8.5 8.5 0 1 1 21 11.5zM8 12h.01m4 0h.01m4 0h.01',
  'mdi:eye': 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};

const PRESETS = {
  sub: { title: 'New Subscriber', icon: 'mdi:star' },
  resub: { title: 'Resubscribed', icon: 'mdi:star' },
  subgift: { title: 'Gift Sub', icon: 'mdi:gift' },
  submysterygift: { title: 'Mystery Gift Subs', icon: 'mdi:gift' },
  giftpaidupgrade: { title: 'Gift Upgraded', icon: 'mdi:gift' },
  anongiftpaidupgrade: { title: 'Gift Upgraded', icon: 'mdi:gift' },
  raid: { title: 'Raid!', icon: 'mdi:rocket-launch' },
  membership: { title: 'New Member', icon: 'mdi:diamond-stone' },
  giftMembershipPurchase: { title: 'Gift Memberships', icon: 'mdi:gift' },
  giftMembershipRedeemed: { title: 'Membership Redeemed', icon: 'mdi:diamond-stone' },
  paidSticker: { title: 'Super Sticker', icon: 'mdi:cash' },
  superchat: { title: 'Super Chat', icon: 'mdi:cash' },
  cheer: { title: 'Cheer', icon: 'mdi:diamond-stone' },
  firstChatter: { title: 'First-time Chatter', icon: 'mdi:chat' },
  chatMilestone: { title: 'Chat Milestone', icon: 'mdi:chat' },
  viewerMilestone: { title: 'Viewer Milestone', icon: 'mdi:eye' },
};
const countFormat = new Intl.NumberFormat();

function presetFor(evt) {
  return PRESETS[evt.eventType] || { title: evt.eventType || 'Event', icon: 'mdi:bell' };
}

function mainLine(evt) {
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
    case 'superchat':
      return `<span class="alert-author">${escapeHtml(evt.author)}</span> sent ${escapeHtml(evt.amount || 'a Super Chat')}!`;
    case 'cheer':
      return `<span class="alert-author">${escapeHtml(evt.author)}</span> cheered ${escapeHtml(evt.amount || 'Bits')}!`;
    case 'firstChatter':
      return `Say hi to <span class="alert-author">${escapeHtml(evt.author)}</span>!`;
    case 'chatMilestone':
      return `<span class="alert-count">${countFormat.format(data.count || 0)}</span> messages this stream!`;
    case 'viewerMilestone':
      return `<span class="alert-count">${countFormat.format(data.count || 0)}</span> watching!`;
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
  card.dataset.type = evt.eventType || '';
  card.dataset.platform = evt.platform || '';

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
  main.innerHTML = mainLine(evt);
  body.appendChild(main);

  if (evt.message) {
    const sub = document.createElement('div');
    sub.className = 'alert-sub';
    sub.textContent = evt.message;
    body.appendChild(sub);
  } else if (evt.amount && evt.eventType !== 'superchat' && evt.eventType !== 'cheer') {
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
  applyTemplate();
};

if (isPreview) {
  window.previewAlertEvent = (evt, { silent = false } = {}) => {
    if (silent && finishCurrentAlert) return false;
    if (!silent) finishCurrentAlert?.();
    return enqueue(evt, silent);
  };
} else {
  connectReconnectingWs((data) => {
    if (data.type === 'event' || data.type === 'alert') enqueue(data.event);
    else if (data.type === 'settings') window.applyPreviewConfig(data.alerts);
  }, 2000, { path: '/ws?view=alerts' });
}
