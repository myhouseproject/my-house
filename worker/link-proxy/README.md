# Link reader (Cloudflare Worker)

The catalogue's **Product link** and **BIM portal** sources read one product page when the user pastes its address.
Browsers block a static web app from reading most shop pages (CORS), so this tiny Worker fetches the page and returns
its text (UTF-8, served as inert text/plain) to the app, which parses it itself (`app/src/types/library/sources/pageparse.ts`).

- `GET /page?url=…` – one page, HTML only, at most 3 MB; `GET /health` – `ok`.
- Only origins listed in `ALLOWED_ORIGINS` may call it. http(s) only, no credentials, no local/private addresses
  (checked on every redirect hop), standard ports, no cookies, a per-IP limit of 30 pages per 10 minutes.
- It does not crawl, store or cache pages beyond the browser's 5-minute private cache.

Without it the app still works: it tries the page directly and, if the shop blocks that, asks the user to paste the
page source (Ctrl+U, select all, copy) or to fill the details by hand.

## Deploy (owner's Cloudflare account, free plan)

Automatic: with the repository secrets `CLOUDFLARE_API_TOKEN` (template "Edit Cloudflare Workers") and
`CLOUDFLARE_ACCOUNT_ID`, every push to main deploys the Worker and builds the app with its address
(`.github/workflows/app.yml`, step "Deploy the link reader"). Same secrets as backend phase B0.

By hand:

```sh
cd worker/link-proxy
npx wrangler deploy
```

Then, in the app: Catalog › Add from… › Product link › Link reader (advanced) › paste the Worker address
(`https://myhouse-link-reader.<account>.workers.dev`). Or build the app with `VITE_LINK_PROXY=<address>`.
