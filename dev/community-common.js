/* ============================================================
   Community common — the shared core of the two community pages
   (community.html + community-hub.html).

   One place for: the API client (token, Authorization header), the
   session (identity + account record), the catalog cache, the small
   DOM toolkit and the cookie-consent note. The pages' own scripts
   (community-api.js, hub.js) consume window.ApaceCommunity instead
   of carrying private copies of all this — P1 of the community
   rework.

   Load order: this file first, then the page's own script.
   ============================================================ */
(function () {
  'use strict';

  var TOKEN_KEY = 'apaceLogin';

  /** Where the community website API lives — the bot's own domain. */
  var API_BASE = 'https://community.choroszcz.org';

  /* ---------------- the API client ---------------- */

  function getToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }

  function setToken(token) {
    try { localStorage.setItem(TOKEN_KEY, token); } catch (e) {}
  }

  function clearToken() {
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
  }

  /** fetch to the API with the session token attached. */
  function api(path, options) {
    options = options || {};
    var headers = options.headers || {};
    if (getToken()) headers['Authorization'] = 'Bearer ' + getToken();
    return fetch(API_BASE + path, Object.assign({}, options, { headers: headers }));
  }

  /* ---------------- the session ---------------- */

  /** The verified session: {identity, user} or null parts while pending. */
  var session = { identity: null, user: null };

  /**
   * Verifies the stored token against /auth/me. On success the session
   * holds the identity (id/name/avatar) and the account record
   * (discordId/role/restricted). An invalid token is dropped. Offline
   * keeps the token but leaves the session anonymous. `then` always
   * runs.
   */
  function verifySession(then) {
    if (!getToken()) {
      session.identity = null;
      session.user = null;
      then();
      return;
    }
    api('/auth/me')
      .then(function (res) {
        // A definitive rejection: the token itself is bad (signed with a
        // secret the server no longer has, or tampered) — drop it, the
        // sign-in button is the honest state. Everything else (5xx, the
        // bot mid-restart, a network blip) KEEPS the token: the next page
        // load retries and the session comes back on its own.
        if (res.status === 401) {
          clearToken();
          throw new Error('rejected');
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (payload) {
        session.identity = payload && payload.identity ? payload.identity : null;
        session.user = payload && payload.user ? payload.user : null;
      })
      .catch(function () {
        /* unreachable/bot restarting: keep the token, stay anonymous
           until the next successful verify */
      })
      .then(then);
  }

  /** True when the signed-in account is an admin (the owner always is). */
  function isAdmin() {
    return session.user !== null && session.user.role === 'admin';
  }

  // The OAuth pickup: #login=<token> → localStorage → scrub the fragment.
  (function pickUpLogin() {
    var m = /^#login=([^&]+)/.exec(location.hash);
    if (!m) return;
    try { setToken(decodeURIComponent(m[1])); } catch (e) {}
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  })();

  /* ---------------- the catalog cache ---------------- */

  /** The catalog the gallery renders from, fetched once per page. */
  var catalog = { plates: null };

  /** The raw index.json URL for this site branch (/dev preview or root). */
  function catalogUrl() {
    var branch = /^\/dev(?:\/|$)/.test(location.pathname) ? 'dev' : 'main';
    return 'https://raw.githubusercontent.com/ApaceProject/buildplates/' + branch + '/index.json';
  }

  /** One fetch per page load; `then` runs after it lands (or fails). */
  function loadCatalog(then) {
    if (catalog.plates !== null) {
      then();
      return;
    }
    fetch(catalogUrl(), { cache: 'no-cache' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (parsed) {
        catalog.plates = filterDeleted(parsed && parsed.plates ? parsed.plates : []);
      })
      .catch(function () {
        catalog.plates = [];
      })
      .then(then);
  }

  /* ---------------- the deletion tombstones ---------------- */

  /**
   * Deletions are instant for the API but not for the catalog: index.json
   * travels through caches, so a just-deleted plate keeps appearing for
   * a while. The browser that deleted it therefore remembers the ID
   * locally (the same storage the login token and the consent live in)
   * for one hour — filterDeleted() hides those IDs from every catalog
   * render, and after the hour the entry expires and the long-synced
   * catalog rules on its own.
   */
  var TOMBSTONE_KEY = 'apaceDeleted';
  var TOMBSTONE_TTL_MS = 60 * 60 * 1000;

  /** A plate id in tombstone form: alphanumerics, upper-case. */
  function tombstoneId(id) {
    return String(id).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }

  /** The live tombstones (id → deleted-at ms), pruned of expired ones. */
  function readTombstones() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(TOMBSTONE_KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') return {};
    var now = Date.now();
    var live = {};
    var expired = false;
    for (var key in raw) {
      var at = raw[key];
      if (typeof at === 'number' && now - at < TOMBSTONE_TTL_MS) live[key] = at;
      else expired = true;
    }
    if (expired) writeTombstones(live); // prune the storage in passing
    return live;
  }

  function writeTombstones(map) {
    try { localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(map)); }
    catch (e) { /* storage unavailable: the catalog just syncs the slow way */ }
  }

  /** Remembers that THIS browser deleted a plate — the deleting user's local copy of the deletion. */
  function rememberDeleted(id) {
    var key = tombstoneId(id);
    if (!key) return;
    var map = readTombstones();
    map[key] = Date.now();
    writeTombstones(map);
  }

  /** Drops tombstoned plates from a catalog array (idempotent, safe on anything). */
  function filterDeleted(catalogPlates) {
    if (!Array.isArray(catalogPlates)) return catalogPlates;
    var dead = readTombstones();
    var any = false;
    for (var k in dead) { any = true; break; }
    if (!any) return catalogPlates;
    return catalogPlates.filter(function (entry) {
      return !(entry && entry.id && dead[tombstoneId(entry.id)]);
    });
  }

  /** The catalog entry of a plate id (normalized), or null. */
  function catalogEntryFor(id) {
    if (catalog.plates === null) return null;
    var want = String(id).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    for (var i = 0; i < catalog.plates.length; i++) {
      var entry = catalog.plates[i];
      if (entry && entry.id && String(entry.id).replace(/[^A-Za-z0-9]/g, '').toUpperCase() === want) {
        return entry;
      }
    }
    return null;
  }

  /* ---------------- the DOM toolkit ---------------- */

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

  /* ---------------- the cookie-consent note ---------------- */

  /**
   * The consent note (the login token lives in localStorage — the EU
   * gets its "Got it"). Skipped when already consented.
   */
  function mountConsent(text) {
    var KEY = 'apaceCookieConsent';
    var already = false;
    try { already = localStorage.getItem(KEY) === 'ok'; } catch (e) { already = true; }
    if (already) return;
    var bar = el('div', 'cookie-consent');
    var note = el('span', null, text || 'This site keeps your Discord sign-in in your browser\u2019s local storage \u2014 nothing else, no third parties.');
    var ok = el('button', 'btn-panel btn-sm', 'Got it');
    ok.type = 'button';
    ok.addEventListener('click', function () {
      try { localStorage.setItem(KEY, 'ok'); } catch (e) {}
      bar.remove();
    });
    bar.appendChild(note);
    bar.appendChild(ok);
    document.body.appendChild(bar);
  }

  /* ---------------- the public surface ---------------- */

  window.ApaceCommunity = {
    API_BASE: API_BASE,
    api: api,
    getToken: getToken,
    setToken: setToken,
    clearToken: clearToken,
    session: session,
    verifySession: verifySession,
    isAdmin: isAdmin,
    catalog: catalog,
    loadCatalog: loadCatalog,
    catalogEntryFor: catalogEntryFor,
    rememberDeleted: rememberDeleted,
    filterDeleted: filterDeleted,
    el: el,
    when: when,
    mountConsent: mountConsent,
  };
})();
