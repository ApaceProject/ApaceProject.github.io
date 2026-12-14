/* ============================================================
   "Who makes Apace?" — contributor cards from contributors.json.
   Pure vanilla, no dependencies.

   The data is a static file in this repository, refreshed by the
   "Refresh contributors" workflow (.github/workflows/
   contributors.yml) roughly every hour with an authenticated token.
   Browsers used to call the GitHub API directly — anonymous, 60/h per
   IP — and rate-limited into stale, frozen numbers; the page now asks
   GitHub nothing at runtime, so the cards update within an hour of
   the counts changing and never freeze.
   ============================================================ */
(function () {
  'use strict';

  // contributors.js is deferred, so the container always exists by now.
  const root = document.getElementById('apace-contributors');
  if (!root) return;

  /* ---------------- helpers ---------------- */

  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  // Drop malformed entries and coerce the counters to numbers, so a
  // truncated or hand-edited file can never break rendering.
  const sanitize = (users) => (Array.isArray(users) ? users : [])
    .filter((u) => u && typeof u.login === 'string' &&
      typeof u.avatar_url === 'string' && typeof u.html_url === 'string')
    .map((u) => ({
      login: u.login,
      avatar_url: u.avatar_url,
      html_url: u.html_url,
      contributions: Number(u.contributions) || 0
    }));

  /* ---------------- rendering ---------------- */

  // Permanent per-user annotations.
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

  const renderCards = (users) => {
    const sorted = [...users].sort((a, b) => b.contributions - a.contributions);
    root.innerHTML =
      '<div class="contrib-grid">' + sorted.map(cardHtml).join('') + '</div>';
  };

  // Friendly failure: the static "Full contributor stats on GitHub"
  // link below the grid (in index.html) still gives the user a way in.
  const renderFailure = () => {
    root.innerHTML =
      '<div class="contrib-msg"><p>Couldn&rsquo;t load contributors right now &mdash; see the link below.</p></div>';
  };

  /* ---------------- orchestration ---------------- */

  fetch('contributors.json')
    .then((res) => {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' on contributors.json');
      return res.json();
    })
    .then((users) => {
      const clean = sanitize(users);
      if (!clean.length) throw new Error('no contributor data in the file');
      renderCards(clean);
    })
    .catch((err) => {
      console.warn('Apace contributors: ' + err);
      renderFailure();
    });
})();
