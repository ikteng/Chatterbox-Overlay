// Stream info overlay: live viewer count per platform, from /ws?view=meta.
// Shows nothing while no connected platform is live. Options come from the
// control panel's Stream info page; ?platform=, ?total= and ?title= in the
// URL override them, so one OBS source can differ from another.
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var isPreview = params.get('preview') === '1';
  var options = { platform: 'all', total: false, title: false };
  var root = document.getElementById('stats');
  var SAMPLE = {
    youtube: { live: true, viewers: 1234, title: 'Sample YouTube stream' },
    twitch: { live: true, viewers: 567, title: 'Sample Twitch stream' },
  };

  function option(name) {
    if (!params.has(name)) return options[name];
    return name === 'platform' ? params.get(name) : params.get(name) === '1';
  }
  var numbers = new Intl.NumberFormat();
  var streams = {}; // platform -> { live, viewers, title }

  var ICONS = {
    youtube: 'M3 7q0-2 2-2h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2zm7 2 5 3-5 3z',
    twitch: 'M4 3h17v12l-5 5h-4l-3 3v-3H4zm6 5v5m6-5v5',
    total: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  };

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

  function row(name, viewers, title, showTitle) {
    var el = document.createElement('div');
    el.className = 'stat';
    el.dataset.platform = name;
    el.appendChild(icon(name));
    var line = document.createElement('div');
    var count = document.createElement('span');
    count.className = 'stat-count';
    count.textContent = numbers.format(viewers);
    var label = document.createElement('span');
    label.className = 'stat-label';
    label.textContent = 'watching';
    line.append(count, label);
    el.appendChild(line);
    if (showTitle && title) {
      var t = document.createElement('div');
      t.className = 'stat-title';
      t.textContent = title;
      el.appendChild(t);
    }
    return el;
  }

  function liveIn(source) {
    var onlyPlatform = option('platform');
    return Object.keys(source).filter(function (p) {
      var m = source[p];
      return m && m.live && typeof m.viewers === 'number' && (onlyPlatform === 'all' || !onlyPlatform || p === onlyPlatform);
    }).sort();
  }

  function render() {
    var showTotal = option('total');
    var showTitle = option('title');
    var source = streams;
    var live = liveIn(source);
    // The control panel preview shows sample numbers until something is live.
    if (!live.length && isPreview) {
      source = SAMPLE;
      live = liveIn(source);
    }
    var rows = [];
    if (showTotal && live.length) {
      var sum = live.reduce(function (n, p) { return n + source[p].viewers; }, 0);
      rows.push(row('total', sum, live.length === 1 ? source[live[0]].title : null, showTitle));
    } else {
      live.forEach(function (p) { rows.push(row(p, source[p].viewers, source[p].title, showTitle)); });
    }
    root.replaceChildren.apply(root, rows);
  }

  function apply(platform, meta) {
    if (meta) streams[platform] = meta;
    else delete streams[platform];
    render();
  }

  render();
  connectReconnectingWs(function (data) {
    if (data.type === 'meta') apply(data.platform, data.meta);
    else if (data.type === 'settings' && data.stats) {
      options = data.stats;
      render();
    }
  }, 2000, {
    path: '/ws?view=meta',
    // Start clean after a reconnect; the server resends what it has.
    onOpen: function () { streams = {}; render(); },
  });
})();
