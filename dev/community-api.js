/* ============================================================
   Community API enhancer (community.html) — the dynamic layer on
   top of the static catalog renderer (community.js).

   Everything here is a progressive enhancement: community.js keeps
   rendering the catalog exactly as before, and this script only ADDS
   the features backed by the community website API (the Discord bot's
   HTTP server, src/api.js in buildplate-bot):
     · sign in with Discord (OAuth "identify") — the token rides the
       URL fragment back from the API, is kept in localStorage and sent
       as `Authorization: Bearer …`;
     · fire reactions (anonymous, one per device key) and trophies
       (one per signed-in account) with live counters;
     · the download counter: Download buttons are re-pointed at the
       API, which counts and 302s to the raw catalog file;
     · comments on every plate's detail view (public to read, login
       to write; curators moderate on the Discord);
     · an editable profile on your own author page (displayName, bio,
       links — the avatar always comes from Discord);
     · uploading a .buildplate straight from the site into the SAME
       curator review pipeline the Discord intake uses.

   If the API is unreachable, this script does nothing more than the
   static catalog renderer already did — one console warning at most.
   ============================================================ */
(function () {
  'use strict';

  // The shared core (community-common.js): API client, session, catalog
  // cache, DOM toolkit, consent. Loaded before this script.
  var C = window.ApaceCommunity;
  var API_BASE = C.API_BASE;

  var DEVICE_KEY = 'apaceDeviceKey';

  var listRoot = document.getElementById('community-plates');
  var detailRoot = document.getElementById('plate-detail');
  var toolbar = document.getElementById('community-toolbar');
  if (!listRoot && !detailRoot) return;

  /* ---------------- state ---------------- */

  // Live references into the core session — verifyLogin refreshes them.
  var identity = C.session.identity; // {id, name, avatar}
  var user = C.session.user;         // {discordId, role, restricted}
  var stats = {};             // id -> {fire, trophy, downloads, ...}
  var firedByMe = {};         // id -> true (optimistic, from the API responses)
  var trophiedByMe = {};

  /* ---------------- tiny helpers (from the common core) ---------------- */

  function api(path, options) { return C.api(path, options); }
  function getToken() { return C.getToken(); }
  function clearToken() {
    C.clearToken();
    identity = null;
    user = null;
  }

  // A stable anonymous device key (the fire reaction's one-per-device
  // rule): a random UUID kept in localStorage, salted with IP + UA on
  // the API side. Clearing it resets the fire — accepted by design.
  function deviceKey() {
    var key = '';
    try {
      key = localStorage.getItem(DEVICE_KEY) || '';
      if (!key) {
        key = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() :
          'dev-' + Math.random().toString(36).slice(2) + Date.now();
        localStorage.setItem(DEVICE_KEY, key);
      }
    } catch (e) { key = 'no-storage'; }
    return key;
  }

  function el(tag, className, text) { return C.el(tag, className, text); }

  // The Discord logo, exactly the mark the site's "Join the Discord"
  // button wears (a static trusted string — no user input involved).
  function discordIcon() {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'btn-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('d', 'M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z');
    svg.appendChild(path);
    return svg;
  }

  // A chunky Minecraft-style down arrow — square pixel blocks with
  // crispEdges (no anti-aliased diagonals), the same visual language as
  // the site's other inline icons. 16px, like the emoji either side.
  function downloadIcon() {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'react-icon');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    // The shaft, then the stepped head — every rect a whole block.
    [
      [6, 1, 4, 8],   // shaft
      [4, 8, 8, 2],   // head, full width
      [6, 10, 4, 2],  // head, narrowing
      [7, 12, 2, 2]   // the tip
    ].forEach(function (rect) {
      var node = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      node.setAttribute('x', String(rect[0]));
      node.setAttribute('y', String(rect[1]));
      node.setAttribute('width', String(rect[2]));
      node.setAttribute('height', String(rect[3]));
      node.setAttribute('fill', 'currentColor');
      svg.appendChild(node);
    });
    return svg;
  }

  function icon(name) {
    var img = document.createElement('img');
    img.src = 'assets/emoji-' + name + '.png';
    img.alt = name === 'fire' ? '🔥' : '🏆';
    img.width = 16;
    img.height = 16;
    img.loading = 'lazy';
    img.className = 'react-icon';
    return img;
  }

  function fmt(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '0';
    if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  }

  /* ---------------- login ---------------- */


  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  function verifyLogin(then) {
    C.verifySession(function () {
      identity = C.session.identity;
      user = C.session.user;
      then();
    });
  }

  /* ---------------- the toolbar (community.html) ---------------- */

  function renderToolbar() {
    if (!toolbar) return;
    toolbar.textContent = '';
    if (identity) {
      var chip = el('span', 'login-chip');
      var avatar = document.createElement('img');
      avatar.className = 'login-avatar';
      avatar.src = identity.avatar || '';
      avatar.alt = '';
      avatar.width = 22;
      avatar.height = 22;
      avatar.loading = 'lazy';
      chip.appendChild(avatar);
      chip.appendChild(el('span', null, identity.name || 'Signed in'));
      toolbar.appendChild(chip);

      var upload = el('button', 'btn-panel btn-sm');
      upload.type = 'button';
      upload.textContent = 'Upload buildplate';
      upload.addEventListener('click', openUpload);
      toolbar.appendChild(upload);

      var out = el('button', 'btn btn-secondary btn-sm');
      out.type = 'button';
      out.textContent = 'Sign out';
      out.addEventListener('click', function () {
        clearToken();
        renderToolbar();
        refreshReactions();
      });
      toolbar.appendChild(out);
    } else {
      // The session note: a present-but-rejected token is NOT the same as
      // never having signed in — the first means the bot invalidated it
      // (a SESSION_SECRET regeneration on restart), the second is just a
      // guest. The hint names it, so the "why am I logged out" question
      // answers itself on the page.
      if (C.getToken() !== '') {
        toolbar.appendChild(el('span', 'login-hint session-expired', 'Session expired — the bot restarted with a new secret'));
      }
      // The site's Discord button: blurple 9-slice + the mark, so login
      // reads as Discord at first glance (same .btn-discord the "Join the
      // Discord" door on the home page wears).
      var signIn = el('a', 'btn btn-discord btn-sm');
      signIn.href = API_BASE + '/auth/start';
      signIn.appendChild(discordIcon());
      signIn.appendChild(el('span', null, 'Sign in with Discord'));
      toolbar.appendChild(signIn);
      var hint = el('span', 'login-hint', 'to trophy, comment and upload');
      toolbar.appendChild(hint);
    }

    // The admin door — only when the signed-in account is an admin.
    if (user !== null && user.role === 'admin') {
      var admin = el('a', 'btn btn-secondary btn-sm', 'Admin panel');
      admin.href = 'community-hub.html#admin';
      admin.title = 'Reports, accounts and moderation';
      toolbar.appendChild(admin);
    }
  }

  /* ---------------- the catalog cache (from the common core) ---------------- */

  function loadCatalog() {
    C.loadCatalog(function () { paintReactions(); });
  }

  function catalogEntryFor(id) { return C.catalogEntryFor(id); }

  /* ---------------- upload ---------------- */

  function openUpload() {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.buildplate';
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (file) submitFile(file);
    });
    input.click();
  }

  function submitFile(file) {
    if (!identity) return;
    var note = el('p', 'upload-note', 'Uploading…');
    if (toolbar) toolbar.appendChild(note);
    api('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file
    }).then(function (res) {
      return res.json().then(function (payload) { return { status: res.status, payload: payload }; });
    }).then(function (result) {
      if (result.status === 201) {
        note.textContent = 'Published! ' + result.payload.id + ' is live in the gallery.';
      } else if (result.status === 409) {
        note.textContent = result.payload.error || 'That buildplate already exists.';
      } else {
        note.textContent = result.payload && result.payload.error ? result.payload.error : 'Upload failed — try again.';
      }
      setTimeout(function () { note.remove(); }, 12000);
    }).catch(function () {
      note.textContent = 'Upload failed — the API is unreachable.';
      setTimeout(function () { note.remove(); }, 8000);
    });
  }

  /* ---------------- reactions ---------------- */

  // One batch of stats for every plate currently in the DOM.
  function refreshStats() {
    var ids = collectIds();
    if (!ids.length) return;
    var query = ids.map(function (id) { return 'ids=' + encodeURIComponent(id); }).join('&');
    api('/api/plates/stats?' + query).then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (payload) {
      if (payload && payload.stats) {
        Object.keys(payload.stats).forEach(function (id) { stats[id] = payload.stats[id]; });
        paintReactions();
      }
    }).catch(function () { /* offline — the counters stay at zero */ });
  }

  function collectIds() {
    var ids = [];
    var seen = {};
    var nodes = document.querySelectorAll('.plate-card[id], .plate-id-chip[data-copy-id]');
    for (var i = 0; i < nodes.length; i++) {
      var id = nodes[i].id || nodes[i].getAttribute('data-copy-id');
      if (id && !seen[id]) { seen[id] = true; ids.push(id); }
    }
    return ids;
  }

  function reactionRow(id) {
    var row = el('div', 'plate-reactions');

    // Downloads first — the pixel arrow, same size and height as the
    // emoji buttons either side of it.
    var downloads = el('span', 'plate-react plate-react-downloads');
    downloads.title = 'Downloads — from the site and via the community code';
    downloads.appendChild(downloadIcon());
    downloads.appendChild(el('span', 'plate-react-count', fmt(stats[id] && stats[id].downloads)));
    row.appendChild(downloads);

    var fire = el('button', 'plate-react plate-react-fire' + (firedByMe[id] ? ' is-on' : ''));
    fire.type = 'button';
    fire.title = 'Fire — this plate is hot (anonymous, one per device)';
    fire.appendChild(icon('fire'));
    fire.appendChild(el('span', 'plate-react-count', fmt(stats[id] && stats[id].fire)));
    fire.addEventListener('click', function () { toggleFire(id); });
    row.appendChild(fire);

    var trophy = el('button', 'plate-react plate-react-trophy' + (trophiedByMe[id] ? ' is-on' : ''));
    trophy.type = 'button';
    trophy.title = identity ? 'Trophy — your favorite (one per account)' : 'Sign in to give a trophy';
    trophy.appendChild(icon('trophy'));
    trophy.appendChild(el('span', 'plate-react-count', fmt(stats[id] && stats[id].trophy)));
    trophy.addEventListener('click', function () { toggleTrophy(id, trophy); });
    row.appendChild(trophy);

    return row;
  }

  function toggleFire(id) {
    firedByMe[id] = !firedByMe[id]; // optimistic
    paintReactions();
    api('/api/plates/' + encodeURIComponent(id) + '/fire', {
      method: 'POST',
      headers: { 'X-Device-Key': deviceKey() }
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (payload) {
      if (!stats[id]) stats[id] = {};
      stats[id].fire = payload.count;
      firedByMe[id] = !!payload.fired;
      paintReactions();
    }).catch(function () {
      firedByMe[id] = !firedByMe[id]; // roll back
      paintReactions();
    });
  }

  function toggleTrophy(id, button) {
    if (!identity) {
      window.location.href = API_BASE + '/auth/start';
      return;
    }
    trophiedByMe[id] = !trophiedByMe[id]; // optimistic
    paintReactions();
    api('/api/plates/' + encodeURIComponent(id) + '/trophy', { method: 'POST' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      }).then(function (payload) {
        if (!stats[id]) stats[id] = {};
        stats[id].trophy = payload.count;
        trophiedByMe[id] = !!payload.trophy;
        paintReactions();
      }).catch(function () {
        trophiedByMe[id] = !trophiedByMe[id];
        paintReactions();
      });
  }

  /**
   * The card-level Delete: next to the plate on the grid, exactly like the
   * comment deletes — visible only to the plate's author or an admin.
   */
  function mountCardDelete(card, id) {
    if (identity === null) return;
    var row = card.querySelector('.plate-reactions');
    if (row === null || row.querySelector('.plate-card-delete') !== null) return;
    var entry = catalogEntryFor(id);
    var isAdmin = user !== null && user.role === 'admin';
    var isAuthor = entry !== null && entry.author && String(entry.author.discordId) === identity.id;
    if (!isAdmin && !isAuthor) return;
    var del = el('button', 'plate-card-delete', 'Delete');
    del.type = 'button';
    del.title = 'Remove this buildplate from the catalog';
    del.addEventListener('click', function () {
      if (!window.confirm('Delete this buildplate from the catalog? This cannot be undone.')) return;
      del.disabled = true;
      api('/api/plates/' + encodeURIComponent(id) + '/delete', { method: 'POST' })
        .then(function (res) {
          if (res.ok) window.location.reload();
          else del.disabled = false;
        })
        .catch(function () { del.disabled = false; });
    });
    row.appendChild(del);
  }

  // (Re)paint every reaction row in the current DOM. On the cards the
  // row is its own line UNDER the actions (chip + Download); in the detail
  // view it sits right under the picture, before everything else.
  function paintReactions() {
    // Grid cards: one row per card, under .plate-actions.
    var cards = document.querySelectorAll('.plate-card[id]');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var body = card.querySelector('.plate-body');
      if (!body) continue;
      var id = card.id;
      var row = body.querySelector('.plate-reactions');
      if (!row) {
        body.appendChild(reactionRow(id));
      } else {
        updateRow(row, id);
      }
      mountCardDelete(card, id);
      pointDownloadAtApi(card, id);
    }
    // The detail view: the row lands directly under the hero (the
    // picture + facts block), the comments follow under it.
    var detail = document.getElementById('plate-detail');
    if (detail && !detail.hidden) {
      var chip = detail.querySelector('.plate-id-chip[data-copy-id]');
      var id2 = chip ? chip.getAttribute('data-copy-id') : null;
      var hero = detail.querySelector('.plate-detail-hero');
      if (id2 && hero) {
        var row2 = detail.querySelector('.plate-reactions');
        if (!row2) {
          hero.parentNode.insertBefore(reactionRow(id2), hero.nextSibling);
        } else {
          updateRow(row2, id2);
        }
        pointDownloadAtApi(detail, id2);
      }
    }
  }

  function updateRow(row, id) {
    var fire = row.querySelector('.plate-react-fire');
    var trophy = row.querySelector('.plate-react-trophy');
    var downloads = row.querySelector('.plate-react-downloads .plate-react-count');
    if (fire) {
      fire.classList.toggle('is-on', !!firedByMe[id]);
      var c = fire.querySelector('.plate-react-count');
      if (c) c.textContent = fmt(stats[id] && stats[id].fire);
    }
    if (trophy) {
      trophy.classList.toggle('is-on', !!trophiedByMe[id]);
      var c2 = trophy.querySelector('.plate-react-count');
      if (c2) c2.textContent = fmt(stats[id] && stats[id].trophy);
    }
    if (downloads) downloads.textContent = fmt(stats[id] && stats[id].downloads);
  }

  // The Download buttons point at the API's counting redirect instead
  // of the raw file — same file at the end, one more download counted.
  function pointDownloadAtApi(scope, id) {
    if (!id) return;
    var links = scope.querySelectorAll('a[download]');
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute('href') || '';
      if (href.indexOf(API_BASE) !== 0) {
        links[i].setAttribute('href', API_BASE + '/api/plates/' + encodeURIComponent(id) + '/download');
      }
    }
  }

  function refreshReactions() {
    refreshStats();
    paintReactions();
  }

  /* ---------------- comments (the detail view) ---------------- */

  function mountComments(id, mountAfter) {
    var wrap = el('section', 'plate-comments');
    wrap.setAttribute('data-plate', id);
    var title = el('h3', 'plate-comments-title', 'Comments');
    wrap.appendChild(title);

    var list = el('div', 'plate-comments-list');
    wrap.appendChild(list);

    var formWrap = el('div', 'plate-comments-form');
    if (identity) {
      var area = document.createElement('textarea');
      area.className = 'plate-comments-input';
      area.maxLength = 1000;
      area.placeholder = 'Say something about this buildplate…';
      area.rows = 3;
      var send = el('button', 'btn-panel btn-sm');
      send.type = 'button';
      send.textContent = 'Post comment';
      var status = el('p', 'plate-comments-status');
      send.addEventListener('click', function () {
        var body = area.value.trim();
        if (!body) { status.textContent = 'Write something first.'; return; }
        send.disabled = true;
        status.textContent = 'Posting…';
        api('/api/plates/' + encodeURIComponent(id) + '/comments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body: body })
        }).then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        }).then(function (comment) {
          area.value = '';
          status.textContent = '';
          appendComment(list, comment, '/api/plates/' + encodeURIComponent(comment.plateId) + '/comments/' + comment.id);
        }).catch(function () {
          status.textContent = 'Posting failed — try again.';
        }).then(function () { send.disabled = false; });
      });
      formWrap.appendChild(area);
      formWrap.appendChild(send);
      formWrap.appendChild(status);
    } else {
      var note = el('p', 'plate-comments-login');
      note.appendChild(document.createTextNode('Sign in with Discord to comment — '));
      var link = el('a', null, 'log in');
      link.href = API_BASE + '/auth/start';
      note.appendChild(link);
      formWrap.appendChild(note);
    }
    wrap.appendChild(formWrap);

    // Insert after the hero block (before the strip / view-all).
    var hero = mountAfter || document.querySelector('.plate-detail-hero');
    if (hero && hero.parentNode) {
      hero.parentNode.insertBefore(wrap, hero.nextSibling);
    } else {
      detailRoot.appendChild(wrap);
    }

    loadComments(id, list);
  }

  function loadComments(id, list) {
    api('/api/plates/' + encodeURIComponent(id) + '/comments').then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (payload) {
      list.textContent = '';
      var comments = (payload && payload.comments) || [];
      if (!comments.length) {
        list.appendChild(el('p', 'plate-comments-empty', 'No comments yet — be the first.'));
        return;
      }
      comments.forEach(function (c) { appendComment(list, c, '/api/plates/' + encodeURIComponent(c.plateId) + '/comments/' + c.id); });
    }).catch(function () {
      list.textContent = '';
      list.appendChild(el('p', 'plate-comments-empty', 'Comments are unavailable right now.'));
    });
  }

  /**
   * The in-place comment Delete button — the comment's author or an admin
   * gets it right on the comment; deleting is a DELETE to the matching
   * endpoint (plate or profile guestbook).
   */
  function commentDeleteButton(c, item, path) {
    var mayRemove = identity !== null && (c.discordId === identity.id ||
      (user !== null && user.role === 'admin'));
    if (!mayRemove) return null;
    var del = el('button', 'hub-post-delete', 'Delete');
    del.type = 'button';
    del.addEventListener('click', function () {
      del.disabled = true;
      api(path, { method: 'DELETE' })
        .then(function (res) {
          if (res.ok) item.remove();
          else del.disabled = false;
        })
        .catch(function () { del.disabled = false; });
    });
    return del;
  }

  /**
   * P2 — ONE comment renderer. Plate comments and profile comments are the
   * same widget: a head (author door, date, optional in-place Delete for
   * the author or an admin) and a body. The delete path decides which
   * endpoint the button hits; everything else is shared.
   */
  function appendComment(list, c, deletePath) {
    var empty = list.querySelector('.plate-comments-empty');
    if (empty) empty.remove();
    var item = el('div', 'plate-comment');
    var head = el('div', 'plate-comment-head');
    var author = el('span', 'plate-comment-author', c.authorName || 'someone');
    if (c.discordId) {
      var door = document.createElement('a');
      door.href = '#author=' + encodeURIComponent(c.discordId);
      door.className = 'plate-comment-author';
      door.textContent = c.authorName || 'someone';
      author = door;
    }
    head.appendChild(author);
    head.appendChild(el('span', 'plate-comment-time', when(c.createdAt)));
    var del = commentDeleteButton(c, item, deletePath);
    if (del) head.appendChild(del);
    item.appendChild(head);
    item.appendChild(el('p', 'plate-comment-body', c.body || ''));
    list.appendChild(item);
  }

// (Re)paint every reaction row in the current DOM. On the cards the
  // row is its own line UNDER the actions (chip + Download); in the detail
  // view it sits right under the picture, before everything else.
  function paintReactions() {
    // Grid cards: one row per card, under .plate-actions.
    var cards = document.querySelectorAll('.plate-card[id]');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var body = card.querySelector('.plate-body');
      if (!body) continue;
      var id = card.id;
      var row = body.querySelector('.plate-reactions');
      if (!row) {
        body.appendChild(reactionRow(id));
      } else {
        updateRow(row, id);
      }
      mountCardDelete(card, id);
      pointDownloadAtApi(card, id);
    }
    // The detail view: the row lands directly under the hero (the
    // picture + facts block), the comments follow under it.
    var detail = document.getElementById('plate-detail');
    if (detail && !detail.hidden) {
      var chip = detail.querySelector('.plate-id-chip[data-copy-id]');
      var id2 = chip ? chip.getAttribute('data-copy-id') : null;
      var hero = detail.querySelector('.plate-detail-hero');
      if (id2 && hero) {
        var row2 = detail.querySelector('.plate-reactions');
        if (!row2) {
          hero.parentNode.insertBefore(reactionRow(id2), hero.nextSibling);
        } else {
          updateRow(row2, id2);
        }
        pointDownloadAtApi(detail, id2);
      }
    }
  }

  function updateRow(row, id) {
    var fire = row.querySelector('.plate-react-fire');
    var trophy = row.querySelector('.plate-react-trophy');
    var downloads = row.querySelector('.plate-react-downloads .plate-react-count');
    if (fire) {
      fire.classList.toggle('is-on', !!firedByMe[id]);
      var c = fire.querySelector('.plate-react-count');
      if (c) c.textContent = fmt(stats[id] && stats[id].fire);
    }
    if (trophy) {
      trophy.classList.toggle('is-on', !!trophiedByMe[id]);
      var c2 = trophy.querySelector('.plate-react-count');
      if (c2) c2.textContent = fmt(stats[id] && stats[id].trophy);
    }
    if (downloads) downloads.textContent = fmt(stats[id] && stats[id].downloads);
  }

  // The Download buttons point at the API's counting redirect instead
  // of the raw file — same file at the end, one more download counted.
  function pointDownloadAtApi(scope, id) {
    if (!id) return;
    var links = scope.querySelectorAll('a[download]');
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute('href') || '';
      if (href.indexOf(API_BASE) !== 0) {
        links[i].setAttribute('href', API_BASE + '/api/plates/' + encodeURIComponent(id) + '/download');
      }
    }
  }

  function refreshReactions() {
    refreshStats();
    paintReactions();
  }

  /* ---------------- comments (the detail view) ---------------- */

  function mountComments(id, mountAfter) {
    var wrap = el('section', 'plate-comments');
    wrap.setAttribute('data-plate', id);
    var title = el('h3', 'plate-comments-title', 'Comments');
    wrap.appendChild(title);

    var list = el('div', 'plate-comments-list');
    wrap.appendChild(list);

    var formWrap = el('div', 'plate-comments-form');
    if (identity) {
      var area = document.createElement('textarea');
      area.className = 'plate-comments-input';
      area.maxLength = 1000;
      area.placeholder = 'Say something about this buildplate…';
      area.rows = 3;
      var send = el('button', 'btn-panel btn-sm');
      send.type = 'button';
      send.textContent = 'Post comment';
      var status = el('p', 'plate-comments-status');
      send.addEventListener('click', function () {
        var body = area.value.trim();
        if (!body) { status.textContent = 'Write something first.'; return; }
        send.disabled = true;
        status.textContent = 'Posting…';
        api('/api/plates/' + encodeURIComponent(id) + '/comments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body: body })
        }).then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        }).then(function (comment) {
          area.value = '';
          status.textContent = '';
          appendComment(list, comment, '/api/plates/' + encodeURIComponent(comment.plateId) + '/comments/' + comment.id);
        }).catch(function () {
          status.textContent = 'Posting failed — try again.';
        }).then(function () { send.disabled = false; });
      });
      formWrap.appendChild(area);
      formWrap.appendChild(send);
      formWrap.appendChild(status);
    } else {
      var note = el('p', 'plate-comments-login');
      note.appendChild(document.createTextNode('Sign in with Discord to comment — '));
      var link = el('a', null, 'log in');
      link.href = API_BASE + '/auth/start';
      note.appendChild(link);
      formWrap.appendChild(note);
    }
    wrap.appendChild(formWrap);

    // Insert after the hero block (before the strip / view-all).
    var hero = mountAfter || document.querySelector('.plate-detail-hero');
    if (hero && hero.parentNode) {
      hero.parentNode.insertBefore(wrap, hero.nextSibling);
    } else {
      detailRoot.appendChild(wrap);
    }

    loadComments(id, list);
  }

  function loadComments(id, list) {
    api('/api/plates/' + encodeURIComponent(id) + '/comments').then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (payload) {
      list.textContent = '';
      var comments = (payload && payload.comments) || [];
      if (!comments.length) {
        list.appendChild(el('p', 'plate-comments-empty', 'No comments yet — be the first.'));
        return;
      }
      comments.forEach(function (c) { appendComment(list, c, '/api/plates/' + encodeURIComponent(c.plateId) + '/comments/' + c.id); });
    }).catch(function () {
      list.textContent = '';
      list.appendChild(el('p', 'plate-comments-empty', 'Comments are unavailable right now.'));
    });
  }

function whenLocal(ms) {
    if (typeof ms !== 'number') return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  /* ---------------- the profile pages (author pages) ---------------- */

  // #author=<discordId> — the profile page wears the edited record on top
  // of the catalog-derived hero (display name, bio, links), grows an
  // "Edit profile" button on your OWN page, and carries the guestbook —
  // profile comments, a different thing from buildplate comments.
  // The last profile record fetched per author — the Edit door opens the
  // editor with it even when the session arrived after the fetch.
  var profileCache = {};

  function enhanceAuthorView() {
    var m = /^#author=(\d+)/.exec(location.hash);
    if (!m) return;
    var authorId = m[1];
    var detail = document.getElementById('plate-detail');
    if (!detail) return;

    // Session-dependent bits run on EVERY pass (idempotent): the guestbook
    // form flips with the session, the Edit door appears on your own page.
    // The guestbook itself mounts independent of the profile record — an
    // author without plates still gets their profile page's comment wall.
    syncProfileGuestbook();
    mountEditDoor(authorId, profileCache[authorId]);
    mountProfileGuestbook(authorId, detail.querySelector('.plate-author-hero'));

    // The record overlay mounts once per render (the flag prevents fetch
    // storms from the observer's repeated passes).
    if (detail.querySelector('.plate-author-hero') === null) return;
    if (detail.dataset.profileMounting === '1') return;
    detail.dataset.profileMounting = '1';

    api('/api/profile/' + encodeURIComponent(authorId)).then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (payload) {
      var profile = payload && payload.profile;
      if (profile) profileCache[authorId] = profile;

      var hero = detail.querySelector('.plate-author-hero');
      var heroText = hero ? hero.lastElementChild : null; // the div after the avatar
      if (heroText) {
        // The display name overlay.
        var nameEl = heroText.querySelector('.plate-author-name');
        if (profile && profile.displayName && nameEl) nameEl.textContent = profile.displayName;

        // Bio and links live UNDER the profile identity — visible to
        // everyone, exactly like the user asked.
        if (profile && profile.bio && !heroText.querySelector('.plate-author-bio')) {
          var bio = el('p', 'plate-author-bio', profile.bio);
          bio.style.whiteSpace = 'pre-wrap';
          heroText.appendChild(bio);
        }
        if (profile && profile.links && !heroText.querySelector('.plate-author-links')) {
          var links = el('p', 'plate-author-links');
          profile.links.split(/\s+/).forEach(function (piece) {
            if (!piece) return;
            if (/^https?:\/\//i.test(piece)) {
              var link = el('a', null, piece.replace(/^https?:\/\//i, ''));
              link.href = piece;
              link.target = '_blank';
              link.rel = 'noopener';
              links.appendChild(link);
              links.appendChild(document.createTextNode(' '));
            } else {
              links.appendChild(document.createTextNode(piece + ' '));
            }
          });
          if (links.childNodes.length) heroText.appendChild(links);
        }
      }

      // The Edit door on your OWN page — the editor opens on click (the
      // cached record arrives with this fetch; the door itself may have
      // mounted already, idempotent either way).
      mountEditDoor(authorId, profile);
    }).catch(function () { /* offline: the catalog-derived profile stays */ });
  }

  /**
   * The "Edit profile" button on your own author page. Safe to call on
   * every sync — it never duplicates and adds nothing on other pages.
   */
  function mountEditDoor(authorId, profileRecord) {
    var detail = document.getElementById('plate-detail');
    if (!detail || !identity || identity.id !== authorId) return;
    if (detail.querySelector('.profile-edit-door')) return;
    // The door goes right under the hero on a full profile; on an empty
    // one (no plates yet) it goes right after the back link.
    var anchor = detail.querySelector('.plate-author-hero') || detail.querySelector('.plate-back') || detail.firstElementChild;
    if (!anchor || !anchor.parentNode) return;
    var doorRow = el('div', 'plate-moderation profile-edit-door');
    var edit = el('button', 'btn-panel btn-sm', 'Edit profile');
    edit.type = 'button';
    edit.addEventListener('click', function () { mountProfileEditor(profileRecord); });
    doorRow.appendChild(edit);
    anchor.parentNode.insertBefore(doorRow, anchor.nextSibling);
  }

  /** The profile editor — opens from the Edit button on your own page. */
  function mountProfileEditor(profileRecord) {
    var detail = document.getElementById('plate-detail');
    if (!detail) return;
    var existing = detail.querySelector('.profile-editor');
    if (existing) { existing.remove(); return; } // a second click closes it
    var profile = profileRecord || {};

    var wrap = el('div', 'profile-editor');
    wrap.appendChild(el('h3', 'profile-editor-title', 'Edit your profile'));

    var nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'profile-input';
    nameInput.maxLength = 64;
    nameInput.placeholder = 'Display name';
    nameInput.value = profile.displayName || '';

    var bioInput = document.createElement('textarea');
    bioInput.className = 'profile-input';
    bioInput.maxLength = 500;
    bioInput.rows = 3;
    bioInput.placeholder = 'Bio — what do you build?';
    bioInput.value = profile.bio || '';

    var linksInput = document.createElement('input');
    linksInput.type = 'text';
    linksInput.className = 'profile-input';
    linksInput.maxLength = 300;
    linksInput.placeholder = 'Links (one line)';
    linksInput.value = profile.links || '';

    var save = el('button', 'btn-panel btn-sm', 'Save profile');
    save.type = 'button';
    var status = el('p', 'profile-status');
    save.addEventListener('click', function () {
      save.disabled = true;
      status.textContent = 'Saving…';
      api('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: nameInput.value, bio: bioInput.value, links: linksInput.value }),
      })
        .then(function (res) {
          status.textContent = res.ok ? 'Saved — refresh to see it everywhere.' : 'Saving failed — try again.';
        })
        .catch(function () { status.textContent = 'Saving failed — the API is unreachable.'; })
        .then(function () { save.disabled = false; });
    });

    wrap.appendChild(nameInput);
    wrap.appendChild(bioInput);
    wrap.appendChild(linksInput);
    wrap.appendChild(save);
    wrap.appendChild(status);

    // Above everything the profile page shows: right under the identity
    // (the Edit door), before the plates and the guestbook.
    var anchor =
      detail.querySelector('.profile-edit-door') ||
      detail.querySelector('.plate-author-hero') ||
      detail.querySelector('.plate-back') ||
      detail.firstElementChild;
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
    } else {
      detail.appendChild(wrap);
    }
    wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /**
   * The guestbook under a profile — profile comments, not buildplate
   * comments. Both the login note and the write form are rendered; the
   * SYNC below shows whichever matches the session (a login completing
   * after the mount flips them without a reload).
   */
  function mountProfileGuestbook(authorId, hero) {
    var detail = document.getElementById('plate-detail');
    if (!detail || detail.querySelector('.profile-guestbook')) return;

    var wrap = el('section', 'plate-comments profile-guestbook');
    wrap.setAttribute('data-author', authorId);
    wrap.appendChild(el('h3', 'plate-comments-title', 'Profile comments'));
    var list = el('div', 'plate-comments-list');
    wrap.appendChild(list);

    var formWrap = el('div', 'plate-comments-form');

    // The logged-in form.
    var area = document.createElement('textarea');
    area.className = 'plate-comments-input guestbook-form';
    area.maxLength = 1000;
    area.placeholder = 'Say something about this builder…';
    area.rows = 3;
    var send = el('button', 'btn-panel btn-sm guestbook-send', 'Post comment');
    send.type = 'button';
    var status = el('p', 'plate-comments-status');
    send.addEventListener('click', function () {
      var body = area.value.trim();
      if (!body) { status.textContent = 'Write something first.'; return; }
      send.disabled = true;
      status.textContent = 'Posting…';
      api('/api/profile/' + encodeURIComponent(authorId) + '/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: body }),
      })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (comment) {
          area.value = '';
          status.textContent = '';
          appendComment(list, comment, '/api/profile/' + encodeURIComponent(comment.targetId) + '/comments/' + comment.id);
        })
        .catch(function () { status.textContent = 'Posting failed — try again.'; })
        .then(function () { send.disabled = false; });
    });
    formWrap.appendChild(area);
    formWrap.appendChild(send);
    formWrap.appendChild(status);

    // The anonymous note.
    var note = el('p', 'plate-comments-login guestbook-login');
    note.appendChild(document.createTextNode('Sign in with Discord to comment — '));
    var link = el('a', null, 'log in');
    link.href = API_BASE + '/auth/start';
    note.appendChild(link);
    formWrap.appendChild(note);

    wrap.appendChild(formWrap);
    // Under the user's buildplates: the guestbook goes at the very END of
    // the profile page, below their plate grid — not above it.
    detail.appendChild(wrap);
    syncProfileGuestbook();

    api('/api/profile/' + encodeURIComponent(authorId) + '/comments').then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (payload) {
      var comments = (payload && payload.comments) || [];
      if (!comments.length) {
        list.appendChild(el('p', 'plate-comments-empty', 'No profile comments yet — be the first.'));
        return;
      }
      comments.forEach(function (c) { appendComment(list, c, '/api/profile/' + encodeURIComponent(c.targetId) + '/comments/' + c.id); });
    }).catch(function () {
      list.appendChild(el('p', 'plate-comments-empty', 'Profile comments are unavailable right now.'));
    });
  }

  /**
   * Shows the guestbook write form or the login note, whichever matches
   * the session — runs at mount and again once the login verify lands,
   * so a page opened before logging in flips correctly.
   */
  function syncProfileGuestbook() {
    var book = document.querySelector('.profile-guestbook');
    if (!book) return;
    var form = book.querySelector('.guestbook-form');
    var sendBtn = book.querySelector('.guestbook-send');
    var login = book.querySelector('.guestbook-login');
    if (form) form.hidden = identity === null;
    if (sendBtn) sendBtn.hidden = identity === null;
    if (login) login.hidden = identity !== null;
  }

  function appendProfileComment(list, c) {
    var empty = list.querySelector('.plate-comments-empty');
    if (empty) empty.remove();
    var item = el('div', 'plate-comment');
    var head = el('div', 'plate-comment-head');
    var author = el('span', 'plate-comment-author', c.authorName || 'someone');
    if (c.discordId) {
      var door = document.createElement('a');
      door.href = '#author=' + encodeURIComponent(c.discordId);
      door.className = 'plate-comment-author';
      door.textContent = c.authorName || 'someone';
      author = door;
    }
    head.appendChild(author);
    head.appendChild(el('span', 'plate-comment-time', whenLocal(c.createdAt)));
    var profileDel = commentDeleteButton(c, item, '/api/profile/' + encodeURIComponent(c.targetId) + '/comments/' + c.id);
    if (profileDel) head.appendChild(profileDel);
    item.appendChild(head);
    item.appendChild(el('p', 'plate-comment-body', c.body || ''));
    list.appendChild(item);
  }

  /* ---------------- wiring: render passes ---------------- */

  var lastCommentsId = null;

  function afterRender() {
    refreshStats();
    var detail = document.getElementById('plate-detail');
    if (detail && !detail.hidden) {
      // PLATE comments, moderation and the edit panel live ONLY on a
      // plate's own detail view (.plate-detail-hero) — an author page or
      // the plain grid shows the cards (with their reaction counts) but
      // never a plate's comment wall. Profile comments are a different
      // feature mounted by enhanceAuthorView.
      var hero = detail.querySelector('.plate-detail-hero');
      if (hero !== null) {
        var chip = detail.querySelector('.plate-id-chip[data-copy-id]');
        var id = chip ? chip.getAttribute('data-copy-id') : null;
        if (id && id !== lastCommentsId && !detail.querySelector('.plate-comments')) {
          lastCommentsId = id;
          mountComments(id, hero);
        }
        if (id) lastCommentsId = id;
        mountPlateActions();
      }
    }
    enhanceAuthorView();
  }

  /* ------- report + edit, under a plate's detail actions ------- */

  function mountPlateActions() {
    var detail = document.getElementById('plate-detail');
    if (!detail || detail.hidden || detail.querySelector('.plate-moderation')) return;
    var chip = detail.querySelector('.plate-id-chip[data-copy-id]');
    var actions = detail.querySelector('.plate-detail-actions');
    if (!chip || !actions) return;
    var id = chip.getAttribute('data-copy-id');

    var row = el('div', 'plate-moderation');

    // Report — logged-in users, post-moderation's other half.
    var report = el('button', 'btn btn-secondary btn-sm', 'Report');
    report.type = 'button';
    report.title = 'Something wrong? The curators will look at it.';
    report.addEventListener('click', function () {
      if (!identity) { window.location.href = API_BASE + '/auth/start'; return; }
      var reason = window.prompt('Why are you reporting this buildplate?', '');
      if (reason === null) return;
      report.disabled = true;
      api('/api/plates/' + encodeURIComponent(id) + '/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason }),
      })
        .then(function (res) { return res.json().then(function (p) { return { status: res.status, payload: p }; }); })
        .then(function (result) {
          report.textContent = result.payload.status === 'already-reported' ? 'Already reported' : 'Reported';
        })
        .catch(function () {
          report.textContent = 'Report failed';
          report.disabled = false;
        });
    });
    row.appendChild(report);

    // Edit and Delete — the author (or an admin), from the catalog cache.
    var entry = catalogEntryFor(id);
    var isAuthor = identity !== null && entry !== null && entry.author && String(entry.author.discordId) === identity.id;
    var isAdmin = user !== null && (user.role === 'admin' || (identity && identity.id === '779242486186246155'));
    if ((isAuthor || isAdmin) && identity) {
      var edit = el('button', 'btn btn-secondary btn-sm', 'Edit');
      edit.type = 'button';
      edit.addEventListener('click', function () { mountEditPanel(id); });
      row.appendChild(edit);

      var del = el('button', 'btn btn-danger btn-sm', 'Delete');
      del.type = 'button';
      del.addEventListener('click', function () {
        if (!window.confirm('Delete this buildplate from the catalog? This cannot be undone.')) return;
        del.disabled = true;
        api('/api/plates/' + encodeURIComponent(id) + '/delete', { method: 'POST' })
          .then(function (res) {
            if (res.ok) window.location.hash = '';
            else del.disabled = false;
          })
          .catch(function () { del.disabled = false; });
      });
      row.appendChild(del);
    }

    actions.parentNode.insertBefore(row, actions.nextSibling);
  }

  function mountEditPanel(id) {
    var detail = document.getElementById('plate-detail');
    if (!detail || detail.querySelector('.plate-edit')) return;
    var panel = el('div', 'plate-edit profile-editor');
    panel.appendChild(el('h3', 'profile-editor-title', 'Edit this buildplate'));

    var name = document.createElement('input');
    name.type = 'text';
    name.className = 'profile-input';
    name.maxLength = 100;
    name.placeholder = 'Name';

    var description = document.createElement('textarea');
    description.className = 'profile-input';
    description.rows = 3;
    description.maxLength = 2000;
    description.placeholder = 'Description';

    var tags = document.createElement('input');
    tags.type = 'text';
    tags.className = 'profile-input';
    tags.placeholder = 'Tags, comma separated';

    var price = document.createElement('input');
    price.type = 'number';
    price.className = 'profile-input';
    price.min = '0';
    price.placeholder = 'Price in rubies (0 = free)';

    // Prefill from the catalog entry the page rendered from.
    C.loadCatalog(function () {
      var entry = C.catalogEntryFor(id);
      if (entry === null) return;
      name.value = entry.name || '';
      description.value = entry.description || '';
      tags.value = Array.isArray(entry.tags) ? entry.tags.join(', ') : '';
      price.value = typeof entry.price === 'number' ? entry.price : 0;
    });

    var save = el('button', 'btn-panel btn-sm', 'Save changes');
    save.type = 'button';
    var status = el('p', 'profile-status');
    save.addEventListener('click', function () {
      save.disabled = true;
      status.textContent = 'Saving…';
      api('/api/plates/' + encodeURIComponent(id), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.value,
          description: description.value,
          tags: tags.value.split(',').map(function (t) { return t.trim(); }).filter(function (t) { return t !== ''; }),
          price: Number(price.value) || 0,
        }),
      })
        .then(function (res) {
          status.textContent = res.ok ? 'Saved — refresh to see the change.' : 'Saving failed — try again.';
        })
        .catch(function () { status.textContent = 'Saving failed — the API is unreachable.'; })
        .then(function () { save.disabled = false; });
    });

    // The file and thumbnail replaces: plain file inputs, raw bytes up.
    var fileRow = el('div', 'plate-edit-files');
    var fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.buildplate';
    var fileBtn = el('button', 'btn btn-secondary btn-sm', 'Replace plate file');
    fileBtn.type = 'button';
    fileBtn.addEventListener('click', function () {
      if (fileInput.files && fileInput.files[0]) sendRaw('/api/plates/' + encodeURIComponent(id) + '/file', fileInput.files[0], fileBtn);
      else status.textContent = 'Pick a .buildplate file first.';
    });
    var thumbInput = document.createElement('input');
    thumbInput.type = 'file';
    thumbInput.accept = 'image/png';
    var thumbBtn = el('button', 'btn btn-secondary btn-sm', 'Replace thumbnail');
    thumbBtn.type = 'button';
    thumbBtn.addEventListener('click', function () {
      if (thumbInput.files && thumbInput.files[0]) sendRaw('/api/plates/' + encodeURIComponent(id) + '/thumbnail', thumbInput.files[0], thumbBtn);
      else status.textContent = 'Pick a PNG first.';
    });
    fileRow.appendChild(fileInput);
    fileRow.appendChild(fileBtn);
    fileRow.appendChild(thumbInput);
    fileRow.appendChild(thumbBtn);

    panel.appendChild(name);
    panel.appendChild(description);
    panel.appendChild(tags);
    panel.appendChild(price);
    panel.appendChild(save);
    panel.appendChild(status);
    panel.appendChild(fileRow);
    detail.appendChild(panel);
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function sendRaw(path, file, button) {
    button.disabled = true;
    api(path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
      .then(function (res) { return res.json().then(function (p) { return { status: res.status, payload: p }; }); })
      .then(function (result) {
        if (result.status === 200) window.location.reload();
        else button.disabled = false;
      })
      .catch(function () { button.disabled = false; });
  }

  C.mountConsent();

  // The catalog renderer (community.js) rebuilds the DOM on every hash
  // change — watch both containers and enhance whatever lands in them.
  // The observer must never chase its own tail: every paint the enhancer
  // does (reaction counts, mounted widgets) is a DOM mutation, which would
  // re-run afterRender, which fetches stats, which paints... an infinite
  // fetch storm. Mutations inside enhancer-owned widgets are filtered out;
  // community.js's own renders (the catalog cards, detail views, author
  // pages) are the only thing that re-triggers enhancement.
  function enhancerOwnedNode(node) {
    var element = node.nodeType === 1 ? node : node.parentElement;
    return !!element && !!element.closest && element.closest(
      '.plate-reactions, .plate-moderation, .plate-comments, .profile-guestbook, ' +
        '.profile-editor, .plate-edit, .cookie-consent, .more-by-author, #community-toolbar, .upload-note'
    );
  }

  var observer = new MutationObserver(function (mutations) {
    for (var i = 0; i < mutations.length; i++) {
      var mutation = mutations[i];
      if (mutation.target !== null && enhancerOwnedNode(mutation.target)) continue;
      afterRender();
      return;
    }
  });
  if (listRoot) observer.observe(listRoot, { childList: true, subtree: true });
  if (detailRoot) observer.observe(detailRoot, { childList: true, subtree: true });

  // Kick off: verify the token, paint the toolbar, enhance what is
  // already rendered (the loading state), and let the observer take
  // over from there.
  loadCatalog();
  verifyLogin(function () {
    renderToolbar();
    afterRender();
  });
})();
