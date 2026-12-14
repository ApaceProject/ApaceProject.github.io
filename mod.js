/* ============================================================
   Creator Mod page (mod.html) — tabs + live "What's new".
   Pure vanilla, no dependencies (same pattern as features.js):
   - Tabs switch the in-page panels; deep links like
     mod.html#tab-adventures open the right tab on load.
     The Trigger Builder is deliberately NOT a tab-panel here —
     it is its own subpage (trigger-builder.html), reached via
     the tab bar link.
   - The Progress tab fetches the generated mod-stats.json (release
     notes + download count, refreshed hourly by the site-stats
     workflow — the README no longer carries a changelog) and renders
     the latest release notes. The static list already in the page is
     the no-JS / offline snapshot and stays if the fetch fails.
   ============================================================ */
(function () {
  'use strict';

  var RELEASES_URL = 'https://github.com/ApaceProject/Apace-Creator-Mod/releases';

  /* ---------------- tabs ---------------- */

  var tabs = Array.prototype.slice.call(document.querySelectorAll('.mod-tab[data-tab]'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('.tab-panel'));

  function tabIdOfPanel(panelId) {
    return panelId.replace(/^panel-/, 'tab-');
  }

  function activate(panelId, focus) {
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-tab') === panelId;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && focus) { t.focus(); }
    });
    panels.forEach(function (p) { p.hidden = (p.id !== panelId); });
  }

  tabs.forEach(function (t) {
    t.addEventListener('click', function () {
      activate(t.getAttribute('data-tab'), false);
    });
  });

  // Deep links: mod.html#tab-overview / #tab-adventures / #tab-docs / #tab-whatsnew
  function activateFromHash() {
    var m = /^#tab-(overview|adventures|docs|whatsnew)$/.exec(location.hash);
    if (m) { activate('panel-' + m[1], false); }
  }
  activateFromHash();
  window.addEventListener('hashchange', activateFromHash);

  /* ---------------- live progress ---------------- */

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Inline markdown: `code`, **bold**, [text](url)
  function inline(s) {
    var out = escapeHtml(s);
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return out;
  }

  // Tiny renderer for the section body: bullets become <li>, anything
  // else becomes a <p>. Headings inside the section are flattened.
  function renderLite(md) {
    var html = '';
    var inList = false;
    md.split('\n').forEach(function (raw) {
      var line = raw.trim();
      if (!line) { return; }
      var li = line.match(/^[*-]\s+(.*)$/);
      if (li) {
        if (!inList) { html += '<ul class="mod-whatsnew">'; inList = true; }
        html += '<li>' + inline(li[1]) + '</li>';
      } else {
        if (inList) { html += '</ul>'; inList = false; }
        var h = line.match(/^#{1,6}\s+(.*)$/);
        if (h) { html += '<h3>' + inline(h[1]) + '</h3>'; }
        else { html += '<p>' + inline(line) + '</p>'; }
      }
    });
    if (inList) { html += '</ul>'; }
    return html;
  }

  function loadProgress() {
    var list = document.getElementById('modWhatsNew');
    var note = document.getElementById('modLiveNote');
    if (!list || !note || typeof fetch !== 'function') { return; }

    fetch('mod-stats.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) { throw new Error('HTTP ' + res.status); }
        return res.json();
      })
      .then(function (stats) {
        if (!stats.notes) { throw new Error('No release notes'); }
        // Drop the release's own "## Scope" heading — the tab already
        // has a title; the meat starts with the intro paragraph.
        var body = String(stats.notes).replace(/^## [^\n]*\n+/, '');
        list.innerHTML = renderLite(body);
        note.innerHTML = 'Pulled live just now from the <a href="' + RELEASES_URL +
          '" target="_blank" rel="noopener">' + (stats.version || 'latest') +
          ' release notes</a> (' + new Date().toLocaleDateString() + ').';
      })
      .catch(function () {
        // Offline / stale file: the static snapshot stays; say so.
        note.textContent = 'Showing the snapshot baked into the page — the release notes could not be fetched. Read them on GitHub instead.';
      });
  }

  loadProgress();
})();

/* ---------------- download counter ---------------- */

// mod-stats.json is regenerated hourly by the "Refresh site stats"
// workflow — same pattern as contributors.json: the page never asks
// GitHub anything at runtime, so no rate limit can freeze the number.
// The chip ships hidden; a fetch failure just leaves the chips row
// without the counter (nothing stale, no empty rectangle).
(function () {
  'use strict';
  var chip = document.getElementById('mod-download-chip');
  if (!chip || typeof fetch !== 'function') { return; }
  fetch('mod-stats.json?t=' + Date.now(), { cache: 'no-store' })
    .then(function (res) {
      if (!res.ok) { throw new Error('HTTP ' + res.status); }
      return res.json();
    })
    .then(function (stats) {
      var n = Number(stats.downloads);
      // Zero or missing: show nothing rather than a lie.
      if (!n) { return; }
      chip.textContent = '↓ ' + n.toLocaleString('en-US') +
        (n === 1 ? ' download' : ' downloads');
      chip.hidden = false;
    })
    .catch(function () { /* the chips row is fine without the counter */ });
})();
