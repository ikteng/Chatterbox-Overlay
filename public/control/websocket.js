const feed = document.getElementById('live-feed');
const feedScroll = document.getElementById('feed-scroll');
const feedFilter = document.getElementById('feed-filter');
const feedEmpty = document.getElementById('feed-empty');
const clearFeed = document.getElementById('clear-feed');
const serverStatus = document.getElementById('server-status');
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const maxFeedEntries = 250;
const pendingEntries = [];
const pendingCounts = new Map();
let renderScheduled = false;
let feedVisible = true;

function rowIsFiltered(row) {
  return feedFilter.value !== 'all' && row.dataset.platform !== feedFilter.value;
}

function applyFeedFilter() {
  for (const row of feed.children) row.hidden = rowIsFiltered(row);
  updateFeedEmpty();
}

function updateFeedEmpty() {
  feedEmpty.hidden = Boolean(feed.querySelector('li:not([hidden])'));
  const filtered = feedFilter.value !== 'all';
  feedEmpty.querySelector('strong').textContent = filtered ? 'No activity for this platform' : 'Waiting for chat';
  feedEmpty.querySelector('p').textContent = filtered ? 'Choose All platforms to see the rest of the feed.' : 'Connect a stream to see messages here.';
  clearFeed.disabled = !feed.childElementCount;
}

function makeFeedRow(item, isEvent) {
  const row = document.createElement('li');
  row.dataset.platform = item.platform;
  row.hidden = rowIsFiltered(row);
  const platform = document.createElement('span');
  platform.className = 'service-icon ' + item.platform;
  platform.textContent = item.platform === 'youtube' ? 'YT' : item.platform === 'twitch' ? 'TW' : '—';
  platform.title = item.platform === 'youtube' ? 'YouTube' : item.platform === 'twitch' ? 'Twitch' : item.platform;
  const content = document.createElement('div');
  const author = document.createElement('strong');
  author.textContent = item.author || 'Unknown viewer';
  const message = document.createElement('p');
  if (isEvent) {
    const name = item.eventType?.replace(/([a-z])([A-Z])/g, '$1 $2');
    message.textContent = [...new Set([item.systemMessage || name, item.amount, item.message].filter(Boolean))].join(' · ') || 'Stream event';
  } else {
    if (item.amount) message.append(item.amount + ' · ');
    renderMessageParts(message, item);
  }
  const time = document.createElement('time');
  const date = new Date(item.timestamp || Date.now());
  time.dateTime = date.toISOString();
  time.textContent = timeFormat.format(date);
  content.append(author, message);
  row.append(platform, content, time);
  return row;
}

function renderActivity() {
  renderScheduled = false;
  for (const [platform, count] of pendingCounts) updateCount(platform, count);
  pendingCounts.clear();
  if (!feedVisible || !pendingEntries.length) return;

  const follow = feedScroll.scrollHeight - feedScroll.scrollTop - feedScroll.clientHeight < 30;
  const rows = document.createDocumentFragment();
  for (const [item, isEvent] of pendingEntries) rows.append(makeFeedRow(item, isEvent));
  pendingEntries.length = 0;
  feed.append(rows);
  while (feed.childElementCount > maxFeedEntries) feed.firstElementChild.remove();
  updateFeedEmpty();
  if (follow) feedScroll.scrollTop = feedScroll.scrollHeight;
}

function scheduleActivity() {
  if (renderScheduled || document.hidden) return;
  if (!pendingCounts.size && (!feedVisible || !pendingEntries.length)) return;
  renderScheduled = true;
  requestAnimationFrame(renderActivity);
}

function queueFeedEntry(item, isEvent) {
  if (pendingEntries.length === maxFeedEntries) pendingEntries.shift();
  pendingEntries.push([item, isEvent]);
  if (!feedVisible && !isEvent) setUnread(unread + 1);
  scheduleActivity();
}

// The live chat floats at the bottom right of every page. Closed, it only
// counts what arrived; rows are built once it is opened.
const dockPanel = document.getElementById('chat-dock-panel');
const dockToggle = document.getElementById('chat-dock-toggle');
const dockUnread = document.getElementById('chat-dock-unread');
const DOCK_KEY = 'chatterbox.chatDockOpen';
let unread = 0;

function setUnread(count) {
  unread = count;
  dockUnread.hidden = !count;
  dockUnread.textContent = count > 99 ? '99+' : String(count);
}

function setDockOpen(open) {
  feedVisible = open;
  dockPanel.hidden = !open;
  dockToggle.setAttribute('aria-expanded', String(open));
  const label = open ? 'Hide live chat' : 'Show live chat';
  dockToggle.title = label;
  dockToggle.querySelector('.sr-only').textContent = label;
  try { localStorage.setItem(DOCK_KEY, open ? '1' : '0'); } catch {}
  if (open) {
    setUnread(0);
    feedScroll.scrollTop = feedScroll.scrollHeight;
    scheduleActivity();
  }
}

dockToggle.addEventListener('click', () => setDockOpen(dockPanel.hidden));
document.getElementById('chat-dock-close').addEventListener('click', () => {
  setDockOpen(false);
  dockToggle.focus();
});
let dockStored = null;
try { dockStored = localStorage.getItem(DOCK_KEY); } catch {}
setDockOpen(dockStored !== '0');
document.addEventListener('visibilitychange', scheduleActivity);

feedFilter.addEventListener('change', () => {
  applyFeedFilter();
  feedScroll.scrollTop = feedScroll.scrollHeight;
});
clearFeed.addEventListener('click', () => {
  pendingEntries.length = 0;
  feed.replaceChildren();
  applyFeedFilter();
  feedFilter.focus();
});

function setServerStatus(status, text) {
  serverStatus.dataset.status = status;
  serverStatus.lastElementChild.textContent = text;
}

connectReconnectingWs((data) => {
  // Other parts of the panel (the chat preview) follow live activity too.
  if (data.type === 'chat' || data.type === 'event') {
    window.dispatchEvent(new CustomEvent('chatterbox-live', { detail: data }));
  }
  if (data.type === 'chat') {
    pendingCounts.set(data.message.platform, data.count);
    queueFeedEntry(data.message, false);
  } else if (data.type === 'event') {
    queueFeedEntry(data.event, true);
  } else if (data.type === 'status') {
    pendingCounts.delete(data.platform);
    updateSource(data.platform, data);
  } else if (data.type === 'sources') {
    pendingCounts.clear();
    for (const [platform, source] of Object.entries(data.sources)) updateSource(platform, source);
  }
}, 2000, {
  path: '/ws?view=control',
  onOpen: () => setServerStatus('connected', 'Local server online'),
  onClose: () => setServerStatus('reconnecting', 'Reconnecting to local server'),
});
