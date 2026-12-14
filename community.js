/* ============================================================
   Community Buildplates (community.html + index.html) — renders
   the cards from the community catalog the Discord bot publishes
   to the public GitHub catalog repo, read anonymously via raw
   URLs. Pure vanilla, no dependencies (same pattern as features.js
   / contributors.js / mod.js).
   - Two pages use this script:
     · community.html renders the catalog into #community-plates in
       PAGES of 12 cards (hundreds of cards in one DOM would grind
       the page down) and routes on the URL hash:
         · no hash (or a non-route hash) — the plain grid, on the
           page the hash names when it does (community.html#page=3);
         · a hash naming a community ID (community.html#DLY-0BN) —
           the detail view for that ONE plate: the plate featured
           big at the top (preview render, every fact, copy-code and
           download actions), a small scrollable strip of the other
           plates below, and a "View all" door at the bottom;
         · #author=<discordId> — the author profile: every
           community buildplate that Discord ID published, in the
           same paged grid (#author=…&page=2 flips its page). The
           author's identity is the Discord ID — display names can
           be faked, a Discord ID cannot.
       Hash changes re-route (back/forward buttons included);
       leaving the hash restores the full grid. The pager buttons
       and the author doors are plain hash links, so Back,
       bookmarks and sharing work with zero extra wiring.
     · the home page (index.html) renders a short preview into
       #community-preview — the first few cards plus one "browse
       all" door to the full page. Same renderer, same fetch, same
       fallbacks in both modes; the author line on a card is a door
       to that author's profile on the community page.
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
     author line with the author's small Discord avatar (a door to
     the author's profile), price in rubies when > 0, the ID as a
     copyable chip (click → copy, brief "Copied!" feedback, clipboard
     API failure falls back to a hidden textarea) and a Download
     button (entry.file resolved like the thumbnail). The thumbnail
     and the name are links to the plate's detail view
     (community.html#<ID>).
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

  // The grid is rendered one page at a time — this many cards per
  // page, pager links under the grid. Hundreds of cards in one DOM
  // (and their thumbnails) would grind the page down.
  var PAGE_SIZE = 12;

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

  // Grid sorting: 'latest' (approved first — newest plates lead) or a
  // counter from the community API ('downloads' | 'likes' | 'trophies',
  // descending). 'likes' is what the site calls a fire. The counters for
  // sorting live in statById, fetched once per catalog load; until they
  // arrive the grid just renders (zeros), then re-sorts in place.
  var SORT_KEYS = ['latest', 'downloads', 'likes', 'trophies'];
  var sortKey = 'latest';
  var statById = {};

  // The sort control (community.html, above the grid): its buttons ARE
  // hash links, so the router owns everything — a click changes the hash,
  // route() re-renders the grid and repaints the active button.
  var sortBar = document.getElementById('community-sort');
  function updateSortButtons() {
    if (!sortBar) return;
    var buttons = sortBar.querySelectorAll('.sort-btn');
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].getAttribute('data-sort') === sortKey;
      buttons[i].classList.toggle('active', on);
      buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  /**
   * The catalog as it may be SHOWN: the raw array minus this browser's
   * deletion tombstones (community-common.js — a plate deleted here
   * disappears instantly even though the cached index.json still
   * carries it; the tombstones expire after an hour, by which time the
   * catalog has really caught up). Every read that renders or counts
   * plates goes through this, so no deleted plate lingers on the grid,
   * in the detail strip or on an author page.
   */
  function visiblePlates() {
    var core = window.ApaceCommunity;
    return core && typeof core.filterDeleted === 'function' ? core.filterDeleted(plates) : plates;
  }

  // The current route — { kind: 'grid' | 'author' | 'detail',
  // key: <ID or author name or null>, page: <number> }. The grid's own
  // page lives in gridPage below (so returning from an author profile
  // or a plate's page brings back the grid exactly as it was), and a
  // hash like #top (Back to top, the skip link) that does not name a
  // route leaves everything where it was.
  var currentView = { kind: 'grid', key: null, page: 1 };
  // The grid's own current page — kept while a sub view is open.
  var gridPage = 1;
  // What is currently rendered into the grid ('grid:3',
  // 'author:<discordId>:2', 'preview') — a hashchange that lands on
  // the same page does not re-render anything.
  var lastRender = null;
  // True while the detail or author view owns #plate-detail and the
  // section headings are swapped away from the grid's originals.
  var inSub = false;
  // Original section heading texts, saved while a sub view is open.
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

  // decodeURIComponent that never throws (a stray % in a hash).
  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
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

  function findEntry(id) {
    var visible = visiblePlates();
    for (var i = 0; i < visible.length; i++) {
      if (isPlainObject(visible[i]) && normalizePlateId(visible[i].id) === id) return visible[i];
    }
    return null;
  }

  // The author's identity on one entry: the Discord ID the bot
  // stamps into the catalog (a display name can be faked — anyone
  // can type the same name — an ID cannot). Digits only; null when
  // the entry carries no usable ID.
  function authorId(entry) {
    var id = isPlainObject(entry) && isPlainObject(entry.author) ? str(entry.author.discordId) : null;
    return id && /^\d+$/.test(id) ? id : null;
  }

  // Every plate the catalog credits to one Discord ID — the
  // author's unforgeable identity. Empty array when the catalog
  // knows no such author.
  function authorEntries(id) {
    return visiblePlates().filter(function (p) {
      return authorId(p) === id;
    });
  }

  function plural(n, word) {
    return n === 1 ? word : word + 's';
  }

  // A page number clamped into the 1..pages range for a total.
  function clampPage(page, total) {
    var pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    return Math.min(Math.max(1, page), pages);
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

  /* ---------------- the hash routes ---------------- */

  // The hash grammar:
  //   #<ID>                    the plate's detail view (DLY-0BN, dly0bn…)
  //   #page=3                  the grid on page 3
  //   #author=<discordId>      the author profile, page 1
  //   #author=<discordId>&page=2    the author profile on page 2
  // Anything else (#top, #main, an unknown ID) is not a route — the
  // grid stays on the page it was on.
  function parseHash() {
    var hash = location.hash;
    if (!hash || hash.length < 2) return { view: 'grid', page: null };
    var raw = hash.slice(1);
    var m = /^page=(\d+)$/.exec(raw);
    if (m) return { view: 'grid', page: parseInt(m[1], 10) };
    var sm = /^sort=([a-z]+)(?:&page=(\d+))?$/.exec(raw);
    if (sm) {
      // An unknown key degrades to 'latest' — a link like #sort=old is
      // just outdated, not an error.
      var key = SORT_KEYS.indexOf(sm[1]) === -1 ? 'latest' : sm[1];
      return { view: 'grid', sort: key, page: sm[2] === undefined ? null : parseInt(sm[2], 10) };
    }
    if (/^author=/.test(raw)) {
      // The route key is the author's Discord ID — digits only, so
      // no & or # ever hides inside it.
      var parts = raw.split('&');
      var id = safeDecode(parts[0].slice('author='.length)).trim();
      var page = null;
      for (var i = 1; i < parts.length; i++) {
        var pm = /^page=(\d+)$/.exec(parts[i]);
        if (pm) page = parseInt(pm[1], 10);
      }
      if (id && /^\d+$/.test(id)) return { view: 'author', author: id, page: page };
    }
    var plateId = normalizePlateId(safeDecode(raw));
    if (plateId) return { view: 'detail', id: plateId };
    return { view: 'grid', page: null };
  }

  // The pager's href builders — plain hash links. A sorted grid keeps its
  // sort through page turns (the control above the grid mirrors it).
  function pageHref(page) {
    return sortKey === 'latest' ? '#page=' + page : '#sort=' + sortKey + '&page=' + page;
  }

  function authorHref(id, page) {
    var href = '#author=' + encodeURIComponent(id);
    if (typeof page === 'number' && page > 1) href += '&page=' + page;
    return href;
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
  // and author views live on the community page).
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

    // The author line is a door to that author's profile — keyed
    // by the Discord ID (the identity that cannot be faked),
    // labelled with the display name. Same page on community.html,
    // through to the community page from the home preview. Entries
    // without a usable Discord ID keep a plain line.
    var aId = authorId(entry);
    var authorOpen, authorClose;
    if (aId) {
      var authorTarget = (linkBase === '#' ? '#author=' : 'community.html#author=') + aId;
      authorOpen = '<a class="plate-author" href="' + escapeHtml(authorTarget) +
        '" title="All buildplates by ' + escapeHtml(authorName) + '">';
      authorClose = '</a>';
    } else {
      authorOpen = '<span class="plate-author">';
      authorClose = '</span>';
    }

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
    html += authorOpen +
      (avatarUrl
        ? '<img class="plate-avatar" src="' + escapeHtml(avatarUrl) +
          '" alt="" loading="lazy" width="22" height="22" data-initial="' +
          escapeHtml(authorName.charAt(0).toUpperCase()) + '">'
        : '<span class="plate-avatar-ph" aria-hidden="true">' +
          escapeHtml(authorName.charAt(0).toUpperCase()) + '</span>') +
      '<span>' + escapeHtml(authorName) + '</span>' + authorClose;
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
      html += '<a class="btn-panel btn-sm" href="' + escapeHtml(fileUrl) + '" download>Download</a>';
    }
    html += '</div></div></article>';
    return html;
  }

  /* ---------------- rendering: the pager ---------------- */

  // The pager's number row: every number while they fit (<= 9 pages),
  // otherwise 1 2 … current-1 current current+1 … last-1 last.
  function pageItems(pages, current) {
    if (pages <= 9) {
      var all = [];
      for (var i = 1; i <= pages; i++) all.push(i);
      return all;
    }
    var seen = {};
    [1, 2, current - 1, current, current + 1, pages - 1, pages].forEach(function (n) {
      if (n >= 1 && n <= pages) seen[n] = true;
    });
    var nums = Object.keys(seen).map(Number).sort(function (a, b) { return a - b; });
    var out = [];
    nums.forEach(function (n, i) {
      if (i > 0 && n - nums[i - 1] > 1) out.push(null);   // a gap → an ellipsis
      out.push(n);
    });
    return out;
  }

  function pagerLink(hrefFor, page, label, aria) {
    return '<a class="btn btn-secondary btn-sm" href="' + escapeHtml(hrefFor(page)) +
      '" aria-label="' + aria + '">' + label + '</a>';
  }

  function pagerOff(label) {
    return '<span class="btn btn-secondary btn-sm is-disabled" aria-hidden="true">' + label + '</span>';
  }

  // The pager under the grid: an info line plus Prev / numbers / Next,
  // all plain hash links (hrefFor builds them — '#page=3' for the
  // plain grid, '#author=…&page=3' inside a profile). The current
  // page wears the green panel button; nothing renders when the
  // whole list fits on one page.
  function pagerHtml(total, page, hrefFor) {
    var pages = Math.ceil(total / PAGE_SIZE);
    if (pages <= 1) return '';
    var from = (page - 1) * PAGE_SIZE + 1;
    var to = Math.min(page * PAGE_SIZE, total);
    var html = '<nav class="plate-pager" aria-label="Community buildplates pages">';
    html += '<p class="plate-pager-info">Showing ' + from + '&ndash;' + to + ' of ' +
      total + ' ' + plural(total, 'buildplate') + '</p>';
    html += '<div class="plate-pager-btns">';
    html += page > 1 ? pagerLink(hrefFor, page - 1, 'Prev', 'Previous page') : pagerOff('Prev');
    pageItems(pages, page).forEach(function (item) {
      if (item === null) {
        html += '<span class="plate-pager-gap" aria-hidden="true">&hellip;</span>';
      } else if (item === page) {
        html += '<span class="btn-panel btn-sm plate-page-cur" aria-current="page">' + item + '</span>';
      } else {
        html += '<a class="btn btn-secondary btn-sm" href="' + escapeHtml(hrefFor(item)) +
          '" aria-label="Page ' + item + ' of ' + pages + '">' + item + '</a>';
      }
    });
    html += page < pages ? pagerLink(hrefFor, page + 1, 'Next', 'Next page') : pagerOff('Next');
    html += '</div></nav>';
    return html;
  }

  // One page of the grid (cards for a slice of the entries) plus the
  // pager under it. hrefFor is the pager's link builder for whatever
  // view the grid lives in.
  function gridHtml(entries, page, hrefFor) {
    var from = (page - 1) * PAGE_SIZE;
    var html = '<div class="plate-grid">' +
      entries.slice(from, from + PAGE_SIZE).map(function (e) { return cardHtml(e, '#'); }).join('') +
      '</div>';
    html += pagerHtml(entries.length, page, hrefFor);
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

    // The Author fact is a door to that author's profile — by the
    // Discord ID, the identity that cannot be faked.
    var aId = authorId(entry);
    var authorOpen, authorClose;
    if (aId) {
      authorOpen = '<a class="plate-author" href="' +
        escapeHtml('#author=' + aId) +
        '" title="All buildplates by ' + escapeHtml(authorName) + '">';
      authorClose = '</a>';
    } else {
      authorOpen = '<span class="plate-author">';
      authorClose = '</span>';
    }
    var authorValue = authorOpen +
      (avatarUrl
        ? '<img class="plate-avatar" src="' + escapeHtml(avatarUrl) + '" alt="" ' +
          'loading="lazy" width="22" height="22" data-initial="' +
          escapeHtml(authorName.charAt(0).toUpperCase()) + '">'
        : '<span class="plate-avatar-ph" aria-hidden="true">' +
          escapeHtml(authorName.charAt(0).toUpperCase()) + '</span>') +
      '<span>' + escapeHtml(authorName) + '</span>' + authorClose;

    // In-page back doors clear the hash (no reload — the grid and its
    // page come back exactly as they were left); cross-page doors keep
    // the real href.
    var html = '<a class="plate-back" href="#">' +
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
      html += '<a class="btn-panel btn-lg" href="' + escapeHtml(fileUrl) +
        '" download>Download .buildplate</a>';
    }
    html += '</div>';

    html += '</div>'; // .plate-detail-body
    html += '</div>'; // .plate-detail-hero

    // The strip of the OTHER plates — small, scrollable, one per
    // screen-tap. The current plate is not repeated in it.
    var shown = visiblePlates();
    var others = shown.filter(function (p) { return p !== entry; }).filter(isPlainObject);
    if (others.length) {
      html += '<h3 class="plate-strip-title">More community buildplates</h3>';
      html += '<div class="plate-strip-track" role="list">' +
        others.slice(0, STRIP_CARDS).map(miniHtml).join('') + '</div>';
    }

    // The View-all door at the very bottom.
    html += '<div class="plate-viewall">' +
      '<p>' + (shown.length === 1
        ? 'This is the only community buildplate in the catalog so far — the next one lands as soon as someone publishes it.'
        : 'One of ' + shown.length + ' community buildplates in the catalog — browse the whole gallery on one page.') + '</p>' +
      '<a class="btn-panel btn-lg" href="#">View all' +
      (shown.length > 1 ? ' ' + shown.length + ' buildplates' : '') + '</a>' +
      '</div>';

    return html;
  }

  /* ---------------- rendering: the author profile ---------------- */

  // #author=<discordId>: the author's avatar, name, Discord ID and
  // plate count in a hero, then their every plate in the same paged
  // grid. The name and avatar come from the newest entry carrying
  // that ID (the author may have renamed since — the ID is what
  // stays the same); a missing/broken avatar degrades to the initial
  // placeholder, exactly like the small card avatars.
  function authorHtml(id, page) {
    var entries = authorEntries(id);
    var html = '<a class="plate-back" href="#">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<path fill="currentColor" d="M10.5 2 5 8l5.5 6 1.4-1.4L7.9 8l4-4.6z"/></svg>' +
      'All community buildplates</a>';

    if (!entries.length) {
      html += '<div class="feat-msg">' +
        '<p>No community buildplates by Discord ID ' + escapeHtml(id) + ' yet.</p>' +
        '<p>Plates land here as soon as this author publishes one &mdash; ' +
        '<a href="guide.html">build one</a> and upload it on the site.</p>' +
      '</div>';
      return html;
    }

    var newest = entries[0].author || {};
    var name = str(newest.name) || 'Unknown author';
    var avatarUrl = resolveUrl(newest.avatarUrl);
    html += '<div class="plate-author-hero">';
    html += (avatarUrl
      ? '<img class="plate-avatar plate-avatar-lg" src="' + escapeHtml(avatarUrl) +
        '" alt="" loading="lazy" width="64" height="64" data-initial="' +
        escapeHtml(name.charAt(0).toUpperCase()) + '">'
      : '<span class="plate-avatar-ph plate-avatar-lg" aria-hidden="true">' +
        escapeHtml(name.charAt(0).toUpperCase()) + '</span>');
    html += '<div>';
    html += '<h2 class="plate-author-name">' + escapeHtml(name) + '</h2>';
    html += '<p class="plate-author-count">' + entries.length + ' ' +
      plural(entries.length, 'community buildplate') + '</p>';
    html += '<p class="plate-author-id">Discord ID <span>' + escapeHtml(id) + '</span></p>';
    html += '</div></div>';

    html += gridHtml(entries, page, function (p) { return authorHref(id, p); });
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

  /* ---------------- heading swaps for the sub views ---------------- */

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

  function setAuthorHeadings(name, count) {
    var display = name || 'Unknown author';
    document.title = display + ' — Community Buildplates — Apace';
    if (kickerEl) kickerEl.textContent = 'Community author';
    if (titleEl) titleEl.textContent = display;
    if (subEl) {
      subEl.textContent = count
        ? 'All ' + count + ' ' + plural(count, 'community buildplate') + ' by ' + display +
          ' — click a plate to open its own page.'
        : 'This author has no community buildplates yet.';
    }
  }

  /* ---------------- states ---------------- */

  function renderEmpty() {
    if (PREVIEW) {
      // Home-page preview: one short line — the door stays even with
      // an empty catalog, so the section always leads somewhere.
      listRoot.innerHTML =
        '<div class="feat-msg">' +
          '<p>No community buildplates yet &mdash; be the first.</p>' +
        '</div>' +
        '<div class="hero-actions app-actions plate-browse">' +
          '<a class="btn-panel btn-lg" href="community.html">' +
          'Explore community Buildplates' +
          '</a></div>';
      return;
    }
    listRoot.innerHTML =
      '<div class="feat-msg">' +
        '<p>No community buildplates yet.</p>' +
        '<p>The first one lands here as soon as it is uploaded &mdash; ' +
        '<a href="guide.html">build one</a> and publish it right here on the site.</p>' +
      '</div>';
  }

  function approvedAtOf(entry) {
    var t = Date.parse(entry.approvedAt);
    return Number.isNaN(t) ? 0 : t;
  }

  // The grid's order: 'latest' leads with the newest approvals, a counter
  // sort ('downloads' | 'likes' = fires | 'trophies') descends by it — the
  // approval date always breaks ties, so plates that never collected the
  // counter keep a stable, sensible order instead of jumping around.
  function sortedForGrid(entries) {
    var keyed = entries.map(function (entry, index) { return { entry: entry, index: index }; });
    keyed.sort(function (a, b) {
      var diff = 0;
      if (sortKey === 'latest') {
        diff = approvedAtOf(b.entry) - approvedAtOf(a.entry);
      } else {
        var stat = sortKey === 'likes' ? 'fire' : sortKey === 'trophies' ? 'trophy' : 'downloads';
        diff = ((statById[b.entry.id] || {})[stat] || 0) - ((statById[a.entry.id] || {})[stat] || 0);
      }
      if (diff !== 0) return diff;
      diff = approvedAtOf(b.entry) - approvedAtOf(a.entry);
      if (diff !== 0) return diff;
      return a.index - b.index;
    });
    return keyed.map(function (pair) { return pair.entry; });
  }

  // Sorting by a counter needs every plate's counters, not only the ones
  // in the DOM (that is what the reaction row paints). One batched
  // /api/plates/stats call per 100 plates, merged into statById; a slow
  // or unreachable API never blocks the grid — it renders at once with
  // zeros and re-sorts in place if the counters arrive later.
  function loadGridStats() {
    if (PREVIEW) return;
    var core = window.ApaceCommunity;
    if (!core || typeof core.api !== 'function') return;
    var ids = plates.map(function (entry) { return entry.id; }).filter(Boolean);
    for (var start = 0; start < ids.length; start += 100) {
      (function (chunk) {
        var query = chunk.map(function (id) { return 'ids=' + encodeURIComponent(id); }).join('&');
        core.api('/api/plates/stats?' + query)
          .then(function (res) { return res.ok ? res.json() : null; })
          .then(function (payload) {
            if (!payload || !payload.stats) return;
            Object.keys(payload.stats).forEach(function (id) { statById[id] = payload.stats[id]; });
            // The counters landed after the grid painted — re-sort it.
            if (sortKey !== 'latest' && currentView.kind === 'grid') {
              lastRender = null;
              route();
            }
          })
          .catch(function () { /* offline — the grid keeps the order it has */ });
      })(ids.slice(start, start + 100));
    }
  }

  function renderList() {
    if (PREVIEW) {
      var shown = visiblePlates().filter(isPlainObject);
      if (!shown.length) { renderEmpty(); return; }
      var html = '<div class="plate-grid">' +
        shown.slice(0, PREVIEW_CARDS).map(function (e) { return cardHtml(e, 'community.html#'); }).join('') +
        '</div>';
      // The one door from the home page to the full catalog — clearly
      // BELOW the cards, not glued to them.
      html += '<div class="hero-actions app-actions plate-browse">' +
        '<a class="btn-panel btn-lg" href="community.html">' +
        'Explore community Buildplates' +
        '</a></div>';
      listRoot.innerHTML = html;
      bindImageFallbacks(listRoot);
      bindIdChips(listRoot);
      return;
    }

    var entries = sortedForGrid(visiblePlates().filter(isPlainObject));
    if (!entries.length) { renderEmpty(); return; }
    if (sortBar) sortBar.hidden = false;

    currentView.page = gridPage = clampPage(gridPage, entries.length);
    listRoot.innerHTML = gridHtml(entries, gridPage, pageHref);
    bindImageFallbacks(listRoot);
    bindIdChips(listRoot);
    lastRender = 'grid:' + gridPage;
  }

  /* ---------------- routing (hash ↔ view) ---------------- */

  // Scroll the pager's container into view on a page turn (the new
  // page of cards lands in view, not the very top of the site),
  // clearing the sticky nav.
  function scrollTopOf(el) {
    if (!el) { window.scrollTo(0, 0); return; }
    var y = el.getBoundingClientRect().top + (window.pageYOffset || 0) - 100;
    window.scrollTo(0, y > 0 ? y : 0);
  }

  function showDetail(entry) {
    if (!inSub) {
      // Entering a sub view from the grid.
      saveHeadings();
      listWrap.hidden = true;
      detailRoot.hidden = false;
      inSub = true;
    }
    detailRoot.innerHTML = detailHtml(entry);
    bindImageFallbacks(detailRoot);
    bindIdChips(detailRoot);
    setDetailHeadings(entry);
  }

  function showAuthor(id, page) {
    if (!inSub) {
      // Entering a sub view from the grid.
      saveHeadings();
      listWrap.hidden = true;
      detailRoot.hidden = false;
      inSub = true;
    }
    var entries = authorEntries(id);
    var name = entries.length ? str((entries[0].author || {}).name) : null;
    setAuthorHeadings(name, entries.length);
    detailRoot.innerHTML = authorHtml(id, page);
    bindImageFallbacks(detailRoot);
    bindIdChips(detailRoot);
  }

  // The 404 of the catalog: the hash names a plate code the catalog
  // does not know — removed (the deleting user's browser hides it
  // instantly through the tombstones; everyone else when the cached
  // index.json catches up) or a link that is simply wrong. Says so in
  // plain words, keeps the back door to the gallery.
  function showNotFound(id) {
    if (!inSub) {
      // Entering a sub view from the grid.
      saveHeadings();
      listWrap.hidden = true;
      detailRoot.hidden = false;
      inSub = true;
    }
    document.title = (id ? id + ' — ' : '') + 'Buildplate not found — Community Buildplates — Apace';
    if (kickerEl) kickerEl.textContent = 'Community buildplate';
    if (titleEl) titleEl.textContent = 'Buildplate not found';
    if (subEl) {
      subEl.textContent = id
        ? 'No community buildplate ' + id + ' in the catalog — it may have been removed, or the link is wrong.'
        : 'The link does not lead to a community buildplate in the catalog.';
    }
    detailRoot.innerHTML =
      '<a class="plate-back" href="#">' +
        '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
          '<path fill="currentColor" d="M10.5 2 5 8l5.5 6 1.4-1.4L7.9 8l4-4.6z"/></svg>' +
        'All community buildplates</a>' +
      '<div class="feat-msg">' +
        '<p><strong>Buildplate not found' + (id ? ' — <code>' + escapeHtml(id) + '</code>' : '') + '</strong></p>' +
        '<p>It is not in the community catalog. It may have been removed — or the link is simply wrong.</p>' +
        '<p><a class="btn-panel btn-lg" href="#">Browse the whole gallery</a></p>' +
      '</div>';
  }

  function showList(page) {
    if (inSub) {
      // Returning from a sub view — restore the grid's headings.
      restoreHeadings();
      detailRoot.hidden = true;
      detailRoot.innerHTML = '';
      listWrap.hidden = false;
      inSub = false;
    }
    if (typeof page === 'number') {
      gridPage = clampPage(page, visiblePlates().filter(isPlainObject).length);
    }
    currentView.page = gridPage;
    // The sort is part of the signature: same page, new sort must re-render.
    var sig = 'grid:' + gridPage + ':' + sortKey;
    if (sig !== lastRender) {
      renderList();
    }
  }

  function route() {
    if (PREVIEW || !detailRoot || !listWrap) { renderList(); return; }
    var r = parseHash();
    if (r.view === 'detail') {
      var entry = r.id ? findEntry(r.id) : null;
      if (entry) {
        showDetail(entry);
        currentView = { kind: 'detail', key: r.id, page: null };
        window.scrollTo(0, 0);
        return;
      }
      // An ID the catalog does not know: say so — a removed plate or a
      // wrong link deserves better than a silent grid.
      showNotFound(r.id);
      currentView = { kind: 'missing', key: r.id, page: null };
      window.scrollTo(0, 0);
      return;
    }
    if (r.view === 'author') {
      var page = clampPage(r.page || 1, authorEntries(r.author).length);
      var authorTurn = currentView.kind === 'author' && currentView.key === r.author &&
        currentView.page !== page;
      showAuthor(r.author, page);
      currentView = { kind: 'author', key: r.author, page: page };
      if (authorTurn) scrollTopOf(detailRoot); else window.scrollTo(0, 0);
      return;
    }
    // The plain grid. A hash that does not name a page (e.g. #top,
    // the skip link, Back to top) keeps the page you were on; one that
    // does not name a sort keeps the sort you chose (the buttons above
    // the grid stay in sync either way). Switching the sort lands you
    // back on page one — page three of a re-sorted grid is a lottery.
    if (r.sort) sortKey = r.sort;
    updateSortButtons();
    var wasPage = currentView.kind === 'grid' ? gridPage : null;
    var sortChanged = currentView.kind === 'grid' && currentView.sort !== sortKey;
    var target = (typeof r.page === 'number') ? r.page : (sortChanged ? 1 : gridPage);
    showList(target);
    var gridTurn = wasPage !== null && wasPage !== gridPage;
    currentView = { kind: 'grid', key: null, page: gridPage, sort: sortKey };
    if (gridTurn) scrollTopOf(listRoot);
  }

  // Re-route on every hash change: page-to-page, author profiles,
  // plate-to-plate navigation through the strip, back to the grid
  // with the browser's Back button.
  if (!PREVIEW && detailRoot && listWrap) {
    window.addEventListener('hashchange', function () {
      route();
    });

    // A direct visit to a sub view should not flash the grid's
    // loading panel while the catalog downloads — show the right
    // loading state immediately when the hash already names one.
    var initial = parseHash();
    if (initial.view === 'detail' || initial.view === 'author') {
      listWrap.hidden = true;
      detailRoot.hidden = false;
      detailRoot.innerHTML = '<div class="feat-msg"><p>' +
        (initial.view === 'detail'
          ? 'Loading buildplate ' + escapeHtml(initial.id) + '&hellip;'
          : 'Loading that author&rsquo;s buildplates&hellip;') +
        '</p></div>';
    }
  }

  // Clicking a card anywhere outside its buttons opens the plate's
  // own page (the thumbnail and the name are real links already; the
  // author line is a door to the profile). Bound once — the content
  // re-renders per page, the delegate does not.
  if (!PREVIEW && listRoot) {
    listRoot.addEventListener('click', function (e) {
      if (e.target && e.target.closest('a, button')) return;
      var card = e.target && e.target.closest ? e.target.closest('.plate-card') : null;
      if (card && card.id && normalizePlateId(card.id)) {
        location.hash = card.id;
      }
    });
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
        loadGridStats();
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
