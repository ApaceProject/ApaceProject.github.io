/* ============================================================
   "Who makes Apace?" — live contributor cards from the GitHub API.
   Pure vanilla, no dependencies: fetch + localStorage cache.
   - Queries the contributors endpoint of every ApaceProject repo
     (unauthenticated — no tokens) and aggregates the totals per
     user, sorted by contributions, descending.
   - Caches the aggregated list in localStorage under
     "apace-contributors-v1" with a 6 h TTL. When the API is
     unreachable (rate limit / offline) a stale cache of any age is
     shown and subtly marked; with no cache at all the section
     falls back to a friendly message. The static "Full contributor
     stats on GitHub" link under the grid always works.
   ============================================================ */
(function () {
  'use strict';

  const ORG = 'ApaceProject';
  const REPOS = ['Apace', 'Apace-Launcher', 'Apace-Creator-Mod', 'ApaceProject.github.io'];
  const CACHE_KEY = 'apace-contributors-v1';
  const CACHE_TTL = 6 * 60 * 60 * 1000; // 6 h, in ms

  // contributors.js is deferred, so the container always exists by now.
  const root = document.getElementById('apace-contributors');
  if (!root) return;

  /* ---------------- helpers ---------------- */

  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  // Drop malformed entries and coerce the counters to numbers, so a
  // truncated or hand-edited cache can never break rendering.
  const sanitize = (users) => (Array.isArray(users) ? users : [])
    .filter((u) => u && typeof u.login === 'string' &&
      typeof u.avatar_url === 'string' && typeof u.html_url === 'string')
    .map((u) => ({
      login: u.login,
      avatar_url: u.avatar_url,
      html_url: u.html_url,
      contributions: Number(u.contributions) || 0
    }));

  const readCache = () => {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (e) { return null; }
  };

  // Storage can throw (private mode, quota) — fetching still works without it.
  const writeCache = (users) => {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), users })); } catch (e) {}
  };

  const isFresh = (cache) => !!cache && Array.isArray(cache.users) &&
    (Date.now() - cache.t) < CACHE_TTL;

  /* ---------------- fetching + aggregation ---------------- */

  // Rate limits (403/429) and network errors throw -> failure path.
  // A missing/renamed repo (404) simply contributes nothing.
  const fetchRepo = async (repo) => {
    const res = await fetch('https://api.github.com/repos/' + ORG + '/' + repo + '/contributors?per_page=100');
    if (res.status === 404) return [];
    if (!res.ok) throw new Error('HTTP ' + res.status + ' on ' + repo);
    return res.json();
  };

  // Sum every user's contributions across all repos (keeping their
  // avatar and profile URL); sorting happens at render time.
  const fetchAll = async () => {
    const lists = await Promise.all(REPOS.map(fetchRepo));
    const totals = new Map();
    for (const list of lists) {
      for (const u of list) {
        if (!u || !u.login) continue;
        const entry = totals.get(u.login) ||
          { login: u.login, avatar_url: u.avatar_url, html_url: u.html_url, contributions: 0 };
        entry.contributions += Number(u.contributions) || 0;
        totals.set(u.login, entry);
      }
    }
    return [...totals.values()];
  };

  /* ---------------- rendering ---------------- */

  // Permanent per-user annotations, applied at render time so they also
  // show up on cached data (never stored in the localStorage cache).
  const NOTES = {
    BitcoderCZ: 'Creator of Solace — the original architecture Apace grew ' +
      'from. These commits are Solace work, made before the Apace split.',
    KotPasztet: 'Founder of the Apace project — created it from day one and ' +
      'still leads and develops it to this day.'
  };

  const cardHtml = (u) => '' +
    '<a class="contrib-card" href="' + escapeHtml(u.html_url) + '" target="_blank" rel="noopener">' +
      '<img class="contrib-avatar" src="' + escapeHtml(u.avatar_url) + '"' +
        ' alt="' + escapeHtml(u.login) + ' avatar" loading="lazy" width="72" height="72"' +
        ' referrerpolicy="no-referrer">' +
      '<span class="contrib-login">' + escapeHtml(u.login) + '</span>' +
      '<span class="contrib-count">' + u.contributions.toLocaleString('en-US') +
        '<span class="contrib-count-label">commits</span></span>' +
      (NOTES[u.login]
        ? '<span class="contrib-note">' + escapeHtml(NOTES[u.login]) + '</span>'
        : '') +
    '</a>';

  const renderCards = (users, isStale) => {
    const sorted = [...users].sort((a, b) => b.contributions - a.contributions);
    root.innerHTML =
      '<div class="contrib-grid">' + sorted.map(cardHtml).join('') + '</div>' +
      (isStale ? '<p class="contrib-cached">Showing cached data &mdash; GitHub was unreachable just now.</p>' : '');
  };

  // Friendly failure: the static "Full contributor stats on GitHub"
  // link below the grid (in index.html) still gives the user a way in.
  const renderFailure = () => {
    root.innerHTML =
      '<div class="contrib-msg"><p>Couldn&rsquo;t load contributors right now &mdash; see the link below.</p></div>';
  };

  /* ---------------- orchestration ---------------- */

  const load = async () => {
    try {
      const users = await fetchAll();
      if (!users.length) throw new Error('no contributor data returned');
      writeCache(users);
      renderCards(users, false);
    } catch (err) {
      console.warn('Apace contributors: ' + err);
      // A stale cache (any age) beats an empty section — mark it.
      const cached = sanitize((readCache() || {}).users);
      if (cached.length) renderCards(cached, true);
      else renderFailure();
    }
  };

  // Fresh cache -> render it and skip the network entirely.
  const cached = readCache();
  if (cached && isFresh(cached) && sanitize(cached.users).length) {
    renderCards(sanitize(cached.users), false);
    return;
  }
  load();
})();
