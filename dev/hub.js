/* ============================================================
   The Community Hub (community-hub.html) — the forum, your profile
   and the admin panel, backed by the community website API (the
   Discord bot's HTTP server). Same vanilla, defensive style as
   community.js / community-api.js: every field is checked before
   use, every user-typed string renders through textContent, and the
   API being unreachable degrades to friendly empty panels.

   Tabs:
     · Forum   — the feed of showcase posts (title, author, optional
                 linked plate, body, comments). Sign in to post or
                 comment; the author or an admin deletes.
     · Profile — your identity, your editable profile record
                 (display name, bio, links) and your account status.
     · Admin   — visible only to admins (the owner is born one):
                 the open report queue (dismiss / remove plate /
                 restrict the uploader) and the user list (roles and
                 restrictions).

   Login state comes through the SAME localStorage token the
   gallery's community-api.js uses — sign in once, both pages know.
   ============================================================ */
(function () {
  'use strict';

  var API_BASE = 'https://community.choroszcz.org';
  var TOKEN_KEY = 'apaceLogin';

  var toolbar = document.getElementById('hub-toolbar');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.hub-tab'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('.hub-panel'));
  var feed = document.getElementById('hub-forum-feed');
  var newPostBox = document.getElementById('hub-new-post');
  var profileBox = document.getElementById('hub-profile');
  var adminBox = document.getElementById('hub-admin');
  if (!feed || !profileBox) return;

  var identity = null; // {id, name, avatar}
  var user = null;     // {discordId, role, restricted, createdAt}

  /* ---------------- helpers (shared shape with community-api.js) ---------------- */

  function token() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }

  function api(path, options) {
    options = options || {};
    var headers = options.headers || {};
    if (token()) headers['Authorization'] = 'Bearer ' + token();
    return fetch(API_BASE + path, Object.assign({}, options, { headers: headers }));
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function when(ms) {
    var d = new Date(ms);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  // The OAuth pickup: #login=<token> → localStorage → scrub the fragment.
  (function pickUpLogin() {
    var m = /^#login=([^&]+)/.exec(location.hash);
    if (!m) return;
    try { localStorage.setItem(TOKEN_KEY, decodeURIComponent(m[1])); } catch (e) {}
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  })();

  /* ---------------- the toolbar ---------------- */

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
      chip.appendChild(avatar);
      chip.appendChild(el('span', null, identity.name || 'Signed in'));
      toolbar.appendChild(chip);
      var gallery = el('a', 'btn-panel btn-sm', 'Buildplates gallery');
      gallery.href = 'community.html';
      toolbar.appendChild(gallery);
      var out = el('button', 'btn btn-secondary btn-sm', 'Sign out');
      out.type = 'button';
      out.addEventListener('click', function () {
        try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
        identity = null;
        user = null;
        renderToolbar();
        renderProfile();
        renderFeed();
        syncAdminTab();
      });
      toolbar.appendChild(out);
    } else {
      var signIn = el('a', 'btn btn-discord btn-sm');
      signIn.href = API_BASE + '/auth/start';
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'btn-icon');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('fill', 'currentColor');
      path.setAttribute('d', 'M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z');
      svg.appendChild(path);
      signIn.appendChild(svg);
      signIn.appendChild(el('span', null, 'Sign in with Discord'));
      toolbar.appendChild(signIn);
      toolbar.appendChild(el('span', 'login-hint', 'to post, comment and upload'));
    }
  }

  /* ---------------- tabs ---------------- */

  function activateTab(name) {
    tabs.forEach(function (tab) { tab.classList.toggle('is-active', tab.getAttribute('data-hub-tab') === name); });
    panels.forEach(function (panel) { panel.classList.toggle('is-active', panel.getAttribute('data-hub-panel') === name); });
    try { localStorage.setItem('hubTab', name); } catch (e) {}
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () { activateTab(tab.getAttribute('data-hub-tab')); });
  });

  function syncAdminTab() {
    var adminTab = tabs.filter(function (t) { return t.getAttribute('data-hub-tab') === 'admin'; })[0];
    if (adminTab) adminTab.hidden = !(user !== null && user.role === 'admin');
  }

  /* ---------------- the forum ---------------- */

  function renderNewPostBox() {
    if (!newPostBox) return;
    newPostBox.textContent = '';
    newPostBox.hidden = identity === null;
    if (identity === null) return;
    newPostBox.appendChild(el('h3', 'hub-box-title', 'Share a build'));

    var title = document.createElement('input');
    title.type = 'text';
    title.className = 'profile-input';
    title.maxLength = 100;
    title.placeholder = 'Title (e.g. My desert outpost)';

    var body = document.createElement('textarea');
    body.className = 'profile-input';
    body.rows = 4;
    body.maxLength = 5000;
    body.placeholder = 'What did you build? How did you build it?';

    var plate = document.createElement('input');
    plate.type = 'text';
    plate.className = 'profile-input';
    plate.maxLength = 7;
    plate.placeholder = 'Community code (optional, e.g. DLY-0BN)';

    var send = el('button', 'btn-panel btn-sm', 'Post');
    send.type = 'button';
    var status = el('p', 'plate-comments-status');

    send.addEventListener('click', function () {
      var plateCode = plate.value.trim();
      send.disabled = true;
      status.textContent = 'Posting…';
      api('/api/forum/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.value, body: body.value, plateId: plateCode === '' ? null : plateCode }),
      })
        .then(function (res) { return res.json().then(function (payload) { return { status: res.status, payload: payload }; }); })
        .then(function (result) {
          if (result.status === 201) {
            title.value = '';
            body.value = '';
            plate.value = '';
            status.textContent = 'Posted.';
            renderFeed();
          } else {
            status.textContent = result.payload && result.payload.error ? result.payload.error : 'Posting failed — try again.';
          }
        })
        .catch(function () { status.textContent = 'Posting failed — the API is unreachable.'; })
        .then(function () { send.disabled = false; });
    });

    newPostBox.appendChild(title);
    newPostBox.appendChild(body);
    newPostBox.appendChild(plate);
    newPostBox.appendChild(send);
    newPostBox.appendChild(status);
  }

  function renderFeed() {
    if (!feed) return;
    feed.textContent = '';
    api('/api/forum/posts?limit=25')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (payload) {
        var posts = (payload && payload.posts) || [];
        renderNewPostBox();
        if (!posts.length) {
          var empty = el('div', 'feat-msg');
          empty.appendChild(el('p', null, identity ? 'No posts yet — yours can be the first.' : 'No posts yet. Sign in and be the first.'));
          feed.appendChild(empty);
          return;
        }
        posts.forEach(function (post) { feed.appendChild(postCard(post)); });
      })
      .catch(function () {
        feed.textContent = '';
        var msg = el('div', 'feat-msg');
        msg.appendChild(el('p', null, 'The forum is unavailable right now.'));
        feed.appendChild(msg);
      });
  }

  function postCard(post) {
    var card = el('article', 'hub-post');
    card.setAttribute('data-post-id', post.id);

    var head = el('div', 'hub-post-head');
    var author = el('span', 'plate-comment-author', post.authorName || 'someone');
    if (post.discordId) {
      author = el('a', 'plate-comment-author', post.authorName || 'someone');
      author.href = 'community.html#author=' + encodeURIComponent(post.discordId);
    }
    head.appendChild(author);
    head.appendChild(el('span', 'plate-comment-time', when(post.createdAt)));
    if (identity && post.discordId === identity.id) {
      var del = el('button', 'hub-post-delete', 'Delete');
      del.type = 'button';
      del.addEventListener('click', function () {
        del.disabled = true;
        api(`/api/forum/posts/${post.id}/delete`, { method: 'POST' })
          .then(function (res) { if (res.ok) renderFeed(); else del.disabled = false; })
          .catch(function () { del.disabled = false; });
      });
      head.appendChild(del);
    }
    card.appendChild(head);

    card.appendChild(el('h3', 'hub-post-title', post.title));

    if (post.plateId) {
      var link = el('a', 'hub-post-plate', post.plateId + ' ↗');
      link.href = 'community.html#' + encodeURIComponent(post.plateId);
      card.appendChild(link);
    }

    var bodyEl = el('p', 'hub-post-body', post.body || '');
    bodyEl.style.whiteSpace = 'pre-wrap';
    card.appendChild(bodyEl);

    // The comments fold out on demand — one button, one fetch.
    var toggle = el('button', 'btn btn-secondary btn-sm', 'Comments');
    toggle.type = 'button';
    var listWrap = el('div', 'hub-post-comments');
    listWrap.hidden = true;
    var loaded = false;

    toggle.addEventListener('click', function () {
      var open = !listWrap.hidden;
      listWrap.hidden = open;
      toggle.textContent = open ? 'Comments' : 'Comments ▾';
      if (!open && !loaded) {
        loaded = true;
        renderComments(listWrap, post.id);
      }
    });
    card.appendChild(toggle);
    card.appendChild(listWrap);
    return card;
  }

  function renderComments(wrap, postId) {
    wrap.textContent = '';
    api(`/api/forum/posts/${postId}`)
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (payload) {
        var comments = (payload && payload.comments) || [];
        if (!comments.length) {
          wrap.appendChild(el('p', 'plate-comments-empty', 'No comments yet.'));
        }
        comments.forEach(function (c) {
          var item = el('div', 'plate-comment');
          var head = el('div', 'plate-comment-head');
          var author = el('span', 'plate-comment-author', c.authorName || 'someone');
          head.appendChild(author);
          head.appendChild(el('span', 'plate-comment-time', when(c.createdAt)));
          item.appendChild(head);
          item.appendChild(el('p', 'plate-comment-body', c.body || ''));
          wrap.appendChild(item);
        });
        if (identity) {
          var area = document.createElement('textarea');
          area.className = 'plate-comments-input';
          area.rows = 2;
          area.maxLength = 1000;
          area.placeholder = 'Add a comment…';
          var send = el('button', 'btn-panel btn-sm', 'Post comment');
          send.type = 'button';
          send.addEventListener('click', function () {
            if (area.value.trim() === '') return;
            send.disabled = true;
            api(`/api/forum/posts/${postId}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ body: area.value }),
            })
              .then(function (res) {
                if (res.ok) { area.value = ''; renderComments(wrap, postId); }
                else send.disabled = false;
              })
              .catch(function () { send.disabled = false; });
          });
          wrap.appendChild(area);
          wrap.appendChild(send);
        }
      })
      .catch(function () {
        wrap.appendChild(el('p', 'plate-comments-empty', 'Comments are unavailable right now.'));
      });
  }

  /* ---------------- my profile ---------------- */

  function renderProfile() {
    if (!profileBox) return;
    profileBox.textContent = '';
    if (identity === null) {
      var signIn = el('div', 'feat-msg');
      signIn.appendChild(el('p', null, 'Sign in with Discord to see and edit your profile.'));
      var link = el('a', 'btn btn-discord btn-lg', 'Sign in with Discord');
      link.href = API_BASE + '/auth/start';
      signIn.appendChild(link);
      profileBox.appendChild(signIn);
      return;
    }

    var head = el('div', 'hub-profile-head');
    var avatar = document.createElement('img');
    avatar.className = 'login-avatar';
    avatar.src = identity.avatar || '';
    avatar.alt = '';
    avatar.width = 48;
    avatar.height = 48;
    head.appendChild(avatar);
    var who = el('div');
    who.appendChild(el('h3', 'hub-profile-name', identity.name || 'You'));
    var idLine = el('p', 'plate-comment-time', 'Discord ID ' + identity.id);
    who.appendChild(idLine);
    if (user !== null) {
      var statusBits = [];
      if (user.role === 'admin') statusBits.push('admin');
      if (user.restricted && Object.keys(user.restricted).length) {
        statusBits.push('restricted: ' + Object.keys(user.restricted).join(', '));
      }
      if (statusBits.length) who.appendChild(el('p', 'hub-profile-status', statusBits.join(' · ')));
    }
    head.appendChild(who);
    profileBox.appendChild(head);

    // The editable profile record.
    api('/api/profile/' + encodeURIComponent(identity.id))
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (payload) {
        var profile = (payload && payload.profile) || {};
        var box = el('div', 'profile-editor');
        box.appendChild(el('h3', 'profile-editor-title', 'Your community profile'));

        var name = document.createElement('input');
        name.type = 'text';
        name.className = 'profile-input';
        name.maxLength = 64;
        name.placeholder = 'Display name';
        name.value = profile.displayName || '';

        var bio = document.createElement('textarea');
        bio.className = 'profile-input';
        bio.rows = 3;
        bio.maxLength = 500;
        bio.placeholder = 'Bio — what do you build?';
        bio.value = profile.bio || '';

        var links = document.createElement('input');
        links.type = 'text';
        links.className = 'profile-input';
        links.maxLength = 300;
        links.placeholder = 'Links (one line)';
        links.value = profile.links || '';

        var save = el('button', 'btn-panel btn-sm', 'Save profile');
        save.type = 'button';
        var status = el('p', 'profile-status');
        save.addEventListener('click', function () {
          save.disabled = true;
          status.textContent = 'Saving…';
          api('/api/profile', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName: name.value, bio: bio.value, links: links.value }),
          })
            .then(function (res) {
              status.textContent = res.ok ? 'Saved.' : 'Saving failed — try again.';
            })
            .catch(function () { status.textContent = 'Saving failed — the API is unreachable.'; })
            .then(function () { save.disabled = false; });
        });

        box.appendChild(name);
        box.appendChild(bio);
        box.appendChild(links);
        box.appendChild(save);
        box.appendChild(status);
        profileBox.appendChild(box);

        var mine = el('p', 'small-note');
        var mineLink = el('a', null, 'Your buildplates →');
        mineLink.href = 'community.html#author=' + encodeURIComponent(identity.id);
        mine.appendChild(mineLink);
        profileBox.appendChild(mine);
      })
      .catch(function () {
        var msg = el('p', 'plate-comments-empty', 'The profile service is unreachable right now.');
        profileBox.appendChild(msg);
      });
  }

  /* ---------------- the admin panel ---------------- */

  function renderAdmin() {
    if (!adminBox) return;
    adminBox.textContent = '';
    if (user === null || user.role !== 'admin') {
      adminBox.appendChild(el('p', 'plate-comments-empty', 'Admins only.'));
      return;
    }

    // The report queue.
    var reports = el('div', 'hub-box');
    reports.appendChild(el('h3', 'hub-box-title', 'Open reports'));
    var queue = el('div');
    queue.id = 'admin-report-queue';
    reports.appendChild(queue);
    adminBox.appendChild(reports);

    api('/api/admin/reports')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (payload) {
        var list = (payload && payload.reports) || [];
        if (!list.length) {
          queue.appendChild(el('p', 'plate-comments-empty', 'Nothing to review — the queue is empty.'));
          return;
        }
        list.forEach(function (report) { queue.appendChild(reportRow(report)); });
      })
      .catch(function () {
        queue.appendChild(el('p', 'plate-comments-empty', 'The report queue is unreachable.'));
      });

    // The users list.
    var users = el('div', 'hub-box');
    users.appendChild(el('h3', 'hub-box-title', 'Accounts'));
    var usersWrap = el('div');
    users.appendChild(usersWrap);
    adminBox.appendChild(users);

    api('/api/admin/users')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (payload) {
        var list = (payload && payload.users) || [];
        if (!list.length) {
          usersWrap.appendChild(el('p', 'plate-comments-empty', 'No accounts yet.'));
          return;
        }
        list.forEach(function (account) { usersWrap.appendChild(userRow(account)); });
      })
      .catch(function () {
        usersWrap.appendChild(el('p', 'plate-comments-empty', 'The account list is unreachable.'));
      });
  }

  function reportRow(report) {
    var row = el('div', 'hub-admin-row');
    var text = el('div', 'hub-admin-row-main');
    text.appendChild(el('strong', null, report.plateId + (report.reason ? ' — ' + report.reason : '')));
    var meta = el('p', 'plate-comment-time', '#' + report.id + ' · reported ' + when(report.createdAt) + ' · by ' + report.reporterId);
    text.appendChild(meta);
    row.appendChild(text);

    var actions = el('div', 'hub-admin-actions');
    var dismiss = el('button', 'btn btn-secondary btn-sm', 'Dismiss');
    dismiss.type = 'button';
    dismiss.addEventListener('click', function () {
      resolveReport(report, 'dismiss', null);
    });
    actions.appendChild(dismiss);

    var remove = el('button', 'btn btn-danger btn-sm', 'Remove plate');
    remove.type = 'button';
    remove.addEventListener('click', function () {
      resolveReport(report, 'remove', null);
    });
    actions.appendChild(remove);

    var restrictSelect = document.createElement('select');
    restrictSelect.className = 'profile-input';
    [
      ['upload', 'Remove + block uploads'],
      ['comment', 'Remove + block comments'],
      ['suspended', 'Remove + suspend account'],
    ].forEach(function (pair) {
      var option = document.createElement('option');
      option.value = pair[0];
      option.textContent = pair[1];
      restrictSelect.appendChild(option);
    });
    actions.appendChild(restrictSelect);

    var removeRestrict = el('button', 'btn btn-danger btn-sm', 'Apply');
    removeRestrict.type = 'button';
    removeRestrict.addEventListener('click', function () {
      resolveReport(report, 'remove', restrictSelect.value);
    });
    actions.appendChild(removeRestrict);

    row.appendChild(actions);
    return row;
  }

  function resolveReport(report, action, restrictUploader) {
    api(`/api/admin/reports/${report.id}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: action, restrictUploader: restrictUploader }),
    })
      .then(function (res) { if (res.ok) renderAdmin(); })
      .catch(function () {});
  }

  function userRow(account) {
    var row = el('div', 'hub-admin-row');
    var text = el('div', 'hub-admin-row-main');
    text.appendChild(el('strong', null, account.discordId));
    var flags = Object.keys(account.restricted || {});
    var meta = el('p', 'plate-comment-time', account.role + (flags.length ? ' · restricted: ' + flags.join(', ') : ''));
    text.appendChild(meta);
    row.appendChild(text);

    var actions = el('div', 'hub-admin-actions');

    var kind = document.createElement('select');
    kind.className = 'profile-input';
    ['upload', 'comment', 'suspended', 'none'].forEach(function (value) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = value === 'none' ? 'lift all restrictions' : 'restrict ' + value;
      kind.appendChild(option);
    });
    kind.value = 'upload';
    actions.appendChild(kind);

    var apply = el('button', 'btn btn-secondary btn-sm', 'Apply');
    apply.type = 'button';
    apply.addEventListener('click', function () {
      var flags = {};
      if (kind.value !== 'none') flags[kind.value] = true;
      api(`/api/admin/users/${account.discordId}/restrictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(flags),
      })
        .then(function (res) { if (res.ok) renderAdmin(); })
        .catch(function () {});
    });
    actions.appendChild(apply);

    // Admins appoint admins; the owner is protected server-side.
    var role = el('button', 'btn btn-secondary btn-sm', account.role === 'admin' ? 'Demote' : 'Make admin');
    role.type = 'button';
    role.addEventListener('click', function () {
      api(`/api/admin/users/${account.discordId}/role`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: account.role === 'admin' ? 'user' : 'admin' }),
      })
        .then(function (res) { if (res.ok) renderAdmin(); })
        .catch(function () {});
    });
    actions.appendChild(role);

    row.appendChild(actions);
    return row;
  }

  /* ---------------- the cookie-consent note ---------------- */

  // Same note the gallery wears (community-api.js): the login token lives
  // in localStorage, which needs a visible consent in the EU.
  (function mountConsent() {
    var KEY = 'apaceCookieConsent';
    var already = false;
    try { already = localStorage.getItem(KEY) === 'ok'; } catch (e) { already = true; }
    if (already) return;
    var bar = el('div', 'cookie-consent');
    var text = el('span', null, 'This site keeps your Discord sign-in in your browser\u2019s local storage — nothing else, no third parties.');
    var ok = el('button', 'btn-panel btn-sm', 'Got it');
    ok.type = 'button';
    ok.addEventListener('click', function () {
      try { localStorage.setItem(KEY, 'ok'); } catch (e) {}
      bar.remove();
    });
    bar.appendChild(text);
    bar.appendChild(ok);
    document.body.appendChild(bar);
  })();

  /* ---------------- boot ---------------- */

  if (token()) {
    api('/auth/me')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (payload) {
        if (payload && payload.identity) {
          identity = payload.identity;
          user = payload.user || null;
        } else {
          try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
        }
      })
      .catch(function () { /* offline: stay anonymous until it works */ })
      .then(boot);
  } else {
    boot();
  }

  function boot() {
    renderToolbar();
    syncAdminTab();
    renderFeed();
    renderProfile();
    renderAdmin();
    var savedTab = null;
    try { savedTab = localStorage.getItem('hubTab'); } catch (e) {}
    var valid = tabs.some(function (tab) { return tab.getAttribute('data-hub-tab') === savedTab; });
    activateTab(valid && (savedTab !== 'admin' || (user && user.role === 'admin')) ? savedTab : 'forum');
  }
})();
