/* ============================================================
   Creator Mod page (mod.html) — tabs + live "What's new".
   Pure vanilla, no dependencies (same pattern as features.js):
   - Tabs switch the in-page panels; deep links like
     mod.html#tab-adventures open the right tab on load.
     The Trigger Builder is deliberately NOT a tab-panel here —
     it is its own subpage (trigger-builder.html), reached via
     the tab bar link.
   - The Progress tab fetches the RAW README of the Creator Mod
     (cache-busted), extracts the "## What's new" section and
     re-renders the list. The static list already in the page is
     the no-JS / offline snapshot and stays if the fetch fails.
   ============================================================ */
(function () {
  'use strict';

  var README_URL  = 'https://raw.githubusercontent.com/ApaceProject/Apace-Creator-Mod/main/README.md';
  var README_LINK = 'https://github.com/ApaceProject/Apace-Creator-Mod#whats-new';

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

  // "## What's new" until the next "## " heading
  function extractWhatsNew(md) {
    var start = md.indexOf("## What's new");
    if (start === -1) { return ''; }
    var body = md.slice(start + 14);
    var next = body.indexOf('\n## ');
    if (next !== -1) { body = body.slice(0, next); }
    return body.trim();
  }

  function loadProgress() {
    var list = document.getElementById('modWhatsNew');
    var note = document.getElementById('modLiveNote');
    if (!list || !note || typeof fetch !== 'function') { return; }

    fetch(README_URL + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) { throw new Error('HTTP ' + res.status); }
        return res.text();
      })
      .then(function (md) {
        var section = extractWhatsNew(md);
        if (!section) { throw new Error("No What's new section"); }
        var html = renderLite(section);
        if (!html) { throw new Error('Empty section'); }
        // The static element is already a <ul>: if renderLite produced its
        // own wrapper <ul>, use only the inner <li> items.
        if (html.indexOf('<ul') === 0) {
          html = html.replace(/^<ul[^>]*>/, '').replace(/<\/ul>$/, '');
        }
        list.innerHTML = html;
        note.innerHTML = 'Pulled live just now from the <a href="' + README_LINK +
          '" target="_blank" rel="noopener">Creator Mod README</a> (' +
          new Date().toLocaleDateString() + ').';
      })
      .catch(function () {
        // Offline / rate limited: the static snapshot stays; say so.
        note.textContent = 'Showing the snapshot baked into the page — the live README could not be fetched. Read it on GitHub instead.';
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
