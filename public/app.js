// ---------- helpers ----------
const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, cents = true) => (n < 0 ? '−' : '') + '$' + Math.abs(n || 0).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
const monthName = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const dayLabel = (d) => {
  const today = new Date(); const t = today.toLocaleDateString('en-CA');
  const y = new Date(today - 864e5).toLocaleDateString('en-CA');
  if (d === t) return 'Today';
  if (d === y) return 'Yesterday';
  return new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
};
const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), 2600);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { Authorization: `Bearer ${store.get('pw') || ''}`, 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) { store.set('pw', null); renderLogin(); throw new Error('Wrong password'); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function logo(t) {
  if (t.logo) return `<div class="logo"><img src="${esc(t.logo)}" alt="" loading="lazy"></div>`;
  return `<div class="logo">${esc((t.merchant || t.name || '?').trim()[0] || '?').toUpperCase()}</div>`;
}

const state = { month: null, cat: null, q: '' };

// ---------- sheet ----------
function openSheet(html) {
  const s = document.getElementById('sheet'); const b = document.getElementById('sheet-backdrop');
  s.innerHTML = html; s.hidden = false; b.hidden = false;
  b.onclick = closeSheet;
  return s;
}
function closeSheet() { document.getElementById('sheet').hidden = true; document.getElementById('sheet-backdrop').hidden = true; }

// ---------- login ----------
function renderLogin() {
  document.getElementById('tabs').hidden = true;
  $app.innerHTML = `<div class="login"><form class="card" id="login">
    <h1 style="margin-top:0">Budget</h1>
    <div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>
    <button class="full">Open</button><p id="err" class="bad small"></p></form></div>`;
  document.getElementById('login').onsubmit = async (e) => {
    e.preventDefault();
    store.set('pw', document.getElementById('pw').value);
    try { await api('/api/settings'); location.hash = '#/'; route(); }
    catch (err) { document.getElementById('err').textContent = err.message; }
  };
}

// ---------- overview ----------
function lineChart(cur, prev, budget, days) {
  const W = 320; const H = 96;
  const max = Math.max(...cur, ...prev, budget || 0, 1);
  const x = (i) => (i / Math.max(days - 1, 1)) * W;
  const y = (v) => H - (v / max) * H;
  const path = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const budgetLine = budget ? `<line x1="0" x2="${W}" y1="${y(budget)}" y2="${y(budget)}" stroke="var(--mute)" stroke-dasharray="3 4" stroke-width="1"/>` : '';
  const last = cur.length - 1;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Cumulative spending this month versus last month">
    ${budgetLine}
    <path d="${path(prev)}" fill="none" stroke="var(--prev)" stroke-width="2" vector-effect="non-scaling-stroke"/>
    <path d="${path(cur)}" fill="none" stroke="var(--accent)" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    ${last >= 0 ? `<circle cx="${x(last)}" cy="${y(cur[last])}" r="3.5" fill="var(--accent)"/>` : ''}
  </svg>`;
}

function budgetRow(c, ov) {
  const pct = c.limit ? c.spent / c.limit : 0;
  const cls = pct >= 1 ? 'bad' : pct >= 0.85 ? 'warn' : '';
  const pace = ov.isCurrent && c.limit ? Math.min(ov.dayNum / ov.daysInMonth, 1) * 100 : null;
  const right = c.limit
    ? `<span class="num">${fmt(c.spent, false)}</span> <span class="muted small num">/ ${fmt(c.limit, false)}</span>`
    : `<span class="num">${fmt(c.spent, false)}</span>`;
  return `<a href="#/activity?cat=${encodeURIComponent(c.category)}&month=${ov.month}">
    <div class="row"><div class="grow">${esc(c.category)}${pct >= 1 ? '<span class="pill bad">over</span>' : ''}</div><div>${right}</div></div>
    ${c.limit ? `<div class="bar ${cls}"><span style="width:${Math.min(pct, 1) * 100}%"></span>${pace != null ? `<i class="pace" style="left:${pace}%"></i>` : ''}</div>
    <div class="small muted" style="margin-top:4px">${pct >= 1 ? `${fmt(c.spent - c.limit, false)} over` : `${fmt(c.limit - c.spent, false)} left`}</div>` : ''}
  </a>`;
}

async function renderOverview() {
  const month = state.month;
  const [ov, rec] = await Promise.all([api(`/api/overview${month ? `?month=${month}` : ''}`), api('/api/recurring')]);
  state.month = ov.month;
  const diff = ov.spent - ov.prevSpentToDate;
  const broken = ov.items.filter((i) => i.status !== 'ok');
  const budgeted = ov.categories.filter((c) => c.limit);
  const unbudgeted = ov.categories.filter((c) => !c.limit && c.spent > 0);

  $app.innerHTML = `
    <div class="month"><h1>${esc(monthName(ov.month))}</h1>
      <div class="arrows"><button data-m="-1" aria-label="Previous month">‹</button><button data-m="1" aria-label="Next month" ${ov.isCurrent ? 'disabled' : ''}>›</button></div></div>

    ${broken.map((i) => `<div class="card"><div class="row"><div class="grow"><b>${esc(i.institution)}</b> needs attention<div class="small muted">${esc(i.last_error || i.status)}</div></div><a class="btn" href="#/accounts">Fix</a></div></div>`).join('')}

    <div class="card hero">
      <div class="label">Spent${ov.isCurrent ? ' so far' : ''}</div>
      <div class="big num">${fmt(ov.spent)}</div>
      <div class="sub">${ov.totalBudget ? `of ${fmt(ov.totalBudget, false)} budget · ` : ''}<span class="${diff > 0 ? 'bad' : 'good'}">${fmt(Math.abs(diff), false)} ${diff > 0 ? 'more' : 'less'}</span> than last month${ov.isCurrent ? ' by this day' : ''}</div>
      <div class="chart">${lineChart(ov.cumulative, ov.prevCumulative, ov.totalBudget, ov.daysInMonth)}
        <div class="legend"><span><i style="background:var(--accent)"></i>This month</span><span><i style="background:var(--prev)"></i>Last month</span>${ov.totalBudget ? '<span><i style="background:var(--mute)"></i>Budget</span>' : ''}</div></div>
    </div>

    <h2>Budgets</h2>
    ${budgeted.length ? `<div class="card flush list">${budgeted.map((c) => budgetRow(c, ov)).join('')}</div>`
      : `<div class="card"><div class="row"><div class="grow small">No budgets yet. Set monthly limits and get alerts at 80% and 100%.</div><a class="btn" href="#/budgets">Set up</a></div></div>`}
    ${unbudgeted.length ? `<h2>Other spending</h2><div class="card flush list">${unbudgeted.map((c) => budgetRow(c, ov)).join('')}</div>` : ''}

    ${ov.topMerchants.length ? `<h2>Top merchants</h2><div class="card flush list">${ov.topMerchants.map((m) => `
      <a href="#/activity?merchant=${encodeURIComponent(m.merchant)}"><div class="row">${logo(m)}<div class="grow ellipsis">${esc(m.merchant)}<div class="small muted">${m.n} purchase${m.n > 1 ? 's' : ''}</div></div><div class="amount num">${fmt(m.spent)}</div></div></a>`).join('')}</div>` : ''}

    <h2>Subscriptions & bills</h2>
    <div class="card flush list">
      <a href="#/recurring"><div class="row"><div class="grow">${rec.items.length} recurring charges<div class="small muted">detected from your history</div></div><div class="amount num">${fmt(rec.monthlyTotal, false)}<span class="muted small">/mo</span></div></div></a>
    </div>

    <h2>Net worth</h2>
    <div class="card flush list">
      <a href="#/accounts"><div class="row"><div class="grow">Net worth<div class="small muted">${fmt(ov.netWorth.assets, false)} assets · ${fmt(ov.netWorth.liabilities, false)} owed</div></div><div class="amount num">${fmt(ov.netWorth.total, false)}</div></div></a>
    </div>
    <p class="small muted" style="text-align:center">Synced ${esc(ago(ov.lastSync))} · <button class="ghost small" id="sync">Sync now</button></p>`;

  $app.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { state.month = shiftMonth(ov.month, Number(b.dataset.m)); renderOverview(); }));
  document.getElementById('sync').onclick = syncNow;
}

async function syncNow() {
  toast('Syncing…');
  try {
    const r = await api('/api/sync', { method: 'POST' });
    toast(r.errors.length ? `Synced with problems: ${r.errors[0]}` : `Synced · ${r.added} new`);
    route();
  } catch (e) { toast(e.message); }
}

// ---------- recurring ----------
async function renderRecurring() {
  const rec = await api('/api/recurring');
  $app.innerHTML = `<p><a class="ghost" href="#/" style="color:var(--accent);text-decoration:none">‹ Overview</a></p>
    <h1>Subscriptions & bills</h1>
    <div class="card hero"><div class="label">About</div><div class="big num">${fmt(rec.monthlyTotal)}<span class="muted" style="font-size:18px"> /mo</span></div>
    <div class="sub">${fmt(rec.monthlyTotal * 12, false)} a year across ${rec.items.length} charges</div></div>
    ${rec.items.length ? `<div class="card flush list">${rec.items.map((r) => `
      <a href="#/activity?merchant=${encodeURIComponent(r.merchant)}"><div class="row">${logo(r)}<div class="grow ellipsis">${esc(r.merchant)}
        <div class="small muted">${esc(r.cadence)}${r.variable ? ', amount varies' : ''} · next ~${esc(new Date(r.nextDate + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</div></div>
        <div class="amount num">${r.variable ? '~' : ''}${fmt(r.amount)}</div></div></a>`).join('')}</div>` : '<div class="card empty">Nothing recurring found yet.</div>'}`;
}

// ---------- activity ----------
async function renderActivity(params) {
  if (params.has('cat')) state.cat = params.get('cat') || null;
  if (params.has('month')) state.month = params.get('month');
  const merchant = params.get('merchant');
  const { categories } = await api('/api/budgets');
  const all = [...categories, 'Income', 'Transfer'];

  $app.innerHTML = `
    <h1>${merchant ? esc(merchant) : 'Activity'}</h1>
    <div class="field"><input id="q" type="search" placeholder="Search merchants" value="${esc(state.q)}"></div>
    ${merchant ? '' : `<div class="chips">
      <button class="chip ${state.cat ? '' : 'on'}" data-cat="">All</button>
      ${all.map((c) => `<button class="chip ${state.cat === c ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>`}
    <div id="list"></div><div id="more"></div>`;

  let offset = 0;
  const load = async (reset) => {
    if (reset) { offset = 0; document.getElementById('list').innerHTML = ''; }
    const qs = new URLSearchParams({ limit: 60, offset });
    if (merchant) qs.set('merchant', merchant);
    else {
      if (state.cat) qs.set('category', state.cat);
      if (state.q) qs.set('q', state.q);
      if (state.cat && state.month) qs.set('month', state.month);
    }
    const { rows, hasMore } = await api(`/api/transactions?${qs}`);
    offset += rows.length;
    const list = document.getElementById('list');
    if (!rows.length && reset) list.innerHTML = '<div class="card empty">No transactions.</div>';
    let lastDate = list.dataset.last || '';
    let html = '';
    let group = [];
    const flush = () => { if (group.length) html += `<div class="card flush list">${group.join('')}</div>`; group = []; };
    for (const t of rows) {
      if (t.date !== lastDate) { flush(); html += `<div class="date-head">${esc(dayLabel(t.date))}</div>`; lastDate = t.date; }
      group.push(`<button class="rowbtn" data-id="${esc(t.id)}"><div class="row">${logo(t)}
        <div class="grow ellipsis">${esc(t.merchant || t.name)}${t.pending ? '<span class="pill">pending</span>' : ''}
          <div class="small muted ellipsis">${esc(t.category)} · ${esc(t.account)} ····${esc(t.mask)}</div></div>
        <div class="amount num ${t.amount < 0 ? 'credit' : ''}">${t.amount < 0 ? '+' : ''}${fmt(Math.abs(t.amount))}</div></div></button>`);
      list._rows = { ...(list._rows || {}), [t.id]: t };
    }
    flush();
    list.dataset.last = lastDate;
    list.insertAdjacentHTML('beforeend', html);
    document.getElementById('more').innerHTML = hasMore ? '<button class="secondary full" id="loadmore">Load more</button>' : '';
    if (hasMore) document.getElementById('loadmore').onclick = () => load(false);
  };

  document.getElementById('list').onclick = (e) => {
    const b = e.target.closest('[data-id]');
    if (b) editTx(document.getElementById('list')._rows[b.dataset.id], all, () => load(true));
  };
  $app.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => { state.cat = b.dataset.cat || null; state.month = null; renderActivity(new URLSearchParams()); }));
  let timer;
  document.getElementById('q').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value.trim(); load(true); }, 250); };
  await load(true);
}

function editTx(t, cats, done) {
  let chosen = t.category;
  const s = openSheet(`
    <div class="row">${logo(t)}<div class="grow"><b>${esc(t.merchant || t.name)}</b><div class="small muted">${esc(dayLabel(t.date))} · ${esc(t.account)} ····${esc(t.mask)}</div></div>
      <div class="amount num">${fmt(t.amount)}</div></div>
    ${t.name !== t.merchant ? `<p class="small muted">${esc(t.name)}</p>` : ''}
    <div class="cat-grid">${cats.map((c) => `<button data-c="${esc(c)}" class="${c === t.category ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>
    <label class="row" style="margin:12px 0"><span class="grow">Always use this for ${esc(t.merchant || t.name)}</span>
      <span class="switch"><input type="checkbox" id="always" checked><span></span></span></label>
    <button class="full" id="save">Save</button>`);
  s.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => {
    chosen = b.dataset.c; s.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  s.querySelector('#save').onclick = async () => {
    try {
      const r = await api(`/api/transactions/${encodeURIComponent(t.id)}`, { method: 'PATCH', body: { category: chosen, applyToMerchant: s.querySelector('#always').checked } });
      closeSheet(); toast(r.updated > 1 ? `Updated ${r.updated} transactions` : 'Saved'); done();
    } catch (e) { toast(e.message); }
  };
}

// ---------- budgets ----------
async function renderBudgets() {
  const { categories, budgets, averages } = await api('/api/budgets');
  const total = () => [...$app.querySelectorAll('input[data-b]')].reduce((s, i) => s + (Number(i.value) || 0), 0);
  $app.innerHTML = `<h1>Budgets</h1>
    <p class="small muted">Monthly limits. You'll get an email at 80% and when you go over. "avg" is your average over the last 3 months.</p>
    <div class="card flush list">${categories.map((c) => `
      <div class="row"><div class="grow">${esc(c)}<div class="small muted num">${averages[c] ? `avg ${fmt(averages[c], false)}` : 'no recent spending'}</div></div>
      <input class="budget-input num" data-b="${esc(c)}" inputmode="decimal" placeholder="—" value="${budgets[c] ?? ''}"></div>`).join('')}</div>
    <div class="card row"><div class="grow">Total</div><div class="amount num" id="total">${fmt(total(), false)}</div></div>
    <button class="secondary full" id="suggest" style="margin-bottom:8px">Fill empty ones from averages</button>
    <button class="full" id="save">Save budgets</button>`;
  const totalEl = document.getElementById('total');
  $app.querySelectorAll('input[data-b]').forEach((i) => (i.oninput = () => (totalEl.textContent = fmt(total(), false))));
  totalEl.textContent = fmt(total(), false);
  document.getElementById('suggest').onclick = () => {
    $app.querySelectorAll('input[data-b]').forEach((i) => { if (!i.value && averages[i.dataset.b] >= 10) i.value = Math.ceil(averages[i.dataset.b] / 10) * 10; });
    totalEl.textContent = fmt(total(), false);
  };
  document.getElementById('save').onclick = async () => {
    const body = {};
    $app.querySelectorAll('input[data-b]').forEach((i) => (body[i.dataset.b] = i.value ? Number(i.value) : 0));
    try { await api('/api/budgets', { method: 'PUT', body }); toast('Budgets saved'); } catch (e) { toast(e.message); }
  };
}

// ---------- accounts & settings ----------
let plaidLoaded;
function loadPlaid() {
  return (plaidLoaded ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
    s.onload = res; s.onerror = () => rej(new Error('Could not load Plaid'));
    document.head.appendChild(s);
  }));
}

async function openLink({ kind, item_id }) {
  try {
    await loadPlaid();
    const { link_token } = await api('/api/link-token', { method: 'POST', body: { kind, item_id } });
    window.Plaid.create({
      token: link_token,
      onSuccess: async (public_token, meta) => {
        if (item_id) { await api(`/api/items/${item_id}/fixed`, { method: 'POST' }); toast('Connection fixed'); }
        else {
          const r = await api('/api/exchange', { method: 'POST', body: { public_token, institution: meta.institution?.name || 'Bank', kind } });
          await importHistory(r.item_id);
        }
        route();
      },
      onExit: (err) => err && toast(err.display_message || err.error_message || 'Plaid closed'),
    }).open();
  } catch (e) { toast(e.message); }
}

async function importHistory(itemId) {
  for (let i = 0; i < 40; i++) {
    const r = await api(`/api/items/${itemId}/sync`, { method: 'POST' });
    toast(`Importing history… ${r.total} transactions`);
    if (r.error) { toast(r.error); return; }
    if (!r.hasMore) break;
  }
  toast('Import finished');
}

async function renderAccounts() {
  const [{ items, accounts, holdings, netWorth }, { settings, email, plaidEnv }, rules] =
    await Promise.all([api('/api/accounts'), api('/api/settings'), api('/api/rules')]);
  const byItem = (id) => accounts.filter((a) => a.item_id === id);
  const bal = (a) => (a.type === 'credit' || a.type === 'loan') ? -Math.abs(a.current || 0) : (a.current || 0);
  const toggle = (key, label, sub) => `<label class="row"><div class="grow">${label}${sub ? `<div class="small muted">${sub}</div>` : ''}</div>
    <span class="switch"><input type="checkbox" data-set="${key}" ${settings[key] === '1' ? 'checked' : ''}><span></span></span></label>`;

  $app.innerHTML = `<h1>Accounts</h1>
    <div class="card hero"><div class="label">Net worth</div><div class="big num">${fmt(netWorth.total, false)}</div>
      <div class="sub">${fmt(netWorth.assets, false)} assets · ${fmt(netWorth.liabilities, false)} owed</div></div>

    ${items.map((it) => `
      <h2>${esc(it.institution)}</h2>
      <div class="card flush list">
        ${it.status !== 'ok' ? `<div class="row"><div class="grow bad small">${esc(it.last_error || 'Needs reconnecting')}</div><button data-fix="${esc(it.item_id)}">Reconnect</button></div>` : ''}
        ${byItem(it.item_id).map((a) => `
          <div class="row"><div class="grow ellipsis" style="${a.hidden ? 'opacity:.5' : ''}">${esc(a.name)} <span class="muted">····${esc(a.mask)}</span>
            <div class="small muted">${esc(a.subtype || a.type)}${a.credit_limit ? ` · limit ${fmt(a.credit_limit, false)}` : ''}${a.hidden ? ' · hidden' : ''}</div></div>
            <div class="amount num">${fmt(bal(a))}</div>
            <button class="ghost small" data-hide="${esc(a.account_id)}" data-hidden="${a.hidden}">${a.hidden ? 'Show' : 'Hide'}</button></div>
          ${holdings.filter((h) => h.account_id === a.account_id).slice(0, 8).map((h) => `
            <div class="row small" style="padding-left:28px"><div class="grow ellipsis muted">${esc(h.symbol || h.name)}</div><div class="num">${fmt(h.value, false)}</div></div>`).join('')}
        `).join('')}
        <div class="small muted">Synced ${esc(ago(it.last_sync))}</div>
      </div>`).join('')}

    <h2>Add an account</h2>
    <div class="card">
      <p class="small muted" style="margin-top:0">Use a computer for this. Big banks open a login popup that doesn't work from the home-screen app. Each new connection uses one of your 10 free Plaid connections.</p>
      <button class="secondary" data-link="banking">Card or bank</button>
      <button class="secondary" data-link="investments">Investments</button>
    </div>

    <h2>Alerts</h2>
    <div class="card flush list">
      ${toggle('budgetAlerts', 'Budget alerts', 'Email at 80% and 100% of a budget')}
      ${toggle('largeTxAlerts', 'Large charges', 'Email when one purchase is over the amount below')}
      <div class="row"><div class="grow">Large charge amount</div><input class="budget-input num" id="threshold" inputmode="decimal" value="${esc(settings.largeTxThreshold)}"></div>
      ${toggle('weeklySummary', 'Weekly summary', 'Monday morning')}
      ${toggle('dailyDigest', 'Daily digest', 'Every morning, yesterday\'s spending')}
      <div>${email.configured ? '<span class="good small">Email is set up.</span>' : '<span class="bad small">Email is not set up yet (see README).</span>'}
        <div style="margin-top:8px"><button class="secondary" id="test-email">Send test email</button> <button class="secondary" id="weekly-now">Send weekly summary now</button></div></div>
    </div>

    ${rules.length ? `<h2>Category rules</h2><div class="card flush list">${rules.map((r) => `
      <div class="row"><div class="grow ellipsis">${esc(r.pattern)}<div class="small muted">→ ${esc(r.category)}</div></div><button class="ghost small" data-rule="${r.id}">Remove</button></div>`).join('')}</div>` : ''}

    <h2>App</h2>
    <div class="card flush list">
      <button class="rowbtn" id="sync">Sync now</button>
      <button class="rowbtn bad" id="logout">Sign out of this device</button>
    </div>
    <p class="small muted" style="text-align:center">Plaid: ${esc(plaidEnv)}</p>`;

  $app.querySelectorAll('[data-fix]').forEach((b) => (b.onclick = () => openLink({ item_id: b.dataset.fix })));
  $app.querySelectorAll('[data-link]').forEach((b) => (b.onclick = () => openLink({ kind: b.dataset.link })));
  $app.querySelectorAll('[data-hide]').forEach((b) => (b.onclick = async () => {
    await api(`/api/accounts/${b.dataset.hide}`, { method: 'PATCH', body: { hidden: b.dataset.hidden !== '1' } }); renderAccounts();
  }));
  $app.querySelectorAll('[data-rule]').forEach((b) => (b.onclick = async () => { await api(`/api/rules/${b.dataset.rule}`, { method: 'DELETE' }); renderAccounts(); }));
  $app.querySelectorAll('[data-set]').forEach((i) => (i.onchange = async () => {
    await api('/api/settings', { method: 'PUT', body: { [i.dataset.set]: i.checked ? '1' : '0' } }); toast('Saved');
  }));
  document.getElementById('threshold').onchange = async (e) => { await api('/api/settings', { method: 'PUT', body: { largeTxThreshold: e.target.value } }); toast('Saved'); };
  document.getElementById('test-email').onclick = async () => { try { await api('/api/test-email', { method: 'POST' }); toast('Test email sent'); } catch (e) { toast(e.message); } };
  document.getElementById('weekly-now').onclick = async () => { try { await api('/api/send-summary', { method: 'POST', body: { kind: 'weekly' } }); toast('Summary sent'); } catch (e) { toast(e.message); } };
  document.getElementById('sync').onclick = syncNow;
  document.getElementById('logout').onclick = () => { store.set('pw', null); renderLogin(); };
}

// ---------- router ----------
async function route() {
  if (!store.get('pw')) return renderLogin();
  document.getElementById('tabs').hidden = false;
  closeSheet();
  const [path, query] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(query || '');
  const tab = path.startsWith('/activity') ? 'activity' : path.startsWith('/budgets') ? 'budgets' : path.startsWith('/accounts') ? 'accounts' : 'overview';
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  try {
    if (path === '/activity') await renderActivity(params);
    else if (path === '/budgets') await renderBudgets();
    else if (path === '/accounts') await renderAccounts();
    else if (path === '/recurring') await renderRecurring();
    else await renderOverview();
    window.scrollTo(0, 0);
  } catch (e) {
    if (e.message !== 'Wrong password') $app.innerHTML = `<div class="card bad">${esc(e.message)}</div>`;
  }
}

window.addEventListener('hashchange', route);
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
