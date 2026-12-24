# Share reply-back — screenshots and verification

Captured with a 390px mobile Chromium viewport and a disposable local SQL database. The preview PNGs are the actual 1200 × 630 Open Graph responses fetched using a WhatsApp user agent, not screenshots from the WhatsApp app.

| Screen | Screenshot |
| --- | --- |
| I'll watch it (named sender) | [01](01-will-watch.jpg) |
| Seen it | [02](02-seen.jpg) |
| Not for me | [03](03-not-for-me.jpg) |
| Unnamed sender / manual title | [04](04-unnamed.jpg) |
| Catalogue title preview | [05](05-known-preview.png) |
| Manual title preview, without artwork | [06](06-custom-preview.png) |

No new migration. After saving a reply on `/share/<uuid>`, the friend can open the prebuilt WhatsApp message and choose a chat; no phone number or sender identity is inferred. The optional tap counts as the existing `share_send` event with method `whatsapp`. The OG metadata and image contain only title, rating and brand/catalogue artwork, not the sender name or take. Missing or unavailable RPC responses fall back to the generic metadata; the client keeps its existing retry behaviour.

## Reproduce locally

```sh
npm run lint
npm run typecheck
npm test
npm install --prefix /tmp/dekho-analytics-sql @electric-sql/pglite
npm install --prefix /tmp/dekho-share-test playwright
# Install Chromium for Playwright if not already installed.
VERCEL_ENV=production NEXT_PUBLIC_SITE_URL=https://watch-reply.invalid \
  NEXT_PUBLIC_SUPABASE_URL=https://127.0.0.1:3932 \
  NEXT_PUBLIC_SUPABASE_ANON_KEY=test-public-key npm run build
ANALYTICS_SQL_TOOLS_DIR=/tmp/dekho-analytics-sql \
  POLL_SHARE_TOOLS_DIR=/tmp/dekho-share-test \
  node scripts/verify-watch-reply-back-browser.mjs
```

The browser test requires openssl and uses a temporary local HTTPS RPC fixture running the real existing migrations in PGlite. It checks WhatsApp's crawler HTML, noindex, exact message and URL encoding for every reply, named/unnamed states, persistence after reload, one analytics event per tap and the sender's unchanged totals. No production data, no actual message delivery.
