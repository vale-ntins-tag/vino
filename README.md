# VinoBlanco

A shopping-list web app in the style of Bring!: a big product database with tiles, prices,
spend statistics and shared lists. Plain HTML/CSS/JS on GitHub Pages, synced through a small
Cloudflare Worker with KV storage. No build step, no framework.

Live: https://vale-ntins-tag.github.io/vinoblanco/

## What it does

- **Product database**: 750+ groceries with an icon tile, category and a typical German
  discount-supermarket price. Search across everything or browse by category.
- **Unknown products**: anything not in the database becomes a tile with its first letter,
  is saved as a custom product and can later be moved into the database.
- **Dark and light design**: dark by default, light optional, switched in Settings (the choice
  is stored per device); the palette lives in CSS variables in `style.css`.
- **German and English**: the whole UI and every product name switch language (DE/EN in
  Settings or the header pill); searches match both languages.
- **Lists**: multiple lists, quantities, tick items off, clean up finished items.
- **Statistics**: spend this month, average per shopping trip, six-month chart, and a
  "bought again and again" view with the average interval per product.
- **Prices**: every price is an estimate and can be overridden per product; overrides feed
  the statistics.
- **Offline**: installable web app with a service worker; the shell is cached, every change
  is written to `localStorage` first and pushed once the connection is back.
- **Sync**: name + passphrase account, data stored in Cloudflare KV, polled every 20 s.
  Last write wins per item, so two devices can edit the same list.
- **Shared lists**: every list has a 6-character code. Whoever enters the code gets the list
  in their own account and edits it with you. Each list has its own code, so one person can
  keep private lists and share others.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | app shell |
| `app.js` | state, views, sync client |
| `products.js` | product database (`[name, emoji, price, unit]` per category) |
| `i18n.js` | English product and category names |
| `style.css` | layout and tiles |
| `worker.js` | Cloudflare Worker: `/auth`, `/sync`, `/join`, `/leave`, `/delete`, `/rotate` |
| `sw.js` | service worker: offline app shell |
| `manifest.json`, `icon-192.png`, `icon-512.png`, `icon-180.png` | installable web app + icons |
| `logo.png` | the logo, transparent, used in the header and in Settings |

## Run locally

Open `index.html` in a browser, or `python3 -m http.server` in this folder. Sync needs the
worker; without an account everything stays in `localStorage`.

## Deploying the worker

1. Cloudflare dashboard → Workers & Pages → create a Worker.
2. Bind a KV namespace to the variable `KV`.
3. Paste `worker.js` and deploy.
4. Put the worker URL into `SYNC_URL` at the top of `app.js`.

## Changing name and logo

- `BRAND` at the top of `app.js` (name, tagline, logo image).
- `logo.png` (transparent, header and Settings), `icon-192.png` / `icon-512.png` (home
  screen, favicon), `icon-180.png` (iOS home screen), `manifest.json` (app name).
- Regenerate the PNGs from the source artwork: white background removed for `logo.png`,
  artwork centred on a square white canvas with about 10% padding for the icons.

The logo is artwork Valentin picked himself; check the rights before publishing it widely.

## Data model

A list is `{id, name, owner, code, items[]}`. Items carry `{id, name, emoji, price, qty, done, updatedAt}`.
Deletions are tombstones (`del: 1` with a newer `updatedAt`) so a device that syncs late cannot
resurrect them. History entries are `{id, time, name, price, qty}` and produce the statistics.
