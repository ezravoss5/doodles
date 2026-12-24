# Processing admin (referral fee dashboard)

Tracks the referral fee % we charge each merchant. Live: https://referral-dashboard.nameless2080.workers.dev One Cloudflare Worker (`referral-dashboard`) behind a team passcode.

- **Company name, site, connected sites**: read live from site-forge's portfolio dashboard D1 database
  (`portfolio-dashboard`, binding `SRC`). This worker only runs `SELECT` on it. Edit those fields in the
  portfolio dashboard, not here. Only merchants with at least one connected site are shown.
- **Referral %**: typed in by the team, saved on its own about half a second after typing stops (and on blur or
  Enter). Stored in this dashboard's own D1 database (`referral-dashboard`, binding `DB`, table `fees`, keyed by the
  portfolio row id). Values are 0 to 100 with up to 2 decimals; clearing the box clears the fee. Edits from two people: the last save wins, and the page refreshes from the server every 30 seconds when no one is typing.
- **Referrer**: a free-text name per merchant, typed in by the team, autosaved the same way (column `fees.referrer`, max 120 characters).
- **Processing fee %**: Standard and Other, typed in and autosaved (`fees.proc_std`, `fees.proc_other`). The page adds them into a Processing total, and adds referral % on top for the far-right Total fee %. Totals are computed in the browser, not stored.
- **Edit lock**: the page opens view-only. "Unlock editing" asks for `EDIT_PASSCODE` (or the view passcode if that secret is not set) and sets a 12-hour `re` cookie; `PUT /api/fees/*` returns 403 without it.
- **Passcode**: Worker variable `REFERRAL_PASSCODE`. The unlock cookie is an HMAC of the passcode, so changing the
  passcode signs everyone out.

## Deploy

Run from the Default cloud environment: it allows `api.cloudflare.com` and injects the Cloudflare token, so pass
a dummy token (look the account id up with `curl https://api.cloudflare.com/client/v4/accounts`).

```sh
cd referral-dashboard
CLOUDFLARE_API_TOKEN=dummy CLOUDFLARE_ACCOUNT_ID=<id> npx wrangler deploy   # keep_vars is on, so the passcode survives redeploys
npx wrangler secret put REFERRAL_PASSCODE   # first deploy only, or to change it
```

## Test locally

```sh
npx wrangler d1 execute portfolio-dashboard --local --command "CREATE TABLE rows (id TEXT PRIMARY KEY, o INTEGER, m TEXT, c TEXT, d TEXT, cs TEXT, s TEXT)"
echo 'REFERRAL_PASSCODE=test123' > .dev.vars
npx wrangler dev --local
```
