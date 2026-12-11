// Stream info overlay, fed by /ws?view=meta.
//
// Items (each switched on the control panel's Stream info page):
//   per platform: viewers, title, uptime, category, followers
//   chat:         messages, chatters, perMinute
//   latest:       latestPaid, latestMember, latestRaid
//
// URL options override the page for one OBS source: ?platform=youtube|twitch,
// ?total=1|0, ?<item>=1|0, and ?only=<item> to show that item alone.
// ?preview=1 shows sample numbers while nothing is live.
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var isPreview = params.get('preview') === '1';
  var only = params.get('only');
  var options = { platform: 'all', total: false, show: { viewers: true } };
  var streams = {};   // platform -> { live, viewers, title, startedAt, category, followers }
  var activity = {};  // { messages, chatters, perMinute, latest: { paid, member, raid } }
  var root = document.getElementById('stats');
  var numbers = new Intl.NumberFormat();
  var compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
  var STREAM_ITEMS = ['viewers', 'title', 'uptime', 'category', 'followers'];
  var LATEST = {
    latestPaid: { key: 'paid', label: 'Latest Super Chat or Bits', icon: 'cash' },
    latestMember: { key: 'member', label: 'Latest member', icon: 'star' },
    latestRaid: { key: 'raid', label: 'Latest raid', icon: 'rocket' },
  };
  var SAMPLE_STREAMS = {
    youtube: { live: true, viewers: 1234, title: 'Sample YouTube stream', startedAt: new Date(Date.now() - 5025000).toISOString(), category: 'Gaming', followers: null },
    twitch: { live: true, viewers: 567, title: 'Sample Twitch stream', startedAt: new Date(Date.now() - 3700000).toISOString(), category: 'Just Chatting', followers: 12800 },
  };
  var SAMPLE_ACTIVITY = {
    messages: 1480, chatters: 212, perMinute: 46,
    latest: {
      paid: { author: 'Juniper', amount: '$10.00', platform: 'youtube' },
      member: { author: 'NightOwl', platform: 'twitch' },
      raid: { author: 'RaidLeader', viewers: 42, platform: 'twitch' },
    },
  };

  var ICONS = {
    youtube: 'M3 7q0-2 2-2h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2zm7 2 5 3-5 3z',
    twitch: 'M4 3h17v12l-5 5h-4l-3 3v-3H4zm6 5v5m6-5v5',
    total: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    chat: 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-3.3A8.5 8.5 0 1 1 21 11.5z',
    cash: 'M3 6h18v12H3zm12 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    star: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
    rocket: 'M10 16l-3-3c3-7 8-10 14-10 0 6-3 11-10 14zm-3-3H3l2-4 5-1m1 9v4l4-2 1-5',
  };

  function option(name) {
    if (!params.has(name)) return options[name];
    return name === 'platform' ? params.get(name) : params.get(name) === '1';
  }

  function shown(item) {
    if (only) return item === only;
    if (params.has(item)) return params.get(item) === '1';
    return Boolean((options.show || {})[item]);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'stat-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[name]);
    svg.appendChild(path);
    return svg;
  }

  function duration(since) {
    var start = Date.parse(since);
    if (!start) return null;
    var s = Math.max(0, Math.floor((Date.now() - start) / 1000));
    var d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return (d ? d + 'd ' : '') + h + ':' + pad(m) + ':' + pad(s % 60);
  }

  // One stat block: an icon, a main line and optional smaller lines.
  function block(kind, iconName, main, lines) {
    var node = el('div', 'stat');
    node.dataset.platform = kind;
    node.appendChild(icon(iconName));
    var body = el('div', 'stat-body');
    if (main) body.appendChild(main);
    (lines || []).forEach(function (line) { if (line) body.appendChild(line); });
    node.appendChild(body);
    return node;
  }

  function part(item, value, label) {
    var span = el('span', 'stat-part');
    span.dataset.item = item;
    span.appendChild(el('span', 'stat-count', value));
    if (label) span.appendChild(el('span', 'stat-label', label));
    return span;
  }

  function streamBlock(kind, m) {
    var main = null;
    if (shown('viewers') && typeof m.viewers === 'number') {
      main = el('div', 'stat-line');
      main.appendChild(part('viewers', numbers.format(m.viewers), 'watching'));
    }
    var details = el('div', 'stat-details');
    var uptime = shown('uptime') && m.startedAt ? duration(m.startedAt) : null;
    if (uptime) details.appendChild(part('uptime', uptime, 'live'));
    if (shown('category') && m.category) details.appendChild(part('category', m.category));
    if (shown('followers') && typeof m.followers === 'number') details.appendChild(part('followers', compact.format(m.followers), 'followers'));
    var title = shown('title') && m.title ? el('div', 'stat-title', m.title) : null;
    if (title) title.dataset.item = 'title';
    if (!main && !title && !details.childNodes.length) return null;
    // On its own (?only=…) an item is the main line rather than small print.
    if (only && !main) {
      main = el('div', 'stat-line');
      main.appendChild(details.firstChild || title);
      return block(kind, kind, main);
    }
    return block(kind, kind, main, [title, details.childNodes.length ? details : null]);
  }

  function combined(list) {
    var starts = list.map(function (m) { return Date.parse(m.startedAt); }).filter(Boolean);
    var followers = list.filter(function (m) { return typeof m.followers === 'number'; });
    return {
      viewers: list.reduce(function (n, m) { return n + (m.viewers || 0); }, 0),
      title: list.length === 1 ? list[0].title : null,
      category: list.length === 1 ? list[0].category : null,
      startedAt: starts.length ? new Date(Math.min.apply(null, starts)).toISOString() : null,
      followers: followers.length ? followers.reduce(function (n, m) { return n + m.followers; }, 0) : null,
    };
  }

  function render() {
    var onlyPlatform = option('platform');
    var live = function (src) {
      return Object.keys(src).filter(function (p) {
        var m = src[p];
        return m && m.live && (onlyPlatform === 'all' || !onlyPlatform || p === onlyPlatform);
      }).sort();
    };
    var source = streams;
    var platforms = live(source);
    var act = activity;
    // The control panel preview shows sample numbers until something is live.
    if (isPreview && !platforms.length) {
      source = SAMPLE_STREAMS;
      platforms = live(source);
      act = SAMPLE_ACTIVITY;
    }

    var blocks = [];
    if (STREAM_ITEMS.some(shown) && platforms.length) {
      if (option('total')) {
        blocks.push(streamBlock('total', combined(platforms.map(function (p) { return source[p]; }))));
      } else {
        platforms.forEach(function (p) { blocks.push(streamBlock(p, source[p])); });
      }
    }

    // Chat activity and "latest" items only show while something is live,
    // like the viewer count, so the overlay is empty between streams.
    if (platforms.length) {
      var chatParts = [];
      if (shown('messages') && act.messages != null) chatParts.push(part('messages', numbers.format(act.messages), 'messages'));
      if (shown('chatters') && act.chatters != null) chatParts.push(part('chatters', numbers.format(act.chatters), 'chatters'));
      if (shown('perMinute') && act.perMinute != null) chatParts.push(part('perMinute', numbers.format(act.perMinute), 'per min'));
      if (chatParts.length) {
        var line = el('div', 'stat-line');
        chatParts.forEach(function (p) { line.appendChild(p); });
        blocks.push(block('chat', 'chat', line));
      }

      Object.keys(LATEST).forEach(function (item) {
        var info = LATEST[item];
        var entry = (act.latest || {})[info.key];
        if (!shown(item) || !entry) return;
        var main = el('div', 'stat-line');
        main.appendChild(part(item, entry.author, entry.amount || (entry.viewers ? '(' + numbers.format(entry.viewers) + ')' : '')));
        blocks.push(block('latest', info.icon, main, [only ? null : el('div', 'stat-title', info.label)]));
      });
    }

    root.replaceChildren.apply(root, blocks.filter(Boolean));
  }

  // Uptime counts up every second; nothing else needs a timer.
  setInterval(function () { if (shown('uptime')) render(); }, 1000);

  render();
  connectReconnectingWs(function (data) {
    if (data.type === 'meta') {
      if (data.meta) streams[data.platform] = data.meta;
      else delete streams[data.platform];
    } else if (data.type === 'activity') {
      activity = data.activity || {};
    } else if (data.type === 'settings' && data.stats) {
      options = data.stats;
    } else {
      return;
    }
    render();
  }, 2000, {
    path: '/ws?view=meta',
    // Start clean after a reconnect; the server resends what it has.
    onOpen: function () { streams = {}; activity = {}; render(); },
  });
})();
