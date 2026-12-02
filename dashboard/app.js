// Token Launch Radar dashboard (radar-2). Plain script, no framework, no network: everything it
// shows comes from window.RADAR in the data.js that main.ts writes beside dashboard/ — the board's
// own rows, farm plans included, so what the page prints and what board.json carries are one text.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watch: false, tab: 'pre', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) { return n === null || n === undefined ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(d)) + 'd';
  }
  function round4(n) { return Math.round(n * 1e4) / 1e4; }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  // The model, recomputed in the page exactly as lib/model.ts computes it: every multiplier is
  // rounded to 4 decimals before use, so this must reproduce board.json's implied value to the dollar.
  function impliedOf(r) {
    var m = DATA.model;
    var growth = clamp(r.change_7d === null ? 0 : r.change_7d, m.growth_floor, m.growth_cap);
    var g = round4(1 + (growth / 100) * m.growth_weight);
    var age = r.age_days === null ? m.unknown_age_days : r.age_days;
    var mat = round4(m.maturity_floor + (clamp(age, 0, m.maturity_days) / m.maturity_days) * m.maturity_range);
    var br = round4(m.breadth_base + m.breadth_per_chain * Math.min(r.chains.length, m.breadth_max_chains));
    return Math.max(1, Math.round(r.tvl_usd * r.category_multiple * g * mat * br));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function readHash() {
    if (!window.location.hash) return;
    var p = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (p.get('q')) state.q = p.get('q');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('watch') === '1') state.watch = true;
    if (p.get('p')) state.selected = p.get('p');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.watch) p.set('watch', '1');
    if (state.selected) p.set('p', state.selected);
    var s = p.toString();
    window.history.replaceState(null, '', s ? '#' + s : window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category || '', r.chains.join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : 1;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }),
        el('span', { class: 'brand-name' }, 'Token Launch ', el('em', { text: 'Radar' }))),
      el('div', { class: 'top-meta' },
        el('span', { class: 'chip' }, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', { class: 'chip' }, 'Source ', el('b', { text: 'DefiLlama index' })),
        el('span', { class: 'chip' }, 'Model ', el('b', { text: DATA.model_version })))
    );
  }

  function lede() {
    var total = DATA.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', null, 'Protocols with ', el('span', { class: 'hl', text: 'no token yet' }), ', ranked by what a launch could be worth'),
        el('p', { text: 'Every protocol in the sealed DefiLlama snapshot that records no token was scored by one published model: what the market pays for TVL in its category, its 7-day momentum, how long it has run tokenless, and how many chains it spans. The ' + DATA.watchlist_size + '-protocol watchlist (TVL at or above $' + Math.round(DATA.floor_usd / 1e6) + 'M) is fully covered; the radar adds the strongest early protocols below that floor. Implied value is a model estimate, never a promise of a launch.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Rows ranked' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Combined implied value' }), el('b', { text: fmtUsd(total) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live tokens set aside' }), el('b', { text: String(DATA.live_size) })))
    );
  }

  function chart() {
    var top = DATA.rows.slice(0, 10);
    var max = top[0].implied_value_usd || 1;
    var box = el('section', { class: 'chart' },
      el('h2', { text: 'Top 10 by implied launch value' }),
      el('p', { class: 'sub', text: 'Select any bar to open that protocol\u2019s model breakdown and farm plan.' }));
    top.forEach(function (r) {
      box.appendChild(el('div', { class: 'row', tabindex: '0', onclick: function () { openDetail(r.slug); } },
        el('span', { class: 'rk num', text: '#' + r.rank }),
        el('span', { class: 'nm', text: r.name }),
        el('span', { class: 'track' }, el('span', { class: 'fill', style: 'display:block;width:' + Math.max(2, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
        el('span', { class: 'val num', text: fmtUsd(r.implied_value_usd) })));
    });
    return box;
  }

  function controls() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.flatMap(function (r) { return r.chains; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    function select(id, label, values, current, onChange) {
      var s = el('select', { id: id, 'aria-label': label },
        el('option', { value: 'all', text: label === 'Category' ? 'All categories' : 'All chains' }),
        values.map(function (v) { return el('option', { value: v, text: v, selected: v === current ? 'selected' : null }); }));
      s.addEventListener('change', function () { onChange(s.value); writeHash(); render(); });
      return s;
    }
    var watchBox = el('input', { type: 'checkbox', id: 'watch' });
    if (state.watch) watchBox.setAttribute('checked', 'checked');
    watchBox.addEventListener('change', function () { state.watch = watchBox.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'pre'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live tokens', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }),
        select('category', 'Category', cats, state.category, function (v) { state.category = v; })),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }),
        select('chain', 'Chain', chains, state.chain, function (v) { state.chain = v; })),
      el('label', { class: 'field check' }, watchBox, ' Watchlist only'),
      el('div', { class: 'field' }, el('span', { class: 'lab', text: 'View' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre' ? rows().length + ' of ' + DATA.board_size + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () {
        if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; }
        render();
      } }, label + (state.sort === key ? (state.dir < 0 ? ' \u25bc' : ' \u25b2') : '')));
  }

  function boardTable() {
    var list = sorted(rows());
    if (!list.length) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { class: 'sub', text: 'Clear the search or widen the filters to see the board again.' }),
        el('button', { class: 'button', type: 'button', text: 'Clear filters', onclick: function () {
          state.q = ''; state.category = 'all'; state.chain = 'all'; state.watch = false; writeHash(); render();
        } })));
    }
    var max = DATA.rows[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var nameCell = el('div', { class: 'name' },
        el('b', null, r.name, r.watchlist ? el('span', { class: 'badge', text: 'Watchlist' }) : null),
        el('span', { class: 'sub', text: (r.category || 'Other') + ' \u00b7 ' + (r.chains.length ? r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') : 'no chain listed') }));
      tbody.appendChild(el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, nameCell),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: '\u00d7' + r.category_multiple.toFixed(2) }),
        el('td', null, el('div', { class: 'implied' },
          el('span', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) }))),
        el('td', null, el('span', { class: 'status', text: 'no token' }))));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null,
        el('caption', { class: 'sub', text: 'Pre-token protocols ranked by implied launch value. Select a row for its full model breakdown and farm plan.' }),
        el('thead', null, el('tr', null,
          sortHeader('implied', 'Rank'), sortHeader('name', 'Protocol'), sortHeader('tvl', 'TVL'),
          sortHeader('growth', '7d change'), sortHeader('age', 'Age'), el('th', { scope: 'col', text: 'Category \u00d7' }),
          sortHeader('implied', 'Implied value'), el('th', { scope: 'col', text: 'Token' }))),
        tbody)));
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'status', text: 'trades' })),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' \u00b7 ' + (r.chains.slice(0, 2).join(', ') || 'no chain listed') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) })));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' },
      el('table', null,
        el('caption', { class: 'sub', text: 'These protocols already have a token: their market cap is a market fact, so they are set aside from the pre-token ranking. Their category medians are what price the board.' }),
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }),
          el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d change' }),
          el('th', { scope: 'col', text: 'Market cap' }))),
        tbody)));
  }

  function modelPanel() {
    var m = DATA.model;
    var peers = el('tbody');
    DATA.category_multiples.slice(0, 8).forEach(function (c) {
      peers.appendChild(el('tr', null,
        el('td', { text: c.category }), el('td', { class: 'num', text: String(c.peers) }),
        el('td', { class: 'num', text: '\u00d7' + c.multiple.toFixed(2) })));
    });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'The radar-2 model, stated in full' }),
      el('p', { class: 'sub', text: 'One function scores every protocol from the snapshot\u2019s own figures. No name is special-cased and no row is hand-picked; open any row and the page recomputes its value from the printed inputs.' }),
      el('div', { class: 'formula', text: 'implied = round( TVL \u00d7 categoryMultiple \u00d7 growthMult \u00d7 maturityMult \u00d7 breadthMult )' }),
      el('div', { class: 'factors' },
        el('div', { class: 'factor' }, el('b', { text: 'Category multiple \u00d7' + DATA.global_multiple.toFixed(2) + ' global' }),
          el('p', { text: 'The median market-cap / TVL of live-token protocols in the same category (at least ' + m.peer_min_count + ' peers, else the global median), clamped to [' + m.peer_multiple_floor + ', ' + m.peer_multiple_cap + ']. What the market pays for a dollar of TVL in this kind of protocol.' })),
        el('div', { class: 'factor' }, el('b', { text: 'Growth' }),
          el('p', { text: '1 + clamp(7-day TVL change, ' + m.growth_floor + '%, +' + m.growth_cap + '%) \u00d7 ' + m.growth_weight + '. Momentum counts, but one hot week cannot dominate a launch value.' })),
        el('div', { class: 'factor' }, el('b', { text: 'Maturity' }),
          el('p', { text: m.maturity_floor + ' + ' + m.maturity_range + ' \u00d7 age / ' + m.maturity_days + ' days (unknown age counts as ' + m.unknown_age_days + '). Years without a token mean the launch window is still ahead, not behind.' })),
        el('div', { class: 'factor' }, el('b', { text: 'Breadth' }),
          el('p', { text: m.breadth_base + ' + ' + m.breadth_per_chain + ' per chain, up to ' + m.breadth_max_chains + ' chains. TVL spread across chains is harder to fake and reaches more farmers.' }))),
      el('div', { class: 'peers' },
        el('h3', { text: 'Richest category multiples in this snapshot' }),
        el('table', null, el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Live peers' }),
          el('th', { scope: 'col', text: 'Median mcap / TVL' }))), peers))
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); render(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var check = impliedOf(row);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'sub', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? ' \u00b7 watchlist' : ' \u00b7 early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' \u00b7 ' + (row.chains.length ? row.chains.join(', ') : 'no chain listed') + ' \u00b7 first listed ' + (row.listed_at || 'date unknown') })),
      el('button', { class: 'close', type: 'button', text: 'Close', onclick: function () { dialog.close(); } })));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Why this implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category multiple' }), el('b', { class: 'num', text: '\u00d7' + row.category_multiple.toFixed(4) })),
        el('div', null, el('span', { text: 'Growth \u00d7 (' + fmtPct(row.change_7d) + ' 7d)' }), el('b', { class: 'num', text: '\u00d7' + row.growth_multiplier.toFixed(4) })),
        el('div', null, el('span', { text: 'Maturity \u00d7 (' + fmtAge(row.age_days) + ' tokenless)' }), el('b', { class: 'num', text: '\u00d7' + row.maturity_multiplier.toFixed(4) })),
        el('div', null, el('span', { text: 'Breadth \u00d7 (' + row.chains.length + ' chains)' }), el('b', { class: 'num', text: '\u00d7' + row.breadth_multiplier.toFixed(4) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied launch value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))),
      el('p', { class: 'sub', text: 'The page recomputes this row from the printed inputs as ' + fmtUsd(check) + (check === row.implied_value_usd ? ' — the same dollar board.json carries.' : ' — which differs from the board, so the data would be stale.') + ' An estimate of what a launch could be worth, not a price and not a promise that a token will exist.' })));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan — ' + row.farm_steps.length + ' steps' }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        return el('li', null,
          el('b', { text: at >= 0 ? s.slice(0, at) : s }),
          at >= 0 ? el('span', { class: 'cost', text: s.slice(at + 1) }) : null);
      }))));
    dialog.appendChild(el('p', { class: 'foot sub', text: 'Farming is speculation with real funds at risk: costs and times are planning estimates from the protocol\u2019s category, chains, TVL and age, and a plan never guarantees an allocation.' }));
    if (!dialog.isConnected) app.appendChild(dialog);
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }

  function render() {
    var selected = state.selected;
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    if (state.tab === 'pre') shell.appendChild(chart());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre' ? boardTable() : liveTable());
    if (state.tab === 'pre') shell.appendChild(modelPanel());
    shell.appendChild(el('footer', { text: 'Built from the sealed snapshot of ' + DATA.as_of + ' (' + DATA.source + '). Records say a protocol has no token on record; that is not proof none exists anywhere. This page runs fully offline.' }));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (selected) openDetail(selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();
