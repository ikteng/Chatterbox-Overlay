// Built-in renderer for CSS-only themes (manifest.json + style.css).
//
// It is an ordinary OneSDK client (see onesdk.js) and builds the same
// `.cs-list > .cs-row` DOM as the chat_skins OneComme templates, so a
// chat_skins-style style.css works here unchanged. Chatterbox adds two
// optional elements themes may style: `.cs-service` (platform icon) and
// `.cs-time` (both inside .cs-name).
//
//   .cs-list > .cs-row[data-service|owner|moderator|member|paid|join|gift|new|alt]
//     > .cs-avatar > img
//     > .cs-block > .cs-name > .cs-service, .cs-name-text, img.cs-badge, .cs-time
//                 > .cs-amount       (Super Chat / Bits amount)
//                 > .cs-join-text    (membership / sub / gift summary)
//                 > .cs-text         (comment HTML, emotes as <img>)
//
// Display modes (overlay setting "displayMode"):
//   "stacked" (default) — rows stack bottom-up.
//   "scroll"            — rows fly right-to-left across lanes (danmaku).
(function () {
  'use strict';

  var list = document.getElementById('cs-list');
  var seq = 0;
  var displayMode = 'stacked';
  var maxRows = 20;
  var timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

  var SPEED_PX_PER_SEC = 160;
  var laneHeight = 0;
  var laneFreeAt = [];

  function applyStyle(el, style) {
    Object.keys(style || {}).forEach(function (k) { el.style.setProperty(k, style[k]); });
  }

  function render(comment) {
    var d = comment.data || {};
    var row = document.createElement('div');
    row.className = 'cs-row';
    row.dataset.id = d.id;
    row.dataset.service = comment.service || '';
    row.dataset.owner = !!d.isOwner;
    row.dataset.moderator = !!d.isModerator;
    row.dataset.member = !!d.isMember;
    row.dataset.paid = !!d.paidText;
    row.dataset.join = !!d.membership;
    row.dataset.gift = !!d.hasGift;
    row.dataset.new = !!d.isFirstTime;
    row.dataset.alt = (seq++ % 2 === 1);
    if (d.eventType) row.dataset.event = d.eventType;
    if (d.color) row.style.setProperty('--cs-author-color', d.color);
    applyStyle(row, OneSDK.getCommentStyle(comment));

    var avatar = document.createElement('div');
    avatar.className = 'cs-avatar';
    if (d.profileImage) {
      var img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = d.profileImage;
      avatar.appendChild(img);
    }
    row.appendChild(avatar);

    var block = document.createElement('div');
    block.className = 'cs-block';

    var name = document.createElement('div');
    name.className = 'cs-name';
    var service = document.createElement('span');
    service.className = 'cs-service';
    service.title = comment.service || '';
    service.innerHTML = (typeof PLATFORM_ICONS !== 'undefined' && PLATFORM_ICONS[comment.service]) || '';
    name.appendChild(service);
    var nameText = document.createElement('span');
    nameText.className = 'cs-name-text';
    nameText.textContent = d.displayName || d.name || '';
    name.appendChild(nameText);
    (d.badges || []).forEach(function (b) {
      var bi = document.createElement('img');
      bi.className = 'cs-badge';
      bi.src = b.url;
      bi.alt = bi.title = b.label || '';
      name.appendChild(bi);
    });
    var time = document.createElement('span');
    time.className = 'cs-time';
    time.textContent = timeFormat.format(d.timestamp || Date.now());
    name.appendChild(time);
    block.appendChild(name);

    if (d.paidText) {
      var paid = document.createElement('div');
      paid.className = 'cs-amount';
      paid.textContent = d.paidText;
      block.appendChild(paid);
    }
    if (d.membership) {
      var join = document.createElement('div');
      join.className = 'cs-join-text';
      join.textContent = [d.membership.sub, d.membership.primary].filter(Boolean).join(' ');
      block.appendChild(join);
    }
    if (d.comment) {
      var text = document.createElement('div');
      text.className = 'cs-text';
      text.innerHTML = d.comment; // built by onesdk.js from escaped text + emote <img>s
      block.appendChild(text);
    }
    row.appendChild(block);
    return row;
  }

  // ---- stacked mode: diff the list so enter animations only run once ----
  function fadeOut(el) {
    if (el.classList.contains('fade-out')) return;
    el.classList.add('fade-out');
    setTimeout(function () { el.remove(); }, 650);
  }

  function syncStacked(comments) {
    var keep = {};
    comments.forEach(function (c) { keep[c.data.id] = true; });
    var have = {};
    Array.prototype.forEach.call(list.children, function (el) { have[el.dataset.id] = true; });
    var added = comments.filter(function (c) { return !have[c.data.id]; });
    // Rows pushed out by new ones (max count) drop instantly; rows that
    // expired on their own (lifetime) fade out.
    var instant = added.length;
    Array.prototype.slice.call(list.children).forEach(function (el) {
      if (keep[el.dataset.id] || el.classList.contains('fade-out')) return;
      if (instant > 0) { instant--; el.remove(); } else fadeOut(el);
    });
    added.forEach(function (c) { list.appendChild(render(c)); });
  }

  // ---- scroll mode: each new comment launches once, removals are ignored ----
  var launched = new Set();
  var scrollingRows = new Map();

  function removeScrollingRow(row) {
    var animation = scrollingRows.get(row);
    animation.onfinish = null;
    animation.cancel();
    scrollingRows.delete(row);
    row.remove();
  }

  function limitScrollingRows(limit) {
    while (scrollingRows.size > limit) removeScrollingRow(scrollingRows.keys().next().value);
  }

  function pickLane(durationMs) {
    var lanes = Math.max(1, Math.floor(window.innerHeight / laneHeight));
    var now = performance.now();
    for (var i = 0; i < lanes; i++) {
      if (!laneFreeAt[i] || laneFreeAt[i] <= now) {
        // Stagger reuse so a new bullet doesn't catch up to the one ahead.
        laneFreeAt[i] = now + durationMs * 0.6;
        return i;
      }
    }
    return Math.floor(Math.random() * lanes);
  }

  function launch(row) {
    limitScrollingRows(maxRows - 1);
    list.appendChild(row);
    if (!laneHeight) laneHeight = Math.max(28, row.offsetHeight + 6);
    var travel = window.innerWidth + row.offsetWidth;
    var durationMs = (travel / SPEED_PX_PER_SEC) * 1000;
    row.style.top = (pickLane(durationMs) * laneHeight) + 'px';
    var animation = row.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-' + travel + 'px)' }],
      { duration: durationMs, fill: 'forwards' }
    );
    scrollingRows.set(row, animation);
    animation.onfinish = function () { removeScrollingRow(row); };
  }

  function syncScroll(comments) {
    var current = new Set();
    comments.forEach(function (c) {
      var id = c.data.id;
      if (!launched.has(id) && !current.has(id)) launch(render(c));
      current.add(id);
    });
    launched = current;
  }

  var lastComments = [];

  function onComments(comments) {
    lastComments = comments;
    if (displayMode === 'scroll') syncScroll(comments);
    else syncStacked(comments);
  }

  function onConfig(cfg) {
    maxRows = Math.min(100, Math.max(1, Math.floor(cfg.max) || 20));
    limitScrollingRows(maxRows);
    var next = cfg.displayMode === 'scroll' ? 'scroll' : 'stacked';
    if (next !== displayMode) {
      limitScrollingRows(0);
      // Rows on screen were laid out for the old mode; start fresh.
      list.innerHTML = '';
      laneFreeAt.length = 0;
      laneHeight = 0;
      // Treat what's already buffered as seen so it doesn't all fly at once
      // in scroll mode; stacked mode re-renders the buffer on the next sync.
      launched = new Set(lastComments.map(function (c) { return c.data.id; }));
      if (next === 'stacked') syncStacked(lastComments);
    }
    displayMode = next;
    document.body.classList.toggle('display-scroll', displayMode === 'scroll');
    // A multi-line name-on-top row doesn't make sense as a scrolling bullet.
    document.body.classList.toggle('name-on-top', !!cfg.nameOnTop && displayMode !== 'scroll');
  }

  OneSDK.setup({ commentLimit: 100 });
  OneSDK.subscribe({ action: 'config', callback: onConfig });
  OneSDK.subscribe({ action: 'comments', callback: onComments });
  OneSDK.connect();
})();
