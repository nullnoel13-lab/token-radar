// Token Radar dashboard. Renders window.RADAR (data.js, written by main.ts from the sealed
// snapshot) with no network and no framework. State lives in the URL hash so a view is shareable
// and screenshots are honest renders of real states: #detail=<slug>, #cat=Risk+Curators&sort=momentum,
// #view=live (calibration comps), #view=held (parent-check queue).
(function () {
  'use strict';
  var D = window.RADAR;
  var app = document.getElementById('app');
  if (!D) { app.innerHTML = '<p>data.js missing — run the program first: node main.ts --input snapshot.json</p>'; return; }

  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function usd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'k';
    return '$' + n;
  }
  var pct = function (v) { return v === null ? '<span class="flat">n/r</span>' : '<span class="' + (v > 0.05 ? 'pos' : v < -0.05 ? 'neg' : 'flat') + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>'; };
  var age = function (r) { return r.age_days === null ? 'age n/r' : r.age_days >= 365 ? (r.age_days / 365).toFixed(1) + ' yrs no token' : r.age_days + 'd no token'; };

  // ---- state from hash ----------------------------------------------------
  function readHash() {
    var h = new URLSearchParams(location.hash.replace(/^#/, ''));
    return {
      q: h.get('q') || '', cat: h.get('cat') || '', chain: h.get('chain') || '', tier: h.get('tier') || '',
      sort: h.get('sort') || 'rank', watch: h.get('watch') === '1', view: h.get('view') || 'board',
      detail: h.get('detail') || '', all: h.get('all') === '1'
    };
  }
  var S = readHash();
  function writeHash() {
    var h = new URLSearchParams();
    ['q', 'cat', 'chain', 'tier'].forEach(function (k) { if (S[k]) h.set(k, S[k]); });
    if (S.sort !== 'rank') h.set('sort', S.sort);
    if (S.watch) h.set('watch', '1');
    if (S.view !== 'board') h.set('view', S.view);
    if (S.detail) h.set('detail', S.detail);
    if (S.all) h.set('all', '1');
    history.replaceState(null, '', '#' + h.toString());
  }

  var cats = [...new Set(D.rows.map(function (r) { return r.category || 'Uncategorised'; }))].sort();
  var chains = [...new Set(D.rows.flatMap(function (r) { return r.chains; }))].sort();
  var maxLog = Math.log10(Math.max.apply(null, D.rows.map(function (r) { return r.implied_value_usd; })));
  var minLog = Math.log10(Math.min.apply(null, D.rows.map(function (r) { return r.implied_value_usd; })));

  function filtered() {
    var rows = D.rows.filter(function (r) {
      return (!S.q || (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().includes(S.q.toLowerCase()))
        && (!S.cat || (r.category || 'Uncategorised') === S.cat)
        && (!S.chain || r.chains.includes(S.chain))
        && (!S.tier || r.tier === S.tier)
        && (!S.watch || r.watchlist);
    });
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      score: function (a, b) { return b.score - a.score || a.rank - b.rank; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      momentum: function (a, b) { return (b.change_7d == null ? -999 : b.change_7d) - (a.change_7d == null ? -999 : a.change_7d); },
      newest: function (a, b) { return (a.age_days == null ? 1e9 : a.age_days) - (b.age_days == null ? 1e9 : b.age_days); },
      pool: function (a, b) { return b.pool_5pct_usd - a.pool_5pct_usd; }
    };
    return rows.sort(by[S.sort] || by.rank);
  }
  function selected(rows) {
    return D.rows.find(function (r) { return r.slug === S.detail; }) || rows[0] || D.rows[0];
  }

  // ---- pieces -------------------------------------------------------------
  function header() {
    var c = D.counts;
    var stat = function (n, label) { return '<div class="stat"><b class="mono">' + n + '</b><span>' + label + '</span></div>'; };
    return '<header class="top"><div><h1>TOKEN RADAR<span class="dot">.</span></h1>'
      + '<p class="sub">Every protocol that <b>records no token yet</b>, ranked by what its launch would be worth — '
      + 'priced from live-token peers in the same category, with the exact steps to farm each one.</p></div>'
      + '<div class="asof">snapshot<b>' + esc(D.as_of) + '</b>' + esc(D.source) + '</div></header>'
      + '<section class="stats">'
      + stat(c.universe, 'protocols scanned') + stat(c.board, 'pre-token ranked')
      + stat(c.watchlist + ' / ' + c.watchlist, 'watchlist covered') + stat(c.early, 'early, below $50M floor')
      + stat(c.live, 'live tokens = comps') + stat(c.held, 'held: parent check')
      + '</section>'
      + '<section class="formula"><code>implied = TVL × comp multiple × momentum × maturity × breadth</code>'
      + '<p>Comp multiple = median market-cap/TVL of live-token protocols in the same category (global median '
      + D.comps.global.toFixed(2) + '× across ' + D.comps.liveComps + ' comps, shrunk toward it when a category is thin). '
      + 'Momentum = 1 + 0.35·tanh(7d change/25), bounded so one wild week cannot fake a rank. '
      + 'Maturity rewards running longer with no token. Breadth caps at +10% for multi-chain reach. '
      + 'No name is hardcoded; the same function scores all ' + c.board + ' rows.</p></section>';
  }

  function toolbar() {
    var opt = function (v, cur, label) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(label || v || 'All') + '</option>'; };
    var tab = function (v, label) { return '<button data-view="' + v + '" class="' + (S.view === v ? 'on' : '') + '">' + label + '</button>'; };
    return '<div class="toolbar">'
      + '<input type="search" id="q" placeholder="Search name, slug, category…" value="' + esc(S.q) + '" aria-label="Search">'
      + '<select id="cat" aria-label="Category">' + opt('', S.cat, 'All categories') + cats.map(function (c) { return opt(c, S.cat); }).join('') + '</select>'
      + '<select id="chain" aria-label="Chain">' + opt('', S.chain, 'All chains') + chains.map(function (c) { return opt(c, S.chain); }).join('') + '</select>'
      + '<select id="tier" aria-label="Tier">' + opt('', S.tier, 'All tiers') + ['Prime', 'Watch', 'Early', 'Long-shot'].map(function (t) { return opt(t, S.tier); }).join('') + '</select>'
      + '<select id="sort" aria-label="Sort">'
      + [['rank', 'Sort: implied value'], ['score', 'Sort: radar score'], ['momentum', 'Sort: 7d momentum'], ['tvl', 'Sort: TVL'], ['newest', 'Sort: newest first'], ['pool', 'Sort: 5% pool']].map(function (o) { return opt(o[0], S.sort, o[1]); }).join('')
      + '</select>'
      + '<label><input type="checkbox" id="watch"' + (S.watch ? ' checked' : '') + '> watchlist only</label>'
      + '<nav class="tabs">' + tab('board', 'Radar board') + tab('live', 'Live-token comps') + tab('held', 'Held queue') + '</nav></div>';
  }

  function boardTable(rows, sel) {
    var shown = S.all ? rows : rows.slice(0, 40);
    var body = shown.map(function (r) {
      var w = Math.round(100 * (Math.log10(r.implied_value_usd) - minLog) / (maxLog - minLog));
      return '<tr data-slug="' + esc(r.slug) + '" class="' + (sel && r.slug === sel.slug ? 'sel' : '') + '" tabindex="0">'
        + '<td class="rank mono">#' + r.rank + '</td>'
        + '<td class="name"><b>' + esc(r.name) + '</b>'
        + (r.watchlist ? '<span class="badge b-watch">WATCHLIST</span>' : '')
        + (r.fresh ? '<span class="badge b-fresh">FRESH &lt;180D</span>' : '')
        + '<small>' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.slice(0, 3).join(', ') || 'chain n/r') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</small></td>'
        + '<td><span class="tier t-' + esc(r.tier) + '">' + esc(r.tier) + '</span><small style="display:block;color:var(--mut)">' + age(r) + '</small></td>'
        + '<td class="mono">' + usd(r.tvl_usd) + '<small style="display:block">' + pct(r.change_7d) + ' <span class="flat">7d</span></small></td>'
        + '<td class="mono"><b>' + usd(r.implied_value_usd) + '</b><div class="bar"><i style="width:' + w + '%"></i></div></td>'
        + '<td class="mono hide-m">' + usd(r.pool_5pct_usd) + '</td>'
        + '<td><span class="score mono">' + r.score + '</span></td></tr>';
    }).join('');
    return '<section class="panel"><h2>Pre-token board <span class="count">— showing ' + shown.length + ' of ' + rows.length
      + ' matching · ' + D.counts.board + ' ranked · click a row for its farm plan</span></h2>'
      + '<table><thead><tr><th>Rank</th><th>Protocol</th><th>Tier</th><th>TVL · 7d</th><th>Implied value</th><th class="hide-m">5% pool*</th><th>Score</th></tr></thead>'
      + '<tbody>' + (body || '<tr><td colspan="7">No protocol matches these filters. Clear the search or pick another category.</td></tr>') + '</tbody></table>'
      + (rows.length > shown.length ? '<button class="more" id="more">Show all ' + rows.length + ' rows ↓</button>' : '')
      + '</section>';
  }

  function detail(r) {
    if (!r) return '';
    var m = r.model;
    // Band scale spans the whole board plus the 2.4x high end, so the top row's band never clips.
    var bandHi = maxLog + Math.log10(2.4);
    var lo = Math.log10(r.low_usd), hi = Math.log10(r.high_usd);
    var left = Math.round(100 * (lo - minLog) / (bandHi - minLog)), width = Math.max(4, Math.round(100 * (hi - lo) / (bandHi - minLog)));
    var compLabel = m.comps >= 3 ? m.comps + ' live peers' : 'global median, thin category';
    var drivers = [['momentum', m.momentum], ['maturity', m.maturity], ['breadth', m.breadth]]
      .sort(function (a, b) { return Math.abs(b[1] - 1) - Math.abs(a[1] - 1); })
      .map(function (d) { return d[0] + ' ' + (d[1] >= 1 ? '+' : '') + Math.round((d[1] - 1) * 100) + '%'; }).join(' · ');
    var flags = [!m.change_reported ? '7d change unreported → momentum held at 1.00' : '', !m.age_known ? 'listing date unreported → maturity held at 0.75' : ''].filter(Boolean);
    return '<aside class="panel detail"><h2>#' + r.rank + ' ' + esc(r.name) + '</h2>'
      + '<p class="meta">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ') || 'chain n/r') + ' · ' + age(r)
      + (r.watchlist ? ' · <span class="badge b-watch">WATCHLIST</span>' : ' · early, below the $50M floor') + '</p>'
      + '<div class="big mono">' + usd(r.implied_value_usd) + '</div><div class="count">implied launch value · radar score ' + r.score + '/100 · ' + esc(r.tier) + ' tier</div>'
      + '<div class="band"><div class="track"><div class="range" style="left:' + left + '%;width:' + width + '%"></div></div>'
      + '<div class="labels mono"><span>low ' + usd(r.low_usd) + '</span><span>base ' + usd(r.implied_value_usd) + '</span><span>high ' + usd(r.high_usd) + '</span></div></div>'
      + '<div class="eq mono"><code>' + usd(r.tvl_usd) + ' TVL × ' + m.comp_multiple.toFixed(2) + ' comp (' + compLabel + ') × '
      + m.momentum.toFixed(2) + ' momentum × ' + m.maturity.toFixed(2) + ' maturity × ' + m.breadth.toFixed(2) + ' breadth</code>'
      + '<div class="count" style="margin-top:4px">rank drivers vs 1.00: ' + drivers + '</div></div>'
      + '<dl class="kv"><dt>TVL (7d ' + (r.change_7d === null ? 'n/r' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + ')</dt><dd class="mono">' + usd(r.tvl_usd) + '</dd>'
      + '<dt>Illustrative 5% community pool*</dt><dd class="mono">' + usd(r.pool_5pct_usd) + '</dd>'
      + '<dt>Scenario band (0.4×–2.4×)</dt><dd class="mono">' + usd(r.low_usd) + ' – ' + usd(r.high_usd) + '</dd></dl>'
      + (flags.length ? '<div class="warn">' + flags.map(esc).join('<br>') + '</div>' : '')
      + '<h3 style="margin:14px 0 0">How to farm ' + esc(r.name) + '</h3>'
      + '<ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>'
      + '<button class="chipbtn" id="copy">Copy this farm plan</button> <span class="count" id="copied"></span>'
      + '<div class="warn">Records no token in this snapshot is not proof none exists. Verify on the protocol\'s own channels before deploying capital; never pay to claim.</div>'
      + '</aside>';
  }

  function liveTable() {
    var body = D.live.map(function (r, i) {
      return '<tr><td class="rank mono">' + (i + 1) + '</td><td class="name"><b>' + esc(r.name) + '</b><small>' + esc(r.category || '') + ' · ' + esc(r.chains.slice(0, 2).join(', ')) + '</small></td>'
        + '<td class="mono">' + esc(r.symbol || '—') + '</td><td class="mono">' + usd(r.tvl_usd) + '</td><td class="mono">' + usd(r.mcap_usd || 0) + '</td>'
        + '<td class="mono">' + (r.ratio === null ? 'n/r' : r.ratio.toFixed(2) + '×') + '</td></tr>';
    }).join('');
    return '<section class="panel"><h2>Live-token comps <span class="count">— already trading, so never ranked; they price the multiple. '
      + D.counts.live + ' live protocols set aside, top 24 by market cap shown. Global median mcap/TVL = ' + D.comps.global.toFixed(2) + '×.</span></h2>'
      + '<table><thead><tr><th>#</th><th>Protocol</th><th>Token</th><th>TVL</th><th>Market cap</th><th>mcap/TVL</th></tr></thead><tbody>' + body + '</tbody></table></section>';
  }

  function heldTable() {
    var body = D.held.map(function (r) {
      return '<tr><td class="name"><b>' + esc(r.name) + '</b><small>' + esc(r.slug) + '</small></td><td>' + esc(r.category || '') + '</td><td class="mono">' + usd(r.tvl_usd) + '</td></tr>';
    }).join('');
    return '<section class="panel"><h2>Held queue <span class="count">— ' + D.held.length + ' above-floor protocols record no token but the house watchlist did not keep them, '
      + 'which points to a parent protocol whose token may already trade. The snapshot has no parent field, so the radar holds them out of the ranking instead of guessing — check the parent before farming.</span></h2>'
      + '<table><thead><tr><th>Protocol</th><th>Category</th><th>TVL</th></tr></thead><tbody>' + body + '</tbody></table></section>';
  }

  function footer() {
    return '<footer><b>Method &amp; limits.</b> Board = all ' + D.counts.watchlist + ' watchlist protocols + every rankable pre-token protocol below the $'
      + (D.floor_usd / 1e6) + 'M floor (' + D.counts.early + ' early) = ' + D.counts.board + ' rows. Wrapped, staked, bridged, CEX and versioned products ('
      + D.counts.set_aside + ') are set aside as someone else\'s token; live-token protocols (' + D.counts.live + ') only calibrate the multiple. '
      + '*The 5% pool and scenario band are illustrative arithmetic on the implied value, not a promised airdrop, allocation or return. '
      + 'Implied value is this radar\'s claim from the snapshot\'s own figures; it does not predict whether or when a token launches. '
      + 'Farming costs gas and puts capital at risk — size positions you can afford to lose.</footer>';
  }

  // ---- render + events ------------------------------------------------------
  function render() {
    var rows = filtered(); var sel = selected(rows);
    var main = S.view === 'live' ? liveTable() : S.view === 'held' ? heldTable() : boardTable(rows, sel);
    app.innerHTML = header() + toolbar()
      + '<div class="layout' + (S.detail ? ' focus' : '') + '">' + main + detail(sel) + '</div>' + footer();
    app.setAttribute('aria-busy', 'false');
    var on = function (id, ev, fn) { var el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on('q', 'input', function (e) { S.q = e.target.value; writeHash(); render(); var q = document.getElementById('q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); });
    ['cat', 'chain', 'tier', 'sort'].forEach(function (id) { on(id, 'change', function (e) { S[id] = e.target.value; writeHash(); render(); }); });
    on('watch', 'change', function (e) { S.watch = e.target.checked; writeHash(); render(); });
    on('more', 'click', function () { S.all = true; writeHash(); render(); });
    document.querySelectorAll('[data-view]').forEach(function (b) { b.addEventListener('click', function () { S.view = b.dataset.view; writeHash(); render(); }); });
    document.querySelectorAll('tbody tr[data-slug]').forEach(function (tr) {
      var pick = function () { S.detail = tr.dataset.slug; writeHash(); render(); };
      tr.addEventListener('click', pick);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') pick(); });
    });
    on('copy', 'click', function () {
      var text = sel.name + ' farm plan (rank #' + sel.rank + ', implied ' + usd(sel.implied_value_usd) + ')\n'
        + sel.farm_steps.map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n');
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { document.getElementById('copied').textContent = 'copied ✓'; });
    });
  }
  window.addEventListener('hashchange', function () { S = readHash(); render(); });
  render();
})();
