// Stream info overlay: live viewer count per platform, from /ws?view=meta.
// Shows nothing while no connected platform is live.
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var onlyPlatform = params.get('platform');
  var showTotal = params.get('total') === '1';
  var showTitle = params.get('title') === '1';
  var root = document.getElementById('stats');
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

  function row(name, viewers, title) {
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

  function render() {
    var live = Object.keys(streams).filter(function (p) {
      var m = streams[p];
      return m && m.live && typeof m.viewers === 'number' && (!onlyPlatform || p === onlyPlatform);
    }).sort();
    var rows = [];
    if (showTotal && live.length) {
      var sum = live.reduce(function (n, p) { return n + streams[p].viewers; }, 0);
      rows.push(row('total', sum, live.length === 1 ? streams[live[0]].title : null));
    } else {
      live.forEach(function (p) { rows.push(row(p, streams[p].viewers, streams[p].title)); });
    }
    root.replaceChildren.apply(root, rows);
  }

  function apply(platform, meta) {
    if (meta) streams[platform] = meta;
    else delete streams[platform];
    render();
  }

  if (params.get('preview') === '1') {
    apply('youtube', { live: true, viewers: 1234, title: 'Sample YouTube stream' });
    apply('twitch', { live: true, viewers: 567, title: 'Sample Twitch stream' });
  } else {
    connectReconnectingWs(function (data) {
      if (data.type === 'meta') apply(data.platform, data.meta);
    }, 2000, {
      path: '/ws?view=meta',
      // Start clean after a reconnect; the server resends what it has.
      onOpen: function () { streams = {}; render(); },
    });
  }
})();
