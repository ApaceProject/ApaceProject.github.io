/* ============================================================
   Community Buildplates (community.html) — renders the cards
   from the community catalog the Discord bot publishes to the
   public GitHub catalog repo, read anonymously via raw URLs.
   Pure vanilla, no dependencies (same pattern as features.js /
   contributors.js / mod.js).
   - Two pages use this script: community.html renders the whole
     catalog into #community-plates; the home page (index.html) renders
     a short preview into #community-preview — the first few cards
     plus one door to the full page. Same renderer, same fetch, same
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
     the thumbnail).
   - Each card element carries id="<ID>", so
     community.html#1BF-1H9 anchors scroll straight to the
     plate (scroll-margin-top clears the sticky nav).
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

  var root = document.getElementById('community-plates');
  // Home-page preview mode: index.html's #community-preview container.
  // Renders the first few cards + a "browse all" button, nothing else.
  var PREVIEW = false;
  if (!root) {
    root = document.getElementById('community-preview');
    PREVIEW = !!root;
  }
  if (!root) return;
  var PREVIEW_CARDS = 3;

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

  /* ---------------- rendering ---------------- */

  function thumbHtml(entry) {
    var url = resolveUrl(entry.thumbnail);
    if (url) {
      return '<div class="plate-thumb"><img src="' + escapeHtml(url) +
        '" alt="" loading="lazy" width="512" height="512"></div>';
    }
    return '<div class="plate-thumb plate-thumb-ph" role="img" aria-label="No thumbnail">' +
      PLACEHOLDER_ICON + '</div>';
  }

  function cardHtml(entry) {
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

    var html = '<article class="card plate-card"' +
      (id ? ' id="' + escapeHtml(id) + '"' : '') + '>';
    html += thumbHtml(entry);
    html += '<div class="plate-body">';
    html += '<div class="plate-head"><h3>' + escapeHtml(name) + '</h3>' +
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

  /* ---------------- broken images → placeholders ---------------- */

  function bindImageFallbacks() {
    root.querySelectorAll('.plate-thumb img').forEach(function (img) {
      img.addEventListener('error', function () {
        var wrap = img.parentNode; // .plate-thumb
        wrap.classList.add('plate-thumb-ph');
        wrap.setAttribute('role', 'img');
        wrap.setAttribute('aria-label', 'No thumbnail');
        wrap.innerHTML = PLACEHOLDER_ICON;
      });
    });
    root.querySelectorAll('img.plate-avatar').forEach(function (img) {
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

  function bindIdChips() {
    root.querySelectorAll('[data-copy-id]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        copyId(btn.getAttribute('data-copy-id'), btn);
      });
    });
  }

  /* ---------------- anchor deep links ---------------- */

  // community.html#1BF-1H9 arrives before the async fetch renders the
  // cards, so the browser's native anchor scroll misses — scroll to the
  // card once it exists.
  function scrollToAnchor() {
    var hash = location.hash;
    if (!hash || hash.length < 2) return;
    var target = null;
    try { target = document.getElementById(decodeURIComponent(hash.slice(1))); } catch (e) {}
    if (target && target.classList.contains('plate-card') && target.scrollIntoView) {
      target.scrollIntoView();
    }
  }

  /* ---------------- states ---------------- */

  function renderCards(plates) {
    var entries = plates.filter(isPlainObject);
    if (!entries.length) { renderEmpty(); return; }
    var shown = PREVIEW ? entries.slice(0, PREVIEW_CARDS) : entries;
    var html = '<div class="plate-grid">' + shown.map(cardHtml).join('') + '</div>';
    if (PREVIEW) {
      // The one door from the home page to the full catalog.
      html += '<div class="hero-actions app-actions">' +
        '<a class="btn btn-primary btn-lg" href="community.html">' +
        'Browse all ' + entries.length + ' community buildplate' +
        (entries.length === 1 ? '' : 's') + '</a></div>';
    }
    root.innerHTML = html;
    bindImageFallbacks();
    bindIdChips();
    scrollToAnchor();
  }

  function renderEmpty() {
    if (PREVIEW) {
      // Home-page preview: keep it one short line — the call to
      // action lives in the section copy below the container.
      root.innerHTML =
        '<div class="feat-msg">' +
          '<p>No community buildplates yet &mdash; the first approved plate ' +
          'lands here as soon as the curators wave one through.</p>' +
        '</div>';
      return;
    }
    root.innerHTML =
      '<div class="feat-msg">' +
        '<p>No community buildplates yet.</p>' +
        '<p>The first approved plate lands here as soon as the curators wave one through &mdash; ' +
        '<a href="guide.html">build one</a> and submit it on the ' +
        '<a href="' + DISCORD_URL + '" target="_blank" rel="noopener">Discord</a>.</p>' +
      '</div>';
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
        if (!data.plates.length) { renderEmpty(); return; }
        renderCards(data.plates);
      })
      .catch(function (err) {
        // Fetch failure — network error, non-OK status such as 404
        // when the repo or its <branch>/index.json is not reachable,
        // invalid JSON, malformed catalog: render the same state as
        // an empty catalog, never crash the page.
        console.warn('Apace community plates: ' + err);
        renderEmpty();
      });
  }

  load();
})();
