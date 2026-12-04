import { plaid, RECONNECT_CODES } from './plaid.js';
import { categorize, countsInFromMemo } from './categories.js';
import { all, first, batchChunks, nowIso } from './db.js';
import { cleanName, wireName } from './names.js';

async function saveAccounts(env, itemId, accounts) {
  const db = env.DB;
  const stmts = accounts.map((a) => db.prepare(
    `INSERT INTO accounts (account_id, item_id, name, official_name, mask, type, subtype, current, available, credit_limit, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(account_id) DO UPDATE SET name=excluded.name, official_name=excluded.official_name, mask=excluded.mask,
       type=excluded.type, subtype=excluded.subtype, current=excluded.current, available=excluded.available,
       credit_limit=excluded.credit_limit, updated_at=excluded.updated_at`,
  ).bind(a.account_id, itemId, a.name, a.official_name ?? null, a.mask ?? null, a.type, a.subtype ?? null,
    a.balances.current ?? null, a.balances.available ?? null, a.balances.limit ?? null, nowIso()));
  await batchChunks(db, stmts);
}

async function saveHoldings(env, item) {
  const db = env.DB;
  const h = await plaid(env, '/investments/holdings/get', { access_token: item.access_token });
  await saveAccounts(env, item.item_id, h.accounts);
  const secs = Object.fromEntries(h.securities.map((s) => [s.security_id, s]));
  const ids = h.accounts.map((a) => a.account_id);
  const stmts = ids.map((id) => db.prepare('DELETE FROM holdings WHERE account_id=?').bind(id));
  for (const x of h.holdings) {
    const s = secs[x.security_id] || {};
    stmts.push(db.prepare('INSERT OR REPLACE INTO holdings (account_id, security_id, symbol, name, quantity, value) VALUES (?,?,?,?,?,?)')
      .bind(x.account_id, x.security_id, s.ticker_symbol || null, s.name || null, x.quantity ?? null, x.institution_value ?? null));
  }
  await batchChunks(db, stmts);
  await saveInvestmentHistory(env, item, h.securities);
}

/**
 * Buys, sells, deposits and dividends (Plaid keeps up to 24 months). The first sync takes all of it,
 * later ones the last 60 days. Some brokerages, Fidelity included, send no holdings list, so the
 * Investments page rebuilds positions from this history.
 */
async function saveInvestmentHistory(env, item, holdingSecurities = []) {
  const db = env.DB;
  const have = await first(db, 'SELECT COUNT(*) AS n FROM inv_transactions WHERE item_id=?', item.item_id);
  const days = have?.n ? 60 : 730;
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const txs = [];
  const secs = new Map(holdingSecurities.map((s) => [s.security_id, s]));
  for (let offset = 0; offset < 5000;) {
    const r = await plaid(env, '/investments/transactions/get', { access_token: item.access_token, start_date: start, end_date: end, options: { count: 500, offset } });
    for (const s of r.securities) secs.set(s.security_id, s);
    txs.push(...r.investment_transactions);
    offset += r.investment_transactions.length;
    if (!r.investment_transactions.length || offset >= r.total_investment_transactions) break;
  }
  const stmts = [...secs.values()].map((s) => db.prepare(
    `INSERT INTO securities (security_id, ticker, name, type, close_price, close_price_as_of, is_cash)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(security_id) DO UPDATE SET ticker=excluded.ticker, name=excluded.name, type=excluded.type,
       close_price=COALESCE(excluded.close_price, securities.close_price), close_price_as_of=COALESCE(excluded.close_price_as_of, securities.close_price_as_of), is_cash=excluded.is_cash`,
  ).bind(s.security_id, s.ticker_symbol || null, s.name || null, s.type || null, s.close_price ?? null, s.close_price_as_of || null,
    s.is_cash_equivalent || s.type === 'cash' ? 1 : 0));
  for (const t of txs) {
    stmts.push(db.prepare(
      `INSERT OR REPLACE INTO inv_transactions (id, item_id, account_id, security_id, date, name, type, subtype, amount, quantity, price)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(t.investment_transaction_id, item.item_id, t.account_id, t.security_id || null, t.date, t.name, t.type, t.subtype || null,
      t.amount ?? 0, t.quantity ?? 0, t.price ?? null));
  }
  await batchChunks(db, stmts);
}

function txRow(t, itemId, rules, stamp) {
  const cp = (t.counterparties || []).find((c) => c.type === 'merchant') || (t.counterparties || [])[0] || {};
  // a wire names the person on the other end better than anything Plaid fills in
  const merchant = wireName(t.name) || t.merchant_name || cp.name || cleanName(t.name);
  const logo = t.logo_url || cp.logo_url || null;
  const pfc = t.personal_finance_category || {};
  return [
    t.transaction_id, t.account_id, itemId, t.date, t.name, merchant, t.amount,
    categorize({ ...t, merchant }, rules), pfc.primary || null, pfc.detailed || null, t.pending ? 1 : 0,
    t.pending_transaction_id || null, logo, countsInFromMemo(t.name, t.date), stamp,
  ];
}

/**
 * Sync one item. Pulls up to maxPages pages of /transactions/sync (500 each) so a single
 * Worker invocation stays small; call again while `hasMore` is true.
 * Returns the newly added transactions (only when the item had synced before, so the
 * first history import never triggers alerts).
 */
export async function syncItem(env, item, { maxPages = 3 } = {}) {
  const db = env.DB;
  const stamp = nowIso();
  try {
    if (item.kind === 'investments') {
      await saveHoldings(env, item);
      await db.prepare("UPDATE items SET status='ok', last_error=NULL, last_sync=? WHERE item_id=?").bind(stamp, item.item_id).run();
      return { added: [], hasMore: false };
    }

    const rules = await all(db, 'SELECT pattern, category FROM rules');
    const firstSync = !item.cursor;
    let cursor = item.cursor || undefined;
    let hasMore = true;
    let pages = 0;
    const added = [];
    const modified = [];
    const removed = [];
    let accounts = null;

    while (hasMore && pages < maxPages) {
      const r = await plaid(env, '/transactions/sync', { access_token: item.access_token, cursor, count: 500 });
      added.push(...r.added);
      modified.push(...r.modified);
      removed.push(...r.removed);
      accounts = r.accounts && r.accounts.length ? r.accounts : accounts;
      hasMore = r.has_more;
      cursor = r.next_cursor;
      pages++;
    }

    if (accounts) await saveAccounts(env, item.item_id, accounts);
    else await saveAccounts(env, item.item_id, (await plaid(env, '/accounts/get', { access_token: item.access_token })).accounts);

    // budget_date: a month you picked (or one read from the note earlier) is kept
    const upsert = `INSERT INTO transactions (id, account_id, item_id, date, name, merchant, amount, category, plaid_category, plaid_detailed, pending, pending_id, logo, budget_date, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET date=excluded.date, name=excluded.name, merchant=excluded.merchant, amount=excluded.amount,
        plaid_category=excluded.plaid_category, plaid_detailed=excluded.plaid_detailed, pending=excluded.pending, logo=excluded.logo,
        budget_date = COALESCE(transactions.budget_date, excluded.budget_date),
        category = CASE WHEN transactions.user_category=1 THEN transactions.category ELSE excluded.category END`;
    const stmts = [...added, ...modified].map((t) => db.prepare(upsert).bind(...txRow(t, item.item_id, rules, stamp)));
    // A posted transaction replacing a pending one keeps the category you picked for the pending one.
    for (const t of added) {
      if (!t.pending_transaction_id) continue;
      stmts.push(db.prepare(
        `UPDATE transactions SET category=(SELECT category FROM transactions WHERE id=?1), user_category=1
         WHERE id=?2 AND EXISTS (SELECT 1 FROM transactions WHERE id=?1 AND user_category=1)`,
      ).bind(t.pending_transaction_id, t.transaction_id));
    }
    // ...and the month you picked for it to count in
    for (const t of added) {
      if (!t.pending_transaction_id) continue;
      stmts.push(db.prepare(
        `UPDATE transactions SET budget_date=(SELECT budget_date FROM transactions WHERE id=?1)
         WHERE id=?2 AND EXISTS (SELECT 1 FROM transactions WHERE id=?1 AND budget_date IS NOT NULL)`,
      ).bind(t.pending_transaction_id, t.transaction_id));
    }
    for (const r of removed) stmts.push(db.prepare('DELETE FROM transactions WHERE id=?').bind(r.transaction_id));
    stmts.push(db.prepare("UPDATE items SET cursor=?, status='ok', last_error=NULL, last_sync=? WHERE item_id=?").bind(cursor, stamp, item.item_id));
    await batchChunks(db, stmts);

    return { added: firstSync ? [] : added, hasMore, count: added.length };
  } catch (err) {
    const status = RECONNECT_CODES.has(err.code) ? 'reconnect' : 'error';
    await db.prepare('UPDATE items SET status=?, last_error=? WHERE item_id=?').bind(status, String(err.message).slice(0, 300), item.item_id).run();
    return { added: [], hasMore: false, error: err.message };
  }
}

export async function syncAll(env, opts) {
  const items = await all(env.DB, 'SELECT * FROM items');
  const added = [];
  const errors = [];
  for (const item of items) {
    const r = await syncItem(env, item, opts);
    added.push(...r.added);
    if (r.error) errors.push(`${item.institution}: ${r.error}`);
  }
  return { added, errors };
}

export async function getItem(env, itemId) {
  return first(env.DB, 'SELECT * FROM items WHERE item_id=?', itemId);
}
