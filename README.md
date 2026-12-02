# Margin

A free personal spending and budgeting app, similar to Rocket Money. It syncs your cards and accounts through Plaid, tracks spending by category against monthly budgets, finds subscriptions and bills, and emails you alerts and summaries. You open it on your iPhone as a home-screen app.

Everything runs on free tiers:

| Piece | Service | Free tier |
|---|---|---|
| Bank data | Plaid Trial plan | 10 connections (you use 3) |
| App, database, scheduled sync | Cloudflare Workers + D1 | 100k requests/day, 5 GB database |
| Email | Resend | 3,000 emails/month |

## What it does

- **Overview:** spending this month vs. last month by the same day, budget progress per category, top merchants, subscriptions total, net worth.
- **Activity:** every transaction, searchable. Tap one to change its category, optionally for every purchase from that merchant (saved as a rule).
- **Budgets:** monthly limit per category, with your 3-month average shown as a guide.
- **Accounts:** balances, Fidelity holdings, connection status, a reconnect button, alert settings.
- **Email:** at 80% and 100% of a budget, for large charges (default over $200), a Monday weekly summary, and an optional daily digest.
- **Sync:** every 2 hours on the server, whenever you open the app and the data is over 30 minutes old, or with the Sync button.

## How it's built

```
public/          iPhone web app (plain HTML/CSS/JS, installable to the home screen)
src/index.js     API routes + cron entry point (Cloudflare Worker)
src/sync.js      Plaid /transactions/sync and investments holdings -> D1
src/insights.js  overview math, category averages, recurring-charge detection
src/email.js     budget / large-charge alerts, daily & weekly summaries (Resend)
src/categories.js  Plaid category -> app category mapping, subscription keywords
scripts/         import_items.py (reuse existing Plaid connections), wrangler.ps1
plaid-test/      the original card-link test (local only)
```

Amounts follow Plaid: **positive means money out** and negative means money in (refunds, payments, income). Spending leaves out the `Income` and `Transfer` categories, so card payments from BofA to Amex and transfers to Fidelity are not double counted.

## Tools

Nothing is installed system-wide. [uv](https://docs.astral.sh/uv/) provides Python, and uv's `nodejs-wheel` package provides Node.js for Cloudflare's `wrangler`.

```powershell
.\dev.ps1                       # run locally at http://127.0.0.1:8787
.\scripts\wrangler.ps1 <args>   # any wrangler command
```

## Run locally

1. Copy `.dev.vars.example` to `.dev.vars` and fill it in. It's gitignored.
2. Run `.\dev.ps1`.
3. Import your existing Plaid connections. This uses no new Plaid slots:
   ```powershell
   uv run scripts/import_items.py http://127.0.0.1:8787
   ```
4. Open http://127.0.0.1:8787 and sign in with `APP_PASSWORD`.

## Deploy (free, always on)

1. Create a free account at https://dash.cloudflare.com/sign-up.
2. Log in and create the database:
   ```powershell
   .\scripts\wrangler.ps1 login
   .\scripts\wrangler.ps1 d1 create budget
   ```
   Paste the printed `database_id` into `wrangler.toml`.
3. Set the secrets. Each command prompts you to paste the value:
   ```powershell
   .\scripts\wrangler.ps1 secret put PLAID_CLIENT_ID
   .\scripts\wrangler.ps1 secret put PLAID_SECRET
   .\scripts\wrangler.ps1 secret put APP_PASSWORD
   ```
4. Deploy:
   ```powershell
   .\scripts\wrangler.ps1 deploy
   ```
   It prints your URL, for example `https://margin.<your-subdomain>.workers.dev`.
5. Import your Plaid connections into the deployed app:
   ```powershell
   uv run scripts/import_items.py https://margin.<your-subdomain>.workers.dev
   ```

### Email alerts

Alerts go to the `ALERT_EMAIL` address in `wrangler.toml` (you@example.com). To change it, edit that line and deploy again.

1. Sign up at https://resend.com with that same address, then create an API key.
2. Set the key:
   ```powershell
   .\scripts\wrangler.ps1 secret put RESEND_API_KEY
   ```
3. In the app, go to **Settings**, then **Send test**.

Without your own domain, Resend only delivers to the address you signed up with. That's fine for personal alerts.

### On your iPhone

Open your workers.dev URL in **Safari**, tap **Share**, then **Add to Home Screen**. Sign in once and the password is remembered on that device.

## Plaid notes

- The Trial plan allows **10 connections in total, and deleting one does not free a slot**. Don't unlink and relink for no reason. If a bank asks you to log in again, use **Reconnect** on the Accounts tab: that fixes the existing connection without using a new slot.
- Adding a new bank from the iPhone home-screen app may fail, because big banks open a login popup. Add new accounts from a computer browser.
- Fidelity provides balances and holdings. If holdings are empty, the account may hold only cash, or Fidelity hasn't sent positions yet.

## Security

- Plaid access tokens are stored only in your D1 database and are never sent to the browser.
- The app is protected by `APP_PASSWORD`. Use a long random one. For extra protection, put the app behind Cloudflare Access (free for up to 50 users). That adds an email login screen in front of it.
- `plaid-test/config.json`, `plaid-test/items.json` and `.dev.vars` hold secrets and are gitignored. Never commit them.
