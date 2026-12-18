# Referral fee dashboard

Tracks the referral fee % we charge each merchant. One Cloudflare Worker (`referral-dashboard`) behind a team passcode.

- **Company name, site, connected sites**: read live from site-forge's portfolio dashboard D1 database
  (`portfolio-dashboard`, binding `SRC`). This worker only runs `SELECT` on it. Edit those fields in the
  portfolio dashboard, not here.
- **Referral %**: typed in by the team, saved on its own about half a second after typing stops (and on blur or
  Enter). Stored in this dashboard's own D1 database (`referral-dashboard`, binding `DB`, table `fees`, keyed by the
  portfolio row id). Values are 0 to 100 with up to 2 decimals; clearing the box clears the fee. No edit locking:
  the last save wins, and the page refreshes from the server every 30 seconds when no one is typing.
- **Passcode**: Worker variable `REFERRAL_PASSCODE`. The unlock cookie is an HMAC of the passcode, so changing the
  passcode signs everyone out.

## Deploy

Needs a session whose network can reach `api.cloudflare.com` with the Cloudflare token (the `site-forge` cloud
environment has it; the Default one does not).

```sh
cd referral-dashboard
npx wrangler deploy                      # keep_vars is on, so the passcode survives redeploys
npx wrangler secret put REFERRAL_PASSCODE   # first deploy only, or to change it
```

## Test locally

```sh
npx wrangler d1 execute portfolio-dashboard --local --command "CREATE TABLE rows (id TEXT PRIMARY KEY, o INTEGER, m TEXT, c TEXT, d TEXT, cs TEXT, s TEXT)"
echo 'REFERRAL_PASSCODE=test123' > .dev.vars
npx wrangler dev --local
```
