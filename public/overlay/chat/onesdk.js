// OneSDK compatibility shim.
//
// OneComme (わんコメ) custom templates load `../__origin/js/onesdk.js` and talk
// to the OneComme app through the global `OneSDK`. The server serves this
// file at /templates/__origin/js/onesdk.js, so a OneComme template folder
// dropped into templates/ resolves that same relative path and gets this shim
// instead — fed by Chatterbox's own WebSocket rather than OneComme's.
//
// It is also the single data path for the built-in chat-template.html: the
// shared renderer (cs-render.js) is just another OneSDK client.
//
// Supported surface (what OneComme's preset/basic and common community
// templates use): setup, ready, connect, subscribe/unsubscribe ('comments',
// 'config', 'meta', 'deleted'), getCommentStyle, usePermission, PERM,
// sortByTimestamp, plus Chatterbox extras on OneSDK.chatterbox.
//
// comment.meta holds this viewer's numbers for the current connection:
// { no, tc, interval } = the comment's number in the stream, how many
// comments this viewer has sent, and ms since their previous one.
// The 'meta' action receives stream info per platform:
// { youtube: { live, viewers, title }, twitch: { ... } }.
//
// Preview mode (?preview=1, used by the control panel's preview iframe) has no
// WebSocket; the panel pushes sample data in via window.previewMessage /
// window.previewEvent / window.previewMeta / window.applyPreviewConfig, which work for any template
// that uses this shim.
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var isPreview = params.get('preview') === '1';

  // Overlay settings from the control panel.
  var cfg = { max: 20, lifetime: 0 };
  var setupOpts = { commentLimit: 100, mode: 'all' };
  var comments = [];          // OneComme-shaped comment objects, oldest first
  var expiryTimers = new Map();
  var subscribers = {};       // action -> [callback]
  var streamMeta = {};        // platform -> { live, viewers, title }
  var connected = false;
  var readyResolve;
  var readyPromise = new Promise(function (r) { readyResolve = r; });

  // ---- helpers ----------------------------------------------------------
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Chatterbox messageParts -> OneComme's comment HTML (emotes as <img>).
  function partsToHtml(item) {
    var parts = item.messageParts;
    if (!parts || !parts.length) return escapeHtml(item.message || '');
    return parts.map(function (p) {
      if (p.type === 'emote' && p.url) {
        return '<img src="' + escapeHtml(p.url) + '" alt="' + escapeHtml(p.text) + '" class="emoji">';
      }
      return escapeHtml(p.text);
    }).join('');
  }

  function limit() {
    var n = setupOpts.commentLimit || 100;
    // The control panel's "max messages" caps what any template can show.
    if (cfg.max > 0) n = Math.min(n, cfg.max);
    return n;
  }

  function emit(action, payload) {
    (subscribers[action] || []).forEach(function (cb) {
      try { cb(payload); } catch (e) { console.error('[OneSDK shim]', e); }
    });
  }

  function emitComments(added) {
    if (setupOpts.mode === 'diff') {
      if (added && added.length) emit('comments', added.slice());
    } else {
      emit('comments', comments.slice());
    }
  }

  function trim() {
    var n = limit();
    if (comments.length <= n) return false;
    var removed = comments.splice(0, comments.length - n);
    removed.forEach(function (comment) {
      clearTimeout(expiryTimers.get(comment));
      expiryTimers.delete(comment);
    });
    emit('deleted', removed);
    return true;
  }

  // ---- Chatterbox item -> OneComme comment -------------------------------
  function baseComment(item) {
    var now = item.timestamp || Date.now();
    var id = String(item.id || (now + '-' + Math.random()));
    var data = {
      id: id,
      liveId: item.platform || '',
      userId: item.authorId || item.author || '',
      name: item.author || '',
      displayName: item.author || '',
      screenName: item.author || '',
      profileImage: item.avatar || '',
      badges: (item.badges || []).filter(function (b) { return b && b.url; }),
      hasGift: false,
      isOwner: !!item.isOwner,
      isModerator: !!item.isModerator,
      isMember: !!item.isMember,
      isFirstTime: !!item.isFirstTime,
      autoModerated: false,
      timestamp: now,
      comment: '',
      speechText: item.message || '',
      // Chatterbox-only extras, ignored by OneComme templates.
      color: item.color || null,
      platform: item.platform || '',
    };
    return {
      id: item.platform || 'chatterbox',
      service: item.platform || '',
      name: item.platform || '',
      url: '',
      color: { r: 255, g: 255, b: 255 },
      data: data,
      meta: item.stats ? {
        no: item.stats.no,
        tc: item.stats.count,
        interval: item.stats.interval || 0,
      } : {},
      // Untouched original so Chatterbox's own renderer can use richer fields.
      chatterbox: item,
    };
  }

  function messageToComment(msg) {
    var c = baseComment(msg);
    c.data.comment = partsToHtml(msg);
    if (msg.isPaid) {
      c.data.paidText = msg.amount || '';
      c.data.hasGift = false;
      if (msg.paidColors) {
        c.data.colors = {
          headerBackgroundColor: msg.paidColors.background,
          headerTextColor: msg.paidColors.text,
          bodyBackgroundColor: msg.paidColors.background,
          bodyTextColor: msg.paidColors.text,
          authorNameTextColor: msg.paidColors.text,
        };
      }
    }
    return c;
  }

  var MEMBERSHIP_EVENTS = {
    membership: 1, giftMembershipRedeemed: 1,
    sub: 1, resub: 1, giftpaidupgrade: 1, anongiftpaidupgrade: 1,
  };
  var GIFT_EVENTS = { giftMembershipPurchase: 1, subgift: 1, submysterygift: 1 };

  function eventToComment(evt) {
    var c = baseComment(evt);
    var d = c.data;
    d.eventType = evt.eventType;
    var quoted = (evt.message || (evt.messageParts && evt.messageParts.length)) ? partsToHtml(evt) : '';
    var sticker = evt.data && evt.data.stickerUrl;

    if (MEMBERSHIP_EVENTS[evt.eventType]) {
      d.membership = { primary: evt.systemMessage || '', sub: '' };
      d.isMember = true;
      d.comment = quoted;
    } else if (GIFT_EVENTS[evt.eventType]) {
      d.hasGift = true;
      d.membership = { primary: evt.systemMessage || '', sub: '' };
      d.comment = quoted;
    } else if (evt.eventType === 'paidSticker' || sticker) {
      d.paidText = evt.amount || (evt.data && evt.data.amount) || '';
      d.comment = sticker ? '<img src="' + escapeHtml(sticker) + '" alt="" class="sticker">' : quoted;
    } else {
      // raids and anything else: show the summary as the comment text.
      d.comment = escapeHtml(evt.systemMessage || '') + (quoted ? ' ' + quoted : '');
    }
    if (evt.paidColors) {
      d.colors = {
        headerBackgroundColor: evt.paidColors.background,
        headerTextColor: evt.paidColors.text,
        bodyBackgroundColor: evt.paidColors.background,
        bodyTextColor: evt.paidColors.text,
        authorNameTextColor: evt.paidColors.text,
      };
    }
    return c;
  }

  function push(comment) {
    comments.push(comment);
    trim();
    emitComments([comment]);
    if (cfg.lifetime > 0) {
      expiryTimers.set(comment, setTimeout(function () {
        expiryTimers.delete(comment);
        var i = comments.indexOf(comment);
        if (i < 0) return;
        var removed = comments.splice(i, 1);
        emit('deleted', removed);
        emitComments([]);
      }, cfg.lifetime));
    }
  }

  function applyMeta(platform, meta) {
    if (meta) streamMeta[platform] = meta;
    else delete streamMeta[platform];
    emit('meta', Object.assign({}, streamMeta));
  }

  function applyConfig(overlay) {
    cfg = Object.assign({}, cfg, overlay || {});
    var removed = trim();
    emit('config', Object.assign({}, cfg));
    if (removed) emitComments([]);
  }

  // ---- data sources -----------------------------------------------------
  function loadSettings() {
    return fetch('/api/settings')
      .then(function (r) { return r.json(); })
      .then(function (data) { applyConfig(data.overlay); })
      .catch(function () { applyConfig({}); });
  }

  function openSocket() {
    var protocol = location.protocol === 'https:' ? 'wss://' : 'ws://';
    var ws = new WebSocket(protocol + location.host + '/ws?view=chat');
    ws.onmessage = function (ev) {
      var data;
      try { data = JSON.parse(ev.data); } catch (e) { return; }
      if (data.type === 'chat') push(messageToComment(data.message));
      else if (data.type === 'event') push(eventToComment(data.event));
      else if (data.type === 'settings') applyConfig(data.overlay);
      else if (data.type === 'meta') applyMeta(data.platform, data.meta);
    };
    ws.onclose = function () { setTimeout(openSocket, 2000); };
  }

  // Exposed in both modes so the control panel can push unsaved settings.
  window.applyPreviewConfig = applyConfig;
  if (isPreview) {
    window.previewMessage = function (msg) { push(messageToComment(msg)); };
    window.previewEvent = function (evt) { push(eventToComment(evt)); };
    window.previewMeta = applyMeta;
  }

  var settingsLoaded = isPreview ? Promise.resolve(applyConfig({})) : loadSettings();
  settingsLoaded.then(function () { readyResolve(); });

  // ---- public API -------------------------------------------------------
  var PERM = {
    COMMENT: 'comment', SERVICE: 'service', USER: 'user', ORDER: 'order',
    PLUGIN: 'plugin', CONFIG: 'config', META: 'meta', SETLIST: 'setlist', REACTION: 'reaction',
  };

  // OneComme's own colour logic paints names/paid rows via these CSS vars.
  function getCommentStyle(comment) {
    var d = (comment && comment.data) || {};
    var style = {};
    if (d.color) style['--lcv-name-color'] = d.color;
    if (d.colors) {
      if (d.colors.bodyBackgroundColor) style['--lcv-background-color'] = d.colors.bodyBackgroundColor;
      if (d.colors.bodyTextColor) style['--lcv-text-color'] = d.colors.bodyTextColor;
      if (d.colors.authorNameTextColor) style['--lcv-name-color'] = d.colors.authorNameTextColor;
    }
    return style;
  }

  window.OneSDK = {
    PERM: PERM,
    setup: function (opts) {
      setupOpts = Object.assign({}, setupOpts, opts || {});
      trim();
    },
    ready: function () { return readyPromise; },
    connect: function () {
      if (connected) return readyPromise;
      connected = true;
      return readyPromise.then(function () {
        if (!isPreview) openSocket();
        emit('config', Object.assign({}, cfg));
        emitComments(comments.slice());
        if (Object.keys(streamMeta).length) emit('meta', Object.assign({}, streamMeta));
      });
    },
    subscribe: function (opts) {
      var action = opts && opts.action;
      if (!action || typeof opts.callback !== 'function') return '';
      (subscribers[action] = subscribers[action] || []).push(opts.callback);
      return action + ':' + subscribers[action].length;
    },
    unsubscribe: function (key) {
      var bits = String(key).split(':');
      var list = subscribers[bits[0]];
      if (list) list[Number(bits[1]) - 1] = function () {};
    },
    getCommentStyle: getCommentStyle,
    usePermission: function (perms) { return perms || []; },
    sortByTimestamp: function (list) {
      return list.slice().sort(function (a, b) { return a.data.timestamp - b.data.timestamp; });
    },
    getStyleVariable: function (name, fallback) {
      var v = getComputedStyle(document.documentElement).getPropertyValue(name);
      return v ? v.trim() : fallback;
    },
    // Non-OneComme extras for Chatterbox-aware templates.
    chatterbox: {
      getConfig: function () { return Object.assign({}, cfg); },
      getMeta: function () { return Object.assign({}, streamMeta); },
      isPreview: isPreview,
    },
  };
})();
