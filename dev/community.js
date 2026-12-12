/* ============================================================
   Community Buildplates (community.html + index.html) — renders
   the cards from the community catalog the Discord bot publishes
   to the public GitHub catalog repo, read anonymously via raw
   URLs. Pure vanilla, no dependencies (same pattern as features.js
   / contributors.js / mod.js).
   - Two pages use this script:
     · community.html renders the whole catalog into
       #community-plates — AND, when the URL hash names a community
       ID (community.html#DLY-0BN), swaps the whole section into a
       detail view for that ONE plate: the plate featured big at
       the top (preview render, every fact, copy-code and download
       actions), a small scrollable strip of the other plates
       below, and a "View all" door at the bottom. Hash changes
       re-route (back/forward buttons included); leaving the hash
       restores the full grid.
     · the home page (index.html) renders a short preview into
       #community-preview — the first few cards plus one "browse
       all" door to the full page. Same renderer, same fetch, same
       fallbacks in both modes.
   - Catalog location: the GitHub repo named in CATALOG_REPO below
     (must match the bot's GITHUB_REPO — the bot writes the repo via
     the GitHub API). The catalog lives at <branch>/index.json in
     that repo, fetched from raw.githubusercontent.com, so the site
     branch is detected from the page URL: the dev preview is served
     under /dev/ ('/dev' or '/dev/...' → 'dev'), the production site
     at the root (anything else → 'main').
   - The catalog is fetched with cache: 'no-cache' so newly approved
     plates show up without a hard reload.
   - Fallback: if the fetch fails (network error, non-OK status such
     as 404 while the catalog is not yet published, invalid JSON)
     the page renders the same state as an empty catalog and logs
     one console warning — it never crashes.
   - One card per plate: thumbnail (the catalog's file/thumbnail
     fields are absolute https raw URLs; site-relative values also
     work — spec §4; a placeholder when null/missing/broken), name,
     type badge (buildplate / adventure / both), description, tags,
     author line with the author's small Discord avatar, price in
     rubies when > 0, the ID as a copyable chip (click → copy,
     brief "Copied!" feedback, clipboard API failure falls back to a
     hidden textarea) and a Download button (entry.file resolved like
     the thumbnail). The thumbnail and the name are links to the
     plate's detail view (community.html#<ID>).
   - Unknown/missing fields — and unknown future fields, on
     any schemaVersion — never break rendering: every field is
     checked before use and unknown entry properties are
     simply ignored.
   ============================================================ */
(function () {
  'use strict';

  // The GitHub catalog repo the Discord bot publishes the community
  // catalog (and the plate files/thumbnails) to. Must match the bot's
  // GITHUB_REPO. The catalog lives at <branch>/index.json in that repo,
  // read anonymously via raw URLs.
  var CATALOG_REPO = 'ApaceProject/buildplates';
  var RAW_BASE = 'https://raw.githubusercontent.com/' + CATALOG_REPO;
  var DISCORD_URL = 'https://discord.gg/5K8HJukMSX';

  // Same cube the site's "Build in vanilla" card uses.
  var PLACEHOLDER_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
    '<path fill="currentColor" fill-rule="evenodd" d="M8 1l7 4.2v5.6L8 15 1 10.8V5.2L8 1zm0 3L4 6.4v3.2L8 12l4-2.4V6.4L8 4z"/></svg>';

  var TYPE_LABEL = {
    buildplate: 'Buildplate',
    adventure: 'Adventure',
    both: 'Build + adventure'
  };

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  var listRoot = document.getElementById('community-plates');
  // Home-page preview mode: index.html's #community-preview container.
  // Renders the first few cards + a "browse all" door, nothing else.
  var PREVIEW = false;
  if (!listRoot) {
    listRoot = document.getElementById('community-preview');
    PREVIEW = !!listRoot;
  }

  // Detail-view containers — only community.html has them.
  var detailRoot = document.getElementById('plate-detail');
  var listWrap = document.getElementById('community-list');
  var kickerEl = document.getElementById('community-kicker');
  var titleEl = document.getElementById('community-title');
  var subEl = document.getElementById('community-sub');

  if (!listRoot && !detailRoot) return;
  var PREVIEW_CARDS = 3;
  var STRIP_CARDS = 12;

  // The whole catalog once fetched (null while loading, [] on failure).
  var plates = [];
  // The plate whose detail view is open (null = the full grid is shown).
  var currentDetail = null;
  // The grid has been rendered at least once (do not re-render it when
  // only toggling between hidden list / detail).
  var listRendered = false;
  // Original section heading texts, saved while a detail view is open.
  var originals = null;

  /* ---------------- helpers ---------------- */

  // Site branch from the page URL: the dev preview is served under
  // /dev/ ('/dev' or '/dev/...'), the production site at the root.
  function detectBranch() {
    return /^\/dev(?:\/|$)/.test(location.pathname) ? 'dev' : 'main';
  }

  // <RAW_BASE>/<branch>/index.json — the raw URL of the catalog the
  // bot publishes to the GitHub repo, e.g.
  // https://raw.githubusercontent.com/ApaceProject/buildplates/dev/index.json
  function catalogUrl() {
    return RAW_BASE + '/' + detectBranch() + '/index.json';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function str(v) {
    return (typeof v === 'string' && v) ? v : null;
  }

  // Spec §4: absolute URL if it starts with http, else site-relative —
  // the catalog's file/thumbnail fields are absolute https raw URLs
  // and pass through unchanged; a site-relative value (if one ever
  // shows up) still resolves against the page URL.
  function resolveUrl(url) {
    if (typeof url !== 'string' || !url) return null;
    if (/^https?:\/\//i.test(url)) return url;
    try { return new URL(url, document.baseURI).href; } catch (e) { return null; }
  }

  // Community IDs as the bot mints them: 6 chars [A-Z0-9] shown as
  // XXX-XXX. Any typed form normalizes (dashes/spaces stripped,
  // uppercased) — `dly0bn` and `DLY 0BN` are DLY-0BN. Returns null
  // when the input cannot be an ID.
  function normalizePlateId(input) {
    if (typeof input !== 'string') return null;
    var stripped = input.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (stripped.length !== 6) return null;
    return stripped.slice(0, 3) + '-' + stripped.slice(3);
  }

  // The plate the URL hash names (community.html#DLY-0BN), or null.
  function hashPlateId() {
    var hash = location.hash;
    if (!hash || hash.length < 2) return null;
    var raw;
    try { raw = decodeURIComponent(hash.slice(1)); } catch (e) { raw = hash.slice(1); }
    return normalizePlateId(raw);
  }

  function findEntry(id) {
    for (var i = 0; i < plates.length; i++) {
      if (isPlainObject(plates[i]) && normalizePlateId(plates[i].id) === id) return plates[i];
    }
    return null;
  }

  function formatBytes(n) {
    if (typeof n !== 'number') return null;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  // '2026-12-10T08:00:00.000Z' -> 'Dec 10, 2026' (site language is English).
  function formatDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(iso) || '');
    if (!m) return null;
    return MONTHS[parseInt(m[2], 10) - 1] + ' ' + parseInt(m[3], 10) + ', ' + m[1];
  }

  /* ---------------- rendering: the list cards ---------------- */

  // Outer thumbnail markup — tag 'div' for plain cards and the strip's
  // miniatures, tag 'a' when the whole thumbnail is a door to the plate's
  // own page (href passed in). No-thumbnail plates render the placeholder
  // cube instead of an <img>.
  function thumbHtml(entry, tag, href) {
    var url = resolveUrl(entry.thumbnail);
    var inner = url
      ? '<img src="' + escapeHtml(url) + '" alt="" loading="lazy" width="512" height="512">'
      : PLACEHOLDER_ICON;
    var open = '<' + (tag || 'div') +
      ' class="plate-thumb' + (url ? '' : ' plate-thumb-ph') + '"' +
      (url ? '' : ' role="img" aria-label="No thumbnail"');
    if ((tag === 'a') && href) open += ' href="' + escapeHtml(href) + '"';
    return open + '>' + inner + '</' + (tag || 'div') + '>';
  }

  // linkBase: '#' on community.html (same-page routing through the
  // hash) and 'community.html#' in the home-page preview (the detail
  // view lives on the community page).
  function cardHtml(entry, linkBase) {
    var fileUrl = resolveUrl(entry.file);
    var id = str(entry.id);
    var name = str(entry.name) || 'Unnamed buildplate';
    var typeLabel = TYPE_LABEL[entry.type] || null;
    var price = (typeof entry.price === 'number' && entry.price > 0) ? entry.price : null;
    var tags = (Array.isArray(entry.tags) ? entry.tags : [])
      .filter(function (t) { return typeof t === 'string' && t; })
      .slice(0, 8);
    var author = isPlainObject(entry.author) ? entry.author : {};
    var authorName = str(author.name) || 'Unknown author';
    var avatarUrl = resolveUrl(author.avatarUrl);
    var plateHref = id ? linkBase + id : null;

    var html = '<article class="card plate-card"' +
      (id ? ' id="' + escapeHtml(id) + '"' : '') + '>';
    // The thumbnail and the name are doors to the plate's own page.
    if (plateHref) {
      html += thumbHtml(entry, 'a', plateHref);
    } else {
      html += thumbHtml(entry, 'div');
    }
    html += '<div class="plate-body">';
    html += '<div class="plate-head"><h3>' +
      (plateHref
        ? '<a class="plate-link" href="' + escapeHtml(plateHref) + '">' + escapeHtml(name) + '</a>'
        : escapeHtml(name)) +
      '</h3>' +
      (typeLabel
        ? '<span class="plate-type plate-type-' + escapeHtml(String(entry.type)) + '">' +
          escapeHtml(typeLabel) + '</span>'
        : '') +
      '</div>';
    if (str(entry.description)) {
      html += '<p class="plate-desc">' + escapeHtml(entry.description) + '</p>';
    }
    if (tags.length) {
      html += '<ul class="chips plate-tags" aria-label="Tags">' +
        tags.map(function (t) { return '<li>' + escapeHtml(t) + '</li>'; }).join('') +
        '</ul>';
    }
    html += '<div class="plate-meta">';
    html += '<span class="plate-author">' +
      (avatarUrl
        ? '<img class="plate-avatar" src="' + escapeHtml(avatarUrl) +
          '" alt="" loading="lazy" width="22" height="22" data-initial="' +
          escapeHtml(authorName.charAt(0).toUpperCase()) + '">'
        : '<span class="plate-avatar-ph" aria-hidden="true">' +
          escapeHtml(authorName.charAt(0).toUpperCase()) + '</span>') +
      '<span>' + escapeHtml(authorName) + '</span></span>';
    html += (price !== null
      ? '<span class="plate-price">' + price + ' rubies</span>'
      : '<span class="plate-price-free">Free</span>');
    html += '</div>';
    html += '<div class="plate-actions">';
    if (id) {
      html += '<button class="btn btn-secondary btn-sm plate-id-chip" type="button" ' +
        'data-copy-id="' + escapeHtml(id) + '" title="Copy the community code" ' +
        'aria-label="Copy the community code ' + escapeHtml(id) + '">' +
        escapeHtml(id) + '</button>';
    }
    if (fileUrl) {
      html += '<a class="btn btn-primary btn-sm" href="' + escapeHtml(fileUrl) + '" download>Download</a>';
    }
    html += '</div></div></article>';
    return html;
  }

  /* ---------------- rendering: the detail view ---------------- */

  function detailThumbHtml(entry) {
    var url = resolveUrl(entry.thumbnail);
    if (url) {
      return '<figure class="plate-detail-figure"><img src="' + escapeHtml(url) +
        '" alt="Preview render of ' + escapeHtml(str(entry.name) || 'this buildplate') +
        '" width="512" height="512"></figure>';
    }
    return '<figure class="plate-detail-figure"><div class="plate-thumb-ph" role="img" ' +
      'aria-label="No thumbnail">' + PLACEHOLDER_ICON + '</div></figure>';
  }

  function factHtml(label, value) {
    if (value === null || value === undefined || value === '') return '';
    return '<div><p class="plate-fact-label">' + escapeHtml(label) + '</p>' +
      '<p class="plate-fact-value">' + value + '</p></div>';
  }

  function miniHtml(entry) {
    var id = str(entry.id);
    if (!id) return '';
    var name = str(entry.name) || 'Unnamed buildplate';
    return '<a class="plate-mini" href="#' + escapeHtml(id) + '" ' +
      'aria-label="Open ' + escapeHtml(name) + '">' +
      thumbHtml(entry) +
      '<span class="plate-mini-name">' + escapeHtml(name) + '</span>' +
      '<span class="plate-mini-id">' + escapeHtml(id) + '</span>' +
      '</a>';
  }

  function detailHtml(entry) {
    var fileUrl = resolveUrl(entry.file);
    var id = str(entry.id);
    var name = str(entry.name) || 'Unnamed buildplate';
    var typeLabel = TYPE_LABEL[entry.type] || null;
    var price = (typeof entry.price === 'number' && entry.price > 0) ? entry.price : null;
    var tags = (Array.isArray(entry.tags) ? entry.tags : [])
      .filter(function (t) { return typeof t === 'string' && t; })
      .slice(0, 10);
    var author = isPlainObject(entry.author) ? entry.author : {};
    var authorName = str(author.name) || 'Unknown author';
    var avatarUrl = resolveUrl(author.avatarUrl);

    var authorValue = (avatarUrl
        ? '<img class="plate-avatar" src="' + escapeHtml(avatarUrl) + '" alt="" ' +
          'loading="lazy" width="22" height="22" data-initial="' +
          escapeHtml(authorName.charAt(0).toUpperCase()) + '">'
        : '<span class="plate-avatar-ph" aria-hidden="true">' +
          escapeHtml(authorName.charAt(0).toUpperCase()) + '</span>') +
      '<span>' + escapeHtml(authorName) + '</span>';

    var html = '<a class="plate-back" href="community.html">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<path fill="currentColor" d="M10.5 2 5 8l5.5 6 1.4-1.4L7.9 8l4-4.6z"/></svg>' +
      'All community buildplates</a>';

    html += '<div class="plate-detail-hero">';
    html += detailThumbHtml(entry);
    html += '<div class="plate-detail-body">';
    html += '<div class="plate-detail-head"><h2>' + escapeHtml(name) + '</h2>' +
      (typeLabel
        ? '<span class="plate-type plate-type-' + escapeHtml(String(entry.type)) + '">' +
          escapeHtml(typeLabel) + '</span>'
        : '') +
      '</div>';
    if (str(entry.description)) {
      html += '<p class="plate-detail-desc">' + escapeHtml(entry.description) + '</p>';
    }
    if (tags.length) {
      html += '<ul class="chips plate-tags" aria-label="Tags">' +
        tags.map(function (t) { return '<li>' + escapeHtml(t) + '</li>'; }).join('') + '</ul>';
    }

    html += '<div class="plate-facts">';
    html += factHtml('Author', authorValue);
    html += factHtml('Price', price !== null ? '<span class="plate-price">' + price + ' rubies</span>' :
      '<span class="plate-price-free">Free</span>');
    html += factHtml('File size', formatBytes(entry.sizeBytes));
    html += factHtml('Approved', formatDate(entry.approvedAt));
    html += '</div>';

    html += '<div class="hero-actions app-actions plate-detail-actions">';
    if (id) {
      html += '<button class="btn btn-secondary btn-lg plate-id-chip" type="button" ' +
        'data-copy-id="' + escapeHtml(id) + '" title="Copy the community code" ' +
        'aria-label="Copy the community code ' + escapeHtml(id) + '">' + escapeHtml(id) + '</button>';
    }
    if (fileUrl) {
      html += '<a class="btn btn-primary btn-lg" href="' + escapeHtml(fileUrl) +
        '" download>Download .buildplate</a>';
    }
    html += '</div>';

    html += '</div>'; // .plate-detail-body
    html += '</div>'; // .plate-detail-hero

    // The strip of the OTHER plates — small, scrollable, one per
    // screen-tap. The current plate is not repeated in it.
    var others = plates.filter(function (p) { return p !== entry; }).filter(isPlainObject);
    if (others.length) {
      html += '<h3 class="plate-strip-title">More community buildplates</h3>';
      html += '<div class="plate-strip-track" role="list">' +
        others.slice(0, STRIP_CARDS).map(miniHtml).join('') + '</div>';
    }

    // The View-all door at the very bottom.
    html += '<div class="plate-viewall">' +
      '<p>' + (plates.length === 1
        ? 'This is the only community buildplate in the catalog so far — the next one lands as soon as the curators wave it through.'
        : 'One of ' + plates.length + ' community buildplates in the catalog — browse the whole gallery on one page.') + '</p>' +
      '<a class="btn btn-primary btn-lg" href="community.html">View all' +
      (plates.length > 1 ? ' ' + plates.length + ' buildplates' : '') + '</a>' +
      '</div>';

    return html;
  }

  /* ---------------- broken images → placeholders ---------------- */

  function bindImageFallbacks(container) {
    container.querySelectorAll('.plate-thumb img, .plate-detail-figure img').forEach(function (img) {
      img.addEventListener('error', function () {
        var wrap = img.parentNode; // .plate-thumb / <a class="plate-thumb"> / the figure
        if (wrap.classList && wrap.classList.contains('plate-thumb')) {
          wrap.classList.add('plate-thumb-ph');
          wrap.setAttribute('role', 'img');
          wrap.setAttribute('aria-label', 'No thumbnail');
          wrap.innerHTML = PLACEHOLDER_ICON;
        } else {
          var ph = document.createElement('div');
          ph.className = 'plate-thumb-ph';
          ph.setAttribute('role', 'img');
          ph.setAttribute('aria-label', 'No thumbnail');
          ph.innerHTML = PLACEHOLDER_ICON;
          img.replaceWith(ph);
        }
      });
    });
    container.querySelectorAll('img.plate-avatar').forEach(function (img) {
      img.addEventListener('error', function () {
        var ph = document.createElement('span');
        ph.className = 'plate-avatar-ph';
        ph.setAttribute('aria-hidden', 'true');
        ph.textContent = img.getAttribute('data-initial') || '?';
        img.replaceWith(ph);
      });
    });
  }

  /* ---------------- the copyable ID chip ---------------- */

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0;';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (err) {
      return false;
    }
  }

  function copyId(text, btn) {
    var finished = false;
    var label = btn.textContent;
    var restore = function () {
      btn.classList.remove('copied');
      btn.textContent = label;
      btn.disabled = false;
    };
    var done = function (ok) {
      if (finished) return;
      finished = true;
      btn.disabled = true;
      if (ok) {
        btn.classList.add('copied');
        btn.textContent = 'Copied!';
        window.setTimeout(restore, 1600);
      } else {
        // No clipboard at all: select the chip's text so a manual
        // Ctrl+C still works (same fallback idea as the Trigger Builder).
        restore();
        var range = document.createRange();
        range.selectNodeContents(btn);
        var sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        btn.title = 'Copy failed — press Ctrl+C to copy the selected code';
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { done(true); },
        function () { done(legacyCopy(text)); }
      );
    } else {
      done(legacyCopy(text));
    }
  }

  function bindIdChips(container) {
    container.querySelectorAll('[data-copy-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        copyId(btn.getAttribute('data-copy-id'), btn);
      });
    });
  }

  /* ---------------- heading swaps for the detail view ---------------- */

  function saveHeadings() {
    if (originals !== null) return;
    originals = {
      title: document.title,
      kicker: kickerEl ? kickerEl.textContent : null,
      h1: titleEl ? titleEl.textContent : null,
      sub: subEl ? subEl.textContent : null
    };
  }

  function restoreHeadings() {
    if (originals === null) return;
    document.title = originals.title;
    if (kickerEl && originals.kicker !== null) kickerEl.textContent = originals.kicker;
    if (titleEl && originals.h1 !== null) titleEl.textContent = originals.h1;
    if (subEl && originals.sub !== null) subEl.textContent = originals.sub;
  }

  function setDetailHeadings(entry) {
    var name = str(entry.name) || 'Unnamed buildplate';
    document.title = name + ' — Community Buildplates — Apace';
    if (kickerEl) kickerEl.textContent = 'Community buildplate';
    if (titleEl) titleEl.textContent = name;
    if (subEl) {
      subEl.textContent = 'A community buildplate — copy its code into the Apace panel, ' +
        'or download the .buildplate file straight from here.';
    }
  }

  /* ---------------- states ---------------- */

  function renderEmpty() {
    if (PREVIEW) {
      // Home-page preview: keep it one short line — the call to
      // action lives in the section copy below the container.
      listRoot.innerHTML =
        '<div class="feat-msg">' +
          '<p>No community buildplates yet &mdash; the first approved plate ' +
          'lands here as soon as the curators wave one through.</p>' +
        '</div>';
      return;
    }
    listRoot.innerHTML =
      '<div class="feat-msg">' +
        '<p>No community buildplates yet.</p>' +
        '<p>The first approved plate lands here as soon as the curators wave one through &mdash; ' +
        '<a href="guide.html">build one</a> and submit it on the ' +
        '<a href="' + DISCORD_URL + '" target="_blank" rel="noopener">Discord</a>.</p>' +
      '</div>';
  }

  function renderList() {
    var entries = plates.filter(isPlainObject);
    if (!entries.length) { renderEmpty(); listRendered = true; return; }

    if (PREVIEW) {
      var html = '<div class="plate-grid">' +
        entries.slice(0, PREVIEW_CARDS).map(function (e) { return cardHtml(e, 'community.html#'); }).join('') +
        '</div>';
      // The one door from the home page to the full catalog — clearly
      // BELOW the cards, not glued to them.
      html += '<div class="hero-actions app-actions plate-browse">' +
        '<a class="btn btn-primary btn-lg" href="community.html">' +
        'Browse all ' + entries.length + ' community buildplate' +
        (entries.length === 1 ? '' : 's') + '</a></div>';
      listRoot.innerHTML = html;
      bindImageFallbacks(listRoot);
      bindIdChips(listRoot);
      listRendered = true;
      return;
    }

    listRoot.innerHTML = '<div class="plate-grid">' +
      entries.map(function (e) { return cardHtml(e, '#'); }).join('') + '</div>';
    bindImageFallbacks(listRoot);
    bindIdChips(listRoot);
    // Clicking a card anywhere outside its buttons opens the plate's
    // own page (the thumbnail and the name are real links already).
    listRoot.addEventListener('click', function (e) {
      if (e.target && e.target.closest('a, button')) return;
      var card = e.target && e.target.closest ? e.target.closest('.plate-card') : null;
      if (card && card.id && normalizePlateId(card.id)) {
        location.hash = card.id;
      }
    });
    listRendered = true;
  }

  /* ---------------- routing (hash ↔ view) ---------------- */

  function showDetail(entry) {
    if (currentDetail === null) {
      // Entering the detail view from the grid.
      saveHeadings();
      listWrap.hidden = true;
      detailRoot.hidden = false;
    }
    currentDetail = normalizePlateId(String(entry.id)) || null;
    detailRoot.innerHTML = detailHtml(entry);
    bindImageFallbacks(detailRoot);
    bindIdChips(detailRoot);
    setDetailHeadings(entry);
    window.scrollTo(0, 0);
  }

  function showList() {
    if (currentDetail !== null) {
      // Returning from the detail view — restore the grid's headings.
      restoreHeadings();
      detailRoot.hidden = true;
      detailRoot.innerHTML = '';
      listWrap.hidden = false;
      currentDetail = null;
    }
    if (!listRendered) renderList();
  }

  function route() {
    if (PREVIEW || !detailRoot || !listWrap) { renderList(); return; }
    var id = hashPlateId();
    var entry = id ? findEntry(id) : null;
    if (id && entry) {
      showDetail(entry);
    } else {
      showList();
    }
  }

  // Re-route on every hash change: plate-to-plate navigation through
  // the strip, back to the grid through the browser's Back button.
  if (!PREVIEW && detailRoot && listWrap) {
    window.addEventListener('hashchange', function () {
      route();
    });

    // A direct visit to community.html#<ID> should not flash the grid's
    // loading panel while the catalog downloads — show a plate loading
    // state immediately when the hash already names an ID.
    var initialId = hashPlateId();
    if (initialId) {
      listWrap.hidden = true;
      detailRoot.hidden = false;
      detailRoot.innerHTML = '<div class="feat-msg"><p>Loading buildplate ' +
        escapeHtml(initialId) + '&hellip;</p></div>';
    }
  }

  /* ---------------- orchestration ---------------- */

  function load() {
    if (typeof fetch !== 'function') {
      console.warn('Apace community plates: fetch is not available');
      renderEmpty();
      return;
    }
    fetch(catalogUrl(), { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) { throw new Error('HTTP ' + res.status); }
        return res.json();
      })
      .then(function (data) {
        // Unknown future schemaVersion fields are ignored — only the
        // plates array matters, and it must actually be an array.
        if (!isPlainObject(data) || !Array.isArray(data.plates)) {
          throw new Error('malformed community index');
        }
        plates = data.plates.filter(isPlainObject);
        route();
      })
      .catch(function (err) {
        // Fetch failure — network error, non-OK status such as 404
        // when the repo or its <branch>/index.json is not reachable,
        // invalid JSON, malformed catalog: render the same state as
        // an empty catalog, never crash the page.
        console.warn('Apace community plates: ' + err);
        plates = [];
        route();
      });
  }

  load();
})();
