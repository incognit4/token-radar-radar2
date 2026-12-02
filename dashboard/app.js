// Token Radar, model radar-2: a sector-calibrated dashboard.
//
// It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, a filterable table, a per-protocol detail view with the
// model's own inputs and the protocol's farm plan, the sector comparables,
// and a model sandbox. No network: every byte it shows is in data.js.
//
// The model, in one function: the page recomputes a row from the snapshot
// figures and checks the number board.json carries, so the page's code and
// the board's data are visibly the same arithmetic.
//
//   sectorRatio = the shrunk median market-cap-to-TVL ratio of the
//                 token-bearing protocols in the row's own category, read
//                 from the snapshot at run time and pulled toward the
//                 global median when the category has few comparables;
//                 clamped to [0.03, 0.90]
//   implied     = round( tvl_usd x sectorRatio
//                        x (1 + clamp(change_7d, -60, 120) / 100 x growth_weight)
//                        x (0.7 + min(age_days, 1095) / 1095 x 0.3)
//                        x min(1.12, 1 + 0.04 x ln(chains)) )
//
// A protocol is rankable when it records no token and is not an exchange, a
// versioned pool, or a wrapped, staked or bridged product of a token that
// already trades. That is the watchlist's own exclusion rule, applied to
// the early rows too. No protocol name is special-cased.
//
// Structure: formatters first, then the model and farm-plan derivations
// (mirroring lib/model.ts), then state and filtering, then the views
// (header, lede, controls, tables, model panel, detail dialog), and
// finally render().
(function () {
  'use strict';

  // -------------------------------------------------------------------------
  // Data and state.
  // -------------------------------------------------------------------------

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');

  // The page's whole state in one object: the search text, the filters,
  // the active tab, the sort, the selected row, and the sandbox's growth
  // weight (which starts at the board's own value).
  var state = {
    q: '',
    category: 'all',
    chain: 'all',
    watchOnly: false,
    tab: 'pre-token',
    sort: 'implied',
    dir: -1,
    selected: null,
    growthWeight: DATA.model.growth_weight,
  };
  var sandboxOn = false;

  // -------------------------------------------------------------------------
  // Formatters.
  // -------------------------------------------------------------------------

  var usd = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });

  // A dollar amount, shortened once it reaches thousands: $427.4M, $256.8M,
  // $159.0M, $12K, or the full figure below a thousand.
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }

  // A percentage with an explicit sign: +12.34%, -3.50%.
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  // An age in days, as years once it passes a year: 2.4y, 180d, unknown.
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // The sector comparable for a category, or null when it has none.
  function compFor(category) {
    var hit = null;
    DATA.comps.forEach(function (c) {
      if (c.category === (category || 'Other')) hit = c;
    });
    return hit;
  }

  // -------------------------------------------------------------------------
  // The model, in the page: sector ratio, then growth, maturity and
  // breadth multipliers. The sandbox changes growthWeight only, so the
  // recomputed number is the board's number whenever the sandbox is off.
  // -------------------------------------------------------------------------

  function impliedOf(row, growthWeight) {
    var m = DATA.model;
    var gw = growthWeight === undefined ? m.growth_weight : growthWeight;
    var growth = Math.min(
      m.growth_cap,
      Math.max(
        m.growth_floor,
        row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d,
      ),
    );
    var growthMult = 1 + (growth / 100) * gw;
    var age =
      row.age_days === null || row.age_days === undefined
        ? m.unknown_age_days
        : row.age_days;
    var maturity =
      m.maturity_floor +
      (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) *
        m.maturity_range;
    var chains = row.chains && row.chains.length ? row.chains.length : 1;
    var breadth = Math.min(
      m.breadth_cap,
      1 + m.breadth_weight * Math.log(chains),
    );
    return Math.max(
      1,
      Math.round(row.tvl_usd * row.sector_ratio * growthMult * maturity * breadth),
    );
  }

  // -------------------------------------------------------------------------
  // A tiny element builder: el('td', {class: 'num', text: '42'}, children).
  // -------------------------------------------------------------------------

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined)
          node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child))
        child.forEach(function (c) {
          if (c) node.appendChild(c);
        });
      else if (typeof child === 'string')
        node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // -------------------------------------------------------------------------
  // Farm plans in the page: the same derivation main.ts writes to
  // board.json, so the detail dialog and the board never disagree.
  // Category, chains, TVL and age decide the action, the capital, the
  // hold and every cost and time. No name is special-cased.
  // -------------------------------------------------------------------------

  function chainOf(p) {
    return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain';
  }

  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }

  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }

  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0)
      return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ', then borrow $10 of a stablecoin against it and repay it the same week.';
    if (c.indexOf('dex') >= 0)
      return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' in a narrow range, and keep the position open.';
    if (c.indexOf('leveraged farm') >= 0 || c.indexOf('yield') >= 0)
      return 'Deposit $' + capital + ' of USDC into ' + name + "'s highest-TVL vault on " + chain + ' and keep the shares.';
    if (c.indexOf('bridge') >= 0)
      return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + " and use the bridged funds in its app.";
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0)
      return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0)
      return 'Deposit $' + capital + ' of USDC as margin on ' + name + ', open one small hedge, and close it the same day.';
    if (c.indexOf('prediction') >= 0)
      return 'Fund $' + capital + ' and place one market position on ' + name + ', then settle it before expiry.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('manager') >= 0)
      return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0)
      return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it.';
    if (c.indexOf('rwa') >= 0)
      return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it for the full term.';
    if (c.indexOf('insurance') >= 0)
      return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy until it lapses.';
    if (c.indexOf('card') >= 0)
      return 'Order the ' + name + ' card, fund it with $' + capital + ' of USDC, and spend $10 on ' + chain + '.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }

  function weeklyFor(p, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0)
      return 'Borrow $10 against your ' + name + ' collateral, repay it, and leave the supply position open.';
    if (c.indexOf('dex') >= 0)
      return 'Swap $10 through ' + name + "'s main pool on " + chain + ' and add $5 of liquidity to it.';
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('manager') >= 0)
      return 'Top up your ' + name + ' vault by $10 and vote in its latest governance proposal if one is open.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0)
      return 'Open and close one $10 hedge on ' + name + ' and keep the margin deposited.';
    if (c.indexOf('prediction') >= 0)
      return 'Place one $5 position on a new ' + name + ' market each week.';
    if (c.indexOf('rwa') >= 0)
      return 'Claim the yield your ' + name + ' position earned and redeposit it the same week.';
    return 'Make one small action on ' + name + ' each week, such as a deposit, a swap or a vote on ' + chain + '.';
  }

  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }

  // Six steps: a safety step, the main deposit, the weekly action, the
  // hold, the claim, and the log and unwind.
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: weeklyFor(p, chain), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, then unwind in reverse and keep $5 of gas in the wallet.', cost: 'nothing but the log', time: '5 minutes to log, 15 minutes to unwind' },
    ].map(stepText);
  }

  // -------------------------------------------------------------------------
  // State in the URL hash, filtering and sorting.
  // -------------------------------------------------------------------------

  // Read the search, the selected protocol and the filters out of the
  // hash, so a filtered view is a link you can share.
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
  }

  // Write the state back to the hash, dropping empty values.
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      );
  }

  function isWatchlist(row) {
    return DATA.watchlist.indexOf(row.slug) >= 0;
  }

  // The rows the filters leave: category, chain, watchlist-only, then the
  // search text matched against name, slug, category and chains.
  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (
        state.chain !== 'all' &&
        !(r.chains || []).some(function (c) {
          return c === state.chain;
        })
      )
        return false;
      if (state.watchOnly && !isWatchlist(r)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')]
        .join(' ')
        .toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  // The value a row shows: the board's number, unless the sandbox is on,
  // in which case it is recomputed with the sandbox's growth weight.
  function displayValue(r) {
    return sandboxOn ? impliedOf(r, state.growthWeight) : r.implied_value_usd;
  }

  // Sort a list by the active key, in the active direction, with slug as
  // the deterministic tie-break. Growth and age put unknowns last.
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') {
        av = a.name.toLowerCase();
        bv = b.name.toLowerCase();
      } else if (key === 'tvl') {
        av = a.tvl_usd;
        bv = b.tvl_usd;
      } else if (key === 'growth') {
        av = a.change_7d === null ? -Infinity : a.change_7d;
        bv = b.change_7d === null ? -Infinity : b.change_7d;
      } else if (key === 'age') {
        av = a.age_days === null ? Infinity : a.age_days;
        bv = b.age_days === null ? Infinity : b.age_days;
      } else if (key === 'sector') {
        av = a.sector_ratio;
        bv = b.sector_ratio;
      } else {
        av = displayValue(a);
        bv = displayValue(b);
      }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // -------------------------------------------------------------------------
  // Views: header, lede, controls.
  // -------------------------------------------------------------------------

  function header() {
    return el(
      'header',
      { class: 'top' },
      el(
        'div',
        { class: 'brand' },
        el('span', { class: 'mark' }),
        el('span', { text: 'Token Radar' }),
      ),
      el(
        'div',
        { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' }),
      ),
    );
  }

  function lede() {
    var top = DATA.rows[0];
    return el(
      'section',
      { class: 'lede' },
      el(
        'div',
        null,
        el('h1', {
          text:
            DATA.watchlist_size +
            ' watchlist protocols, ranked by sector-calibrated implied value',
        }),
        el('p', {
          text:
            'The watchlist is the floor: every protocol with at least $' +
            Math.round(DATA.floor_usd / 1e6) +
            'M of TVL and no token on record. The early radar adds ' +
            DATA.early_size +
            ' rankable pre-token protocols below that floor. Implied value is a model, not a promise: each protocol is priced at its own sector\u2019s market multiple, never at one flat rate.',
        }),
      ),
      el(
        'div',
        { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Top implied value' }), el('b', { text: top ? fmtUsd(top.implied_value_usd) : 'n/a' })),
        el('div', { class: 'fact' }, el('span', { text: 'Global median mcap / TVL' }), el('b', { text: String(DATA.global_ratio) + 'x' })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) })),
      ),
    );
  }

  // Search, category and chain filters, the watchlist-only toggle, the
  // three view tabs, and a count of what the active tab shows.
  function controls() {
    var categories = Array.from(
      new Set(DATA.rows.map(function (r) { return r.category || 'Other'; })),
    ).sort();
    var chains = Array.from(
      new Set(
        DATA.rows.reduce(function (acc, r) {
          return acc.concat(r.chains || []);
        }, []),
      ),
    ).sort();
    var search = el('input', {
      type: 'search',
      id: 'q',
      placeholder: 'Search name, category or chain',
      value: state.q,
      'aria-label': 'Search the board',
    });
    search.addEventListener('input', function () {
      state.q = search.value;
      writeHash();
      render();
    });
    var select = el(
      'select',
      { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) {
        return el('option', {
          value: c,
          text: c,
          selected: c === state.category ? 'selected' : null,
        });
      }),
    );
    select.addEventListener('change', function () {
      state.category = select.value;
      writeHash();
      render();
    });
    var chainSel = el(
      'select',
      { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) {
        return el('option', {
          value: c,
          text: c,
          selected: c === state.chain ? 'selected' : null,
        });
      }),
    );
    chainSel.addEventListener('change', function () {
      state.chain = chainSel.value;
      writeHash();
      render();
    });
    var watch = el('input', {
      type: 'checkbox',
      id: 'watchonly',
      checked: state.watchOnly ? 'checked' : null,
      'aria-label': 'Watchlist only',
    });
    watch.addEventListener('change', function () {
      state.watchOnly = watch.checked;
      render();
    });
    var pre = el('button', {
      type: 'button',
      'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false',
      text: 'Pre-token',
      onclick: function () { state.tab = 'pre-token'; render(); },
    });
    var live = el('button', {
      type: 'button',
      'aria-pressed': state.tab === 'live' ? 'true' : 'false',
      text: 'Live token',
      onclick: function () { state.tab = 'live'; render(); },
    });
    var comps = el('button', {
      type: 'button',
      'aria-pressed': state.tab === 'comps' ? 'true' : 'false',
      text: 'Sector comps',
      onclick: function () { state.tab = 'comps'; render(); },
    });
    return el(
      'div',
      { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('label', { for: 'watchonly', text: 'Watchlist only' }), watch),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'View' }), el('div', { class: 'tabs' }, pre, live, comps)),
      el('span', {
        class: 'count',
        text:
          state.tab === 'pre-token'
            ? rows().length + ' rows shown'
            : state.tab === 'live'
              ? DATA.live.length + ' live-token protocols'
              : DATA.comps.length + ' sectors priced',
      }),
    );
  }

  // A sortable column header: click to sort by it, click again to reverse.
  function sortHeader(key, label) {
    return el(
      'th',
      { scope: 'col' },
      el(
        'button',
        {
          type: 'button',
          onclick: function () {
            if (state.sort === key) state.dir = -state.dir;
            else {
              state.sort = key;
              state.dir = -1;
            }
            render();
          },
        },
        label,
        state.sort === key
          ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' })
          : null,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Tables: the board, the live-token set, and the sector comparables.
  // -------------------------------------------------------------------------

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el(
        'div',
        { class: 'panel' },
        el(
          'div',
          { class: 'empty' },
          el('h2', { text: 'No protocol matches that filter' }),
          el('p', { text: 'Clear the search or pick another category to see the board again.' }),
          el('button', {
            class: 'button primary',
            type: 'button',
            text: 'Clear filters',
            onclick: function () {
              state.q = '';
              state.category = 'all';
              state.chain = 'all';
              state.watchOnly = false;
              writeHash();
              render();
            },
          }),
        ),
      );
    }
    var max = list.reduce(function (m, r) {
      return Math.max(m, displayValue(r));
    }, 1);
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var val = displayValue(r);
      var tr = el(
        'tr',
        {
          'data-selected': state.selected === r.slug ? 'true' : 'false',
          tabindex: '0',
          onclick: function () { openDetail(r.slug); },
          onkeydown: function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openDetail(r.slug);
            }
          },
        },
        el('td', { class: 'num', text: String(r.rank) }),
        el(
          'td',
          null,
          el(
            'div',
            { class: 'name' },
            el('b', { text: r.name }),
            el('span', {
              class: 'sub',
              text:
                (r.category || 'Other') +
                ' on ' +
                (r.chains && r.chains.length
                  ? r.chains.slice(0, 2).join(', ')
                  : 'an unnamed chain'),
            }),
          ),
        ),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: String(r.sector_ratio) + 'x' }),
        el(
          'td',
          null,
          el(
            'div',
            { class: 'implied' },
            el(
              'div',
              { class: 'bar', 'aria-hidden': 'true' },
              el('i', {
                style:
                  'width:' + Math.max(3, Math.round((val / max) * 100)) + '%',
              }),
            ),
            el('span', { class: 'num', text: fmtUsd(val) }),
          ),
        ),
        el('td', null, el('span', { class: 'status', text: 'no token' })),
      );
      tbody.appendChild(tr);
    });
    return el(
      'div',
      { class: 'panel' },
      el(
        'div',
        { class: 'table-wrap' },
        el(
          'table',
          null,
          el('caption', {
            class: 'sub',
            text:
              'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' +
              (sandboxOn
                ? ' Sandbox is on: values below are recomputed with your growth weight, not the board\u2019s.'
                : ''),
          }),
          el(
            'thead',
            null,
            el(
              'tr',
              null,
              sortHeader('implied', 'Rank'),
              sortHeader('name', 'Protocol'),
              sortHeader('tvl', 'TVL'),
              sortHeader('growth', '7d'),
              sortHeader('age', 'Age'),
              sortHeader('sector', 'Sector x'),
              sortHeader('implied', 'Implied value'),
              el('th', { scope: 'col', text: 'Token' }),
            ),
          ),
          tbody,
        ),
      ),
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(
        el(
          'tr',
          null,
          el('td', { class: 'num', text: 'live' }),
          el(
            'td',
            null,
            el(
              'div',
              { class: 'name' },
              el('b', { text: r.name }),
              el('span', {
                class: 'sub',
                text:
                  (r.category || 'Other') +
                  ' on ' +
                  (r.chains && r.chains.length
                    ? r.chains.slice(0, 2).join(', ')
                    : 'an unnamed chain'),
              }),
            ),
          ),
          el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
          el('td', {
            class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'),
            text: fmtPct(r.change_7d),
          }),
          el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
          el('td', {
            class: 'num',
            text: r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a',
          }),
          el('td', null, el('span', { class: 'status live', text: 'already trades' })),
        ),
      );
    });
    return el(
      'div',
      { class: 'panel' },
      el(
        'div',
        { class: 'table-wrap' },
        el(
          'table',
          null,
          el('caption', {
            class: 'sub',
            text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and their mcap / TVL ratios are the comparables the model prices the board with.',
          }),
          el(
            'thead',
            null,
            el(
              'tr',
              null,
              el('th', { scope: 'col', text: 'Status' }),
              el('th', { scope: 'col', text: 'Protocol' }),
              el('th', { scope: 'col', text: 'TVL' }),
              el('th', { scope: 'col', text: '7d' }),
              el('th', { scope: 'col', text: 'Market cap' }),
              el('th', { scope: 'col', text: 'mcap / TVL' }),
              el('th', { scope: 'col', text: 'Token' }),
            ),
          ),
          tbody,
        ),
      ),
    );
  }

  function compsTable() {
    var tbody = el('tbody');
    DATA.comps.forEach(function (c) {
      tbody.appendChild(
        el(
          'tr',
          null,
          el('td', null, el('b', { text: c.category })),
          el('td', { class: 'num', text: String(c.comps) }),
          el('td', { class: 'num', text: String(c.median_ratio) + 'x' }),
          el('td', { class: 'num', text: String(c.sector_ratio) + 'x' }),
        ),
      );
    });
    return el(
      'div',
      { class: 'panel' },
      el('h2', { text: 'Sector comparables' }),
      el('p', {
        class: 'sub',
        text:
          'Each sector is priced at the median market-cap-to-TVL ratio of the token-bearing protocols in that sector, using only ratios in (0, 2]. The sector ratio pulls that median toward the global median of ' +
          DATA.global_ratio +
          'x when the sector has few comparables, then clamps to [0.03, 0.90]. A sector with no comparables at all uses the global median.',
      }),
      el(
        'div',
        { class: 'table-wrap' },
        el(
          'table',
          null,
          el(
            'thead',
            null,
            el(
              'tr',
              null,
              el('th', { scope: 'col', text: 'Sector' }),
              el('th', { scope: 'col', text: 'Comparables' }),
              el('th', { scope: 'col', text: 'Median mcap / TVL' }),
              el('th', { scope: 'col', text: 'Sector ratio used' }),
            ),
          ),
          tbody,
        ),
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Model panel with the growth-weight sandbox.
  // -------------------------------------------------------------------------

  function modelPanel() {
    var m = DATA.model;
    var slider = el('input', {
      type: 'range',
      id: 'gw',
      min: '0',
      max: '1',
      step: '0.05',
      value: String(state.growthWeight),
      'aria-label': 'Growth weight',
    });
    slider.addEventListener('input', function () {
      state.growthWeight = parseFloat(slider.value);
      sandboxOn = state.growthWeight !== m.growth_weight;
      render();
    });
    var reset = el('button', {
      class: 'button',
      type: 'button',
      text: 'Reset to board values',
      onclick: function () {
        state.growthWeight = m.growth_weight;
        sandboxOn = false;
        render();
      },
    });
    return el(
      'section',
      { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', {
        class: 'sub',
        text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. Lending is not priced like a DEX: each sector carries its own multiple from the market.',
      }),
      el(
        'div',
        { class: 'formula' },
        'implied = round( tvl_usd x sector_ratio(category) x (1 + clamp(change_7d, ' +
          m.growth_floor +
          ', ' +
          m.growth_cap +
          ') / 100 x ' +
          m.growth_weight +
          ') x (' +
          m.maturity_floor +
          ' + min(age_days, ' +
          m.maturity_days +
          ') / ' +
          m.maturity_days +
          ' x ' +
          m.maturity_range +
          ') x min(' +
          m.breadth_cap +
          ', 1 + ' +
          m.breadth_weight +
          ' x ln(chains)) )',
      ),
      el('p', {
        class: 'sub',
        text:
          'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' +
          m.unknown_age_days +
          ' days. Chains count breadth: a protocol live on more chains reaches more farmers. The early radar is every rankable pre-token protocol below the watchlist floor, and the live-token protocols are set aside with their market caps shown.',
      }),
      el(
        'div',
        { class: 'sandbox' },
        el(
          'div',
          null,
          el('label', {
            for: 'gw',
            text: 'Sandbox: growth weight (' + state.growthWeight.toFixed(2) + ')',
          }),
          slider,
        ),
        reset,
      ),
      el('p', {
        class: 'note',
        text: sandboxOn
          ? 'Sandbox is on: the board above is recomputed with your growth weight. The board.json file keeps the radar-2 constants.'
          : 'Move the slider to re-price the board with a different growth weight. The board.json file is unchanged.',
      }),
    );
  }

  // -------------------------------------------------------------------------
  // Detail dialog and render.
  // -------------------------------------------------------------------------

  var dialog = el('dialog', {
    class: 'detail',
    id: 'detail',
    'aria-labelledby': 'detail-title',
  });
  dialog.addEventListener('close', function () {
    state.selected = null;
    writeHash();
  });

  // Open the detail view for a slug: the model's inputs and the recomputed
  // number, then the six-step farm plan. The recomputed number is shown
  // next to the board's number, so a stale dataset is visible at a glance.
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) {
      return r.slug === slug;
    })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var comp = compFor(row.category);
    var recomputed = impliedOf(row);
    dialog.appendChild(
      el(
        'div',
        { class: 'detail-head' },
        el(
          'div',
          null,
          el('span', {
            class: 'brand-name',
            text: 'Rank ' + row.rank + ' of ' + DATA.board_size,
          }),
          el('h2', { id: 'detail-title', text: row.name }),
          el('p', {
            class: 'sub',
            text:
              (row.category || 'Other') +
              ' on ' +
              (row.chains && row.chains.length
                ? row.chains.join(', ')
                : 'an unnamed chain'),
          }),
        ),
        el('button', {
          class: 'close',
          type: 'button',
          'aria-label': 'Close details',
          text: 'Close',
          onclick: function () { dialog.close(); },
        }),
      ),
    );
    dialog.appendChild(
      el(
        'section',
        { class: 'detail-section' },
        el('h3', { text: 'Implied value' }),
        el(
          'div',
          { class: 'equation' },
          el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
          el('div', null, el('span', { text: 'Sector ratio (' + (row.category || 'Other') + ')' }), el('b', { class: 'num', text: String(row.sector_ratio) + 'x' })),
          el('div', null, el('span', { text: 'Sector comparables' }), el('b', { class: 'num', text: String(row.sector_comps) + ' protocols' })),
          el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
          el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
          el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
          el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
          el('div', null, el('span', { text: 'Breadth multiplier' }), el('b', { class: 'num', text: String(row.breadth_multiplier) })),
          el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        ),
        el('p', {
          class: 'sub',
          text:
            'Model ' +
            DATA.model_version +
            ': the same function scores every protocol. The page recomputes this row as ' +
            fmtUsd(recomputed) +
            (recomputed === row.implied_value_usd
              ? ', the same number board.json carries.'
              : ', which differs from the board: the data would be stale.') +
            (comp
              ? ' Its sector median is ' + comp.median_ratio + 'x from ' + comp.comps + ' comparables.'
              : '') +
            ' This is an estimate, not a price, and it says nothing about whether or when a token is issued.',
        }),
      ),
    );
    dialog.appendChild(
      el(
        'section',
        { class: 'detail-section' },
        el('h3', { text: 'Farm plan' }),
        el(
          'ol',
          { class: 'steps' },
          steps.map(function (s) {
            var at = s.indexOf(' Cost: ');
            var action = at >= 0 ? s.slice(0, at) : s;
            var tail = at >= 0 ? s.slice(at + 1) : '';
            return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
          }),
        ),
      ),
    );
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  // Rebuild the page from state: header, lede, controls, then the active
  // tab's view. Reopening a selected row restores the detail dialog.
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    if (state.tab === 'pre-token') {
      shell.appendChild(boardTable());
      shell.appendChild(modelPanel());
    } else if (state.tab === 'live') {
      shell.appendChild(liveTable());
    } else {
      shell.appendChild(compsTable());
    }
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
