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

  // Where the community website API lives — HARDCODED to Apace's own
  // community domain (the Discord bot on Coolify). The site is Apace's,
  // not a repo anyone re-configures; a window.APACE_COMMUNITY_API_BASE
  // override exists purely for local development against a test harness.
  var API_BASE = ((typeof window.APACE_COMMUNITY_API_BASE === 'string' &&
    window.APACE_COMMUNITY_API_BASE) || 'https://community.choroszcz.org').replace(/\/+$/, '');

  var TOKEN_KEY = 'apaceLogin';
  var DEVICE_KEY = 'apaceDeviceKey';

  var listRoot = document.getElementById('community-plates');
  var detailRoot = document.getElementById('plate-detail');
  var toolbar = document.getElementById('community-toolbar');
  if (!listRoot && !detailRoot) return;

  /* ---------------- state ---------------- */

  var identity = null;        // {id, name, avatar} once verified
  var stats = {};             // id -> {fire, trophy, downloads, ...}
  var firedByMe = {};         // id -> true (optimistic, from the API responses)
  var trophiedByMe = {};

  /* ---------------- tiny helpers ---------------- */

  function api(path, options) {
    options = options || {};
    var headers = options.headers || {};
    if (getToken()) headers['Authorization'] = 'Bearer ' + getToken();
    return fetch(API_BASE + path, Object.assign({}, options, { headers: headers }));
  }

  function getToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }

  function clearToken() {
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
    identity = null;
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

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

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

  // The OAuth callback redirects to …community.html#login=<token> —
  // pick it up, store it, scrub the fragment (replaceState: no
  // history noise, no hashchange, the current view stays).
  (function pickUpLogin() {
    var m = /^#login=([^&]+)/.exec(location.hash);
    if (!m) return;
    var token = safeDecode(m[1]);
    if (token) {
      try { localStorage.setItem(TOKEN_KEY, token); } catch (e) {}
    }
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  })();

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  function verifyLogin(then) {
    if (!getToken()) { identity = null; then(); return; }
    api('/auth/me').then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (payload) {
      identity = payload && payload.identity ? payload.identity : null;
      if (!identity) clearToken();
    }).catch(function () {
      // Network hiccup: keep the token, stay effectively anonymous
      // until the next successful verify.
    }).then(then);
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
  }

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
    var note = el('p', 'upload-note', 'Uploading "' + file.name + '" to the curator review…');
    if (toolbar) toolbar.appendChild(note);
    api('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file
    }).then(function (res) {
      return res.json().then(function (payload) { return { status: res.status, payload: payload }; });
    }).then(function (result) {
      if (result.status === 202) {
        note.textContent = 'Sent — awaiting the curators\' approval. Watch the Discord; you get a DM the moment it lands.';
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
          appendComment(list, comment);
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
      comments.forEach(function (c) { appendComment(list, c); });
    }).catch(function () {
      list.textContent = '';
      list.appendChild(el('p', 'plate-comments-empty', 'Comments are unavailable right now.'));
    });
  }

  function appendComment(list, c) {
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
    head.appendChild(el('span', 'plate-comment-time', formatWhen(c.createdAt)));
    item.appendChild(head);
    item.appendChild(el('p', 'plate-comment-body', c.body || ''));
    list.appendChild(item);
  }

  function formatWhen(ms) {
    if (typeof ms !== 'number') return '';
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  /* ---------------- the profile overlay (author pages) ---------------- */

  // #author=<discordId> — overlay the edited profile (if any) on top of
  // the catalog-derived name, and offer the edit form on your OWN page
  // (first edit included: a null profile still gets the editor).
  function enhanceAuthorView() {
    var m = /^#author=(\d+)/.exec(location.hash);
    if (!m) return;
    var authorId = m[1];
    api('/api/profile/' + encodeURIComponent(authorId)).then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (payload) {
      var profile = payload && payload.profile;
      if (profile && profile.displayName) {
        // Overlay the edited display name over the catalog-derived hero.
        var h = document.querySelector('#plate-detail h2, #plate-detail h3');
        if (h) h.textContent = profile.displayName;
      }
      if (identity && identity.id === authorId) {
        mountProfileEditor(profile);
      }
    }).catch(function () { /* offline: the catalog-derived profile stays */ });
  }

  function mountProfileEditor(profileRecord) {
    var root = document.getElementById('plate-detail');
    if (!root || root.querySelector('.profile-editor')) return;
    var profile = profileRecord || {}; // first-time editors have no record yet

    var wrap = el('div', 'profile-editor');
    wrap.appendChild(el('h3', 'profile-editor-title', 'Your community profile'));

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
    linksInput.placeholder = 'Links (one line, e.g. https://github.com/you)';
    linksInput.value = profile.links || '';

    var save = el('button', 'btn-panel btn-sm');
    save.type = 'button';
    save.textContent = 'Save profile';
    var status = el('p', 'profile-status');
    save.addEventListener('click', function () {
      save.disabled = true;
      status.textContent = 'Saving…';
      api('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: nameInput.value,
          bio: bioInput.value,
          links: linksInput.value
        })
      }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        status.textContent = 'Saved — refresh to see it everywhere.';
      }).catch(function () {
        status.textContent = 'Saving failed — try again.';
      }).then(function () { save.disabled = false; });
    });

    wrap.appendChild(nameInput);
    wrap.appendChild(bioInput);
    wrap.appendChild(linksInput);
    wrap.appendChild(save);
    wrap.appendChild(status);
    root.appendChild(wrap);
  }

  /* ---------------- wiring: render passes ---------------- */

  var lastCommentsId = null;

  function afterRender() {
    refreshStats();
    // Comments + the profile editor only on the detail/author views.
    var detail = document.getElementById('plate-detail');
    if (detail && !detail.hidden) {
      var chip = detail.querySelector('.plate-id-chip[data-copy-id]');
      var id = chip ? chip.getAttribute('data-copy-id') : null;
      if (id && id !== lastCommentsId && !detail.querySelector('.plate-comments')) {
        lastCommentsId = id;
        mountComments(id, detail.querySelector('.plate-detail-hero'));
      }
      if (id) lastCommentsId = id;
    }
    enhanceAuthorView();
  }

  // The catalog renderer (community.js) rebuilds the DOM on every hash
  // change — watch both containers and enhance whatever lands in them.
  var observer = new MutationObserver(function () { afterRender(); });
  if (listRoot) observer.observe(listRoot, { childList: true, subtree: true });
  if (detailRoot) observer.observe(detailRoot, { childList: true, subtree: true });

  // Kick off: verify the token, paint the toolbar, enhance what is
  // already rendered (the loading state), and let the observer take
  // over from there.
  verifyLogin(function () {
    renderToolbar();
    afterRender();
  });
})();
