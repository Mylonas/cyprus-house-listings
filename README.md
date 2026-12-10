# 🏠 Cyprus House Listings

> **Live at [cyprus-house-listings.pages.dev](https://cyprus-house-listings.pages.dev)** · Latest release: **v2.3.0** — planning-zone filter and zones FAQ, full eAuction ad harvest (documents, photos, property facts), eAuction plots and land, map view, full Bazaraki catalogue, and both pages ~10× faster to open

Internal reference page aggregating house-for-sale listings from seventeen sources — Altamira Real Estate, Bazaraki, eAuction Cyprus, Zyprus, BidX1, BuySellCyprus.com, home.cy, FOX Realty, Realting, A Place in the Sun, Kadis Estates, Kazo Real Estate, Cyprus Properties, NCH Real Estate, DOM real estate, Pafilia, and Giovani Homes — into one filterable, sortable grid. Built the same way as [deals-blog](https://github.com/Mylonas/deals-blog): static site, scheduled scrape via GitHub Actions, deployed to Cloudflare Pages.

A companion **[Plots & Land](https://cyprus-house-listings.pages.dev/plots.html)** view aggregates plot/land listings (Bazaraki, eAuction Cyprus foreclosure lots, Kadis Estates and the EstateBud agencies) with plot size, type, planning zone, price, go-live date and photos — same pipeline (`npm run scrape:plots` → `src/data/plots.json` → `public/plots.html`). The two pages cross-link in the header.

**Source availability note:** eAuction Cyprus serves an Imperva/Incapsula JS challenge on its HTML pages that headless browsers can't clear, but its `POST /Home/HomeListAuctions` XHR endpoint is not challenged — the scraper hits that directly with a plain fetch, so eAuction now works from CI. Per-listing detail (areas, build year, rooms, photos) lives only on the challenge-protected detail pages and their PDF/Word attachments, so it is merged from an enrichment cache (`src/data/eauction-details.json`) built by `harvest-eauction.mjs`, which clears the challenge with a stealth browser. That harvest only works from a residential connection — a GitHub-hosted runner can list the ads but cannot render a single detail page — so it runs weekly from the laptop via `npm run harvest:eauction` (included in `npm run refresh:local`), with the scheduled workflow kept as a probe in case the block lifts. Bazaraki, Zyprus, and BuySellCyprus currently serve a Cloudflare bot-verification challenge to automated browsers, so their scrapers fail until those sites relax the protection — the scrapers are kept and will resume automatically if access returns. Runs degrade gracefully to the remaining sources.

**For internal/personal use only.** This aggregates publicly listed data for convenience; it is not a substitute for checking each source site directly, and redistribution or commercial use should respect each site's own terms of service.

---

## Features

| Feature | Details |
|---|---|
| **Multi-source aggregation** | ~15,100 house listings and ~8,300 plots pulled from seventeen sources — Bazaraki, Kazo Real Estate, DOM real estate, Cyprus Properties, Zyprus, A Place in the Sun, NCH Real Estate, Realting, Giovani Homes, Kadis Estates, Altamira Real Estate, eAuction Cyprus, Pafilia, FOX Realty, home.cy, BidX1, and BuySellCyprus.com (counts vary per refresh; a source blocked at scrape time carries over its previous rows) |
| **Cross-source deduplication** | Resellers/aggregators carry stock the direct portals also list; duplicates (exact bedrooms + price, confirmed by covered area within 5% or district) are removed, keeping the direct portal's copy |
| **Filterable grid** | District, min/max price, min house size, min/max plot size, built-after year, min bedrooms, source site, free-text search |
| **Sortable** | Price (asc/desc), house size, plot size, most recently posted |
| **Photos where published** | 15,018/15,073 listings (99.6%) include a photo. eAuction Cyprus was the long-standing gap — a bank-foreclosure archive that publishes legal notices rather than listing photos — and the full ad harvest now recovers its images from the PDF and Word attachments themselves |
| **Fast on a large dataset** | Cards render in chunks as you scroll and the inlined payload carries only the fields the templates read, so both pages open in about a second despite 15k+ listings |
| **Scheduled refresh** | GitHub Actions re-scrapes all seventeen sources every 6 hours, deduplicates, rebuilds the static page, and deploys to Cloudflare Pages |
| **Map view** | Grid/Map toggle on both pages. Only listings with real per-listing coordinates are plotted — Bazaraki publishes them, most sources do not — and the map states its own coverage against the active filter rather than inventing positions from town names |
| **Buildable allowance** | Where Bazaraki publishes it (~half of plots), each plot card shows the building coefficient and what it comes to in floor area — **Build 90% · 450 m²** — plus maximum coverage. Filter by minimum build %, sort by buildable floor area or price per buildable m² |
| **Planning zones FAQ** | `public/faq.html` explains what a zone code such as `Η2`, `Κα6` or `Γ3` permits, with the official coefficient/coverage/floors/height figures transcribed from the Department of Town Planning's own legend, plus how many listings carry each code |
| **Single static file** | No framework/build step required to view — `public/index.html` is self-contained (data inlined, no external JS deps) |

---

## Tech Stack

- **Site**: Single self-contained static HTML file (vanilla JS, no framework) — generated by `scripts/build-page.mjs`
- **Scraping**: [Playwright](https://playwright.dev/) (Chromium) — handles the client-rendered grids on Altamira/Zyprus/BuySellCyprus/home.cy/FOX Realty; Bazaraki uses [playwright-extra](https://www.npmjs.com/package/playwright-extra) + stealth to clear its Cloudflare wall and read the `/api/items/` JSON API; eAuction, Realting and A Place in the Sun use plain `fetch` against server-rendered HTML / XHR endpoints
- **Hosting**: [Cloudflare Pages](https://pages.cloudflare.com/)
- **CI/CD**: GitHub Actions
- **Data**: `src/data/listings.json`, committed on every successful scrape

---

## Documentation

Full documentation on the [project wiki](https://github.com/Mylonas/cyprus-house-listings/wiki) — [Data Sources](https://github.com/Mylonas/cyprus-house-listings/wiki/Data-Sources) · [Filters & UI](https://github.com/Mylonas/cyprus-house-listings/wiki/Filters-and-UI) · [GitHub Actions](https://github.com/Mylonas/cyprus-house-listings/wiki/GitHub-Actions). The same pages are mirrored in [`docs/`](docs/Home.md); keep both in sync when editing.

---

## Project Structure

```
cyprus-house-listings/
├── scripts/
│   ├── scrape-altamira.mjs       # altamirarealestate.com.cy — clicks "View more" to load all cards
│   ├── scrape-bazaraki.mjs       # bazaraki.com — JSON API via a Cloudflare-cleared stealth browser, per district
│   ├── scrape-eauction.mjs       # eauction-cy.com — paginated bank-foreclosure auctions (type=5 Residence)
│   ├── scrape-eauction-plots.mjs # eauction-cy.com — plot/land auctions (types 12/13/14/15) for the plots page
│   ├── harvest-eauction.mjs      # weekly: every eAuction ad's detail page, documents and photos → enrichment cache
│   ├── scrape-zyprus.mjs         # zyprus.com — paginated sale search grid (House)
│   ├── scrape-bidx1.mjs          # bidx1.com — Cyprus/Houses filtered auction view
│   ├── scrape-buysellcyprus.mjs  # buysellcyprus.com — "recently listed" house search, bounded page walk
│   ├── scrape-homecy.mjs         # home.cy — houses-for-sale search, captures presenting agent/developer
│   ├── scrape-foxrealty.mjs      # foxrealty.com.cy — largest agency found via home.cy, one page per district
│   ├── scrape-realting.mjs       # realting.com — international aggregator, plain fetch, EUR via ?currency=EUR
│   ├── scrape-apits.mjs          # aplaceinthesun.com — reseller portal, plain fetch via /property/cyprus/page/N
│   ├── scrape-dom.mjs            # dom.com.cy — Prime Property Group portal, plain-fetch catalog pager
│   ├── scrape-pafilia.mjs        # pafilia.com — developer, WP REST API (Houzez property meta)
│   ├── scrape-giovani.mjs        # giovani.com.cy — developer, WP REST list + detail-page parse
│   ├── scrape-kadis.mjs          # kadisestates.com — WordPress admin-ajax EstateBud endpoint
│   ├── scrape-estatebud.mjs      # generic EstateBud SPA scraper (Kazo Real Estate)
│   ├── scrape-estatebud-wp.mjs   # generic WordPress-EstateBud admin-ajax scraper (NCH Real Estate)
│   ├── scrape-cyprusproperties.mjs # cyprusproperties.com.cy — EstateBud with a server-side pager
│   ├── scrape-all.mjs            # runs all 17, dedupes across sources, rebuilds the page
│   ├── scrape-plots.mjs          # the plots pipeline: every plot/land source → src/data/plots.json
│   ├── scrape-bazaraki-plots.mjs # bazaraki.com — plot/land ads for the plots page
│   ├── scrape-kadis-plots.mjs    # kadisestates.com — plot/land ads for the plots page
│   ├── refresh-local.mjs         # laptop-only refresh of Bazaraki houses+plots + Zyprus (+ the eAuction harvest)
│   ├── snapshot-history.mjs      # dated snapshot of listings.json + diff vs the previous one → history/
│   ├── analyze-ppm.mjs           # €/m² stats by district, bedrooms, source (read-only report)
│   ├── lib/curl-fetch.mjs        # curl-backed fetch — gets past Cloudflare's TLS fingerprinting
│   ├── lib/districts.mjs         # resolves any source's location text to one of the five districts
│   ├── lib/zones.mjs             # canonicalises advertiser-typed planning zones (homoglyphs, split zones, junk)
│   ├── lib/eauction-list.mjs     # the shared eAuction list-endpoint contract (request body, card parsing)
│   ├── lib/documents.mjs         # dependency-free readers for .docx/.doc/.rtf attachments (text + embedded images)
│   ├── lib/property-facts.mjs    # Greek/English parser for build year, areas, floors, zone, beds/baths
│   ├── lib/payload.mjs           # trims the inlined dataset to the fields a template reads, drops nulls
│   ├── build-page.mjs            # injects src/data/listings.json into src/template/page.html → public/index.html
│   ├── build-plots-page.mjs      # injects src/data/plots.json into src/template/plots.html → public/plots.html
│   └── build-faq-page.mjs        # planning-zone reference + per-zone listing counts → public/faq.html
├── history/
│   └── YYYY-MM-DD/
│       ├── listings.ndjson       # slim snapshot (link, source, price, beds, sizes, district, title)
│       └── changes.md            # new / removed / price-changed vs the previous snapshot
├── src/
│   ├── data/
│   │   ├── listings.json         # merged listings, updated by scrape-all.mjs
│   │   ├── plots.json            # merged plot/land listings, updated by scrape-plots.mjs
│   │   ├── eauction-details.json # enrichment cache built by harvest-eauction.mjs
│   │   └── planning-zones.json   # official planning-zone legend (figures + letter families)
│   └── template/
│       ├── page.html             # houses: page shell + filter UI, with a __DATA__ placeholder
│       ├── faq.html              # planning-zones explainer
│       └── plots.html            # plots: same shape, its own filters (plot type, zone, €/m²)
├── public/
│   ├── index.html                # generated static site (this is what gets deployed)
│   ├── plots.html                # generated Plots & Land page
│   ├── faq.html                  # planning-zones FAQ
│   ├── eauction-photos/          # content-hashed photos recovered from eAuction attachments
│   └── vendor/                   # Leaflet + markercluster, vendored (no CDN at runtime)
└── .github/workflows/
    ├── deploy.yml               # Build & deploy public/ to Cloudflare Pages on push to master
    ├── update-listings.yml      # Cron: every 6 hours — re-scrape, rebuild, commit if changed
    ├── harvest-eauction.yml     # Cron: Sundays 02:40 UTC — eAuction detail harvest (blocked on CI IPs; see below)
    ├── snapshot-history.yml     # Cron: weekly — records a history/ snapshot and its diff
    └── watchdog.yml             # Cron: every 12h — re-triggers stale scrapes, opens an Issue after ~30h stale
```

---

## Data Sources

| Source | What it covers | Method | Notes |
|---|---|---|---|
| [Altamira Real Estate](https://www.altamirarealestate.com.cy) | Bank-owned/collateral houses for sale, all districts | Playwright — click "View more" to paginate | Includes size, bedrooms, bathrooms per listing |
| [Bazaraki](https://www.bazaraki.com) | General classifieds houses/villas for sale | `/api/items/` JSON API via curl (Cloudflare passes curl's TLS fingerprint but not a browser's — see below) | Includes house size, plot size, bedrooms, bathrooms, construction year, all photos, and the real `created_dt` go-live date |
| [eAuction Cyprus](https://www.eauction-cy.com) | Official Cyprus Banks Association mortgage foreclosure auctions | Plain fetch of the `POST /Home/HomeListAuctions` XHR endpoint — upcoming/biddable statuses only (Posted/Ready/Open/Finalized). Residence for the houses page; subtypes 12/13/14/15 (Plot, Plot with building, Land, Land with building) for the plots page | Core fields (reserve price, location, district, auction date, code, link) come live from the unprotected XHR endpoint. Everything else — plot and covered area, build year, floors, planning zone, rooms and photos — is merged from the `src/data/eauction-details.json` enrichment cache, which `harvest-eauction.mjs` builds by reading each ad's Imperva-protected detail page and its PDF/Word attachments. Listings without a cache entry still appear with core fields |
| [Zyprus](https://www.zyprus.com) | Agency-listed houses for sale | curl + regex parse of the server-rendered `<article>` cards on the paginated sale search grid | Photos + price + location + bedrooms; size/build year require opening each listing (not scraped by default) |
| [BidX1](https://bidx1.com/en) | Pan-European online property auctions (IE/UK/ZA/CY) — Cyprus Houses filter | Playwright — fixed filtered URL (`division=80&propertytypes=2`) | Photos + reserve price + bedrooms + location; smallest source (~8 Cyprus house auctions live at a time) |
| [BuySellCyprus.com](https://www.buysellcyprus.com) | Cyprus' largest property marketplace — ~28,000 house listings total | Playwright — "recently listed" sort, bounded page walk (~15 pages / 360 listings by default) | Not exhaustive by design given the catalogue size; samples the most recently listed houses |
| [home.cy](https://home.cy) | Agency/developer-listed houses for sale | Playwright — paginated houses search | Captures the presenting agency/developer name per listing (`agent` field) |
| [FOX Realty](https://foxrealty.com.cy) | FOX Smart Estate Agency's own site — the largest single agency presence found via home.cy | Playwright — one page per district (their pagination is AJAX-only, no stable URL beyond page 1) | Own-site listings, distinct IDs from their home.cy postings |
| [DOM real estate](https://dom.com.cy) | Prime Property Group portal — ~4.5k houses across all districts | Plain fetch — server-rendered catalog pager (`/en/catalog/sale/type-house/?page=page-N`) | schema.org Product cards: price, total area, plot size, bedrooms, slider photos |
| [Pafilia](https://www.pafilia.com) | Major developer — Paphos/Limassol new builds | Plain fetch — WP REST API (Houzez `property` post type incl. full meta) | Filtered to English posts, Cyprus cities (Greece projects excluded), sale-side only |
| [Giovani Homes](https://www.giovani.com.cy) | Major east-coast developer — Protaras/Paralimni/Ayia Napa, Larnaca, Nicosia | Plain fetch — WP REST list + per-property detail pages for price/size/beds | Rentals and commercial (Shop) excluded; price-on-request units skipped |

---

## Running Locally

```
npm install
npx playwright install --with-deps chromium

npm run scrape        # re-scrape all sources → src/data/listings.json, rebuilds public/index.html
npm run build          # rebuild public/index.html from the current src/data/listings.json only
npm run refresh:local   # re-scrape Bazaraki houses+plots and Zyprus (laptop-only, see below)
npm run snapshot        # record history/<today>/ + changes.md vs the previous snapshot
npm run analyze         # print €/m² stats by district, bedrooms and source
npm run dev             # serve public/ locally
```

### Price-per-m² analysis

`npm run analyze` prints median, quartile and mean €/m² of covered area — overall
and split by district, bedroom count and source — plus the same per plot m² for
the ~4,100 listings that publish a plot size. Read-only; it writes nothing.

Listings under €10,000 or outside 20–2,000 m² are excluded as parse artefacts,
and only the five real districts are reported (some scrapers occasionally leak a
title into the `district` field). Useful for sanity-checking a new source: a
scraper whose median €/m² is wildly off the others is usually misparsing price
or area rather than finding bargains.

### Price history

`npm run snapshot` writes `history/YYYY-MM-DD/listings.ndjson` plus a `changes.md`
listing what is new, what disappeared, and every price move since the previous
snapshot, per source and sorted by percentage. The weekly `snapshot-history.yml`
workflow runs it automatically; run it by hand any time for an ad-hoc comparison.

A source that scrapes to zero is treated as a failed run, not a mass delisting —
its listings are excluded from the removal count and the failure is called out at
the top of `changes.md`. Snapshots are stdlib-only NDJSON sorted by link, so
`npm run snapshot` needs no `npm install` and consecutive snapshots diff cheaply
in git.

### Running a single source's scraper

```
node scripts/scrape-altamira.mjs      > /tmp/altamira.json
node scripts/scrape-bazaraki.mjs      > /tmp/bazaraki.json
node scripts/scrape-eauction.mjs      > /tmp/eauction.json
node scripts/scrape-zyprus.mjs        > /tmp/zyprus.json
node scripts/scrape-bidx1.mjs         > /tmp/bidx1.json
node scripts/scrape-buysellcyprus.mjs > /tmp/buysellcyprus.json
node scripts/scrape-homecy.mjs        > /tmp/homecy.json
node scripts/scrape-foxrealty.mjs     > /tmp/foxrealty.json
```

Each scraper can also be imported and called directly — see `scrape-all.mjs` for the pattern.

---

## GitHub Actions

All workflows that commit back to the repo use `[skip ci]` on their commits to avoid deploy loops.

| Workflow | Trigger | What it does |
|---|---|---|
| `deploy.yml` | Push to `master` | Deploys `public/` to Cloudflare Pages |
| `update-listings.yml` | Every 6 hours | Runs all 17 scrapers, dedupes across sources, rebuilds `public/index.html`, `plots.html` and `faq.html`, commits if changed, deploys to Cloudflare Pages |
| `harvest-eauction.yml` | Sundays 02:40 UTC, or dispatch | Harvests every eAuction ad's detail page, documents and photos into the enrichment cache. **A GitHub-hosted runner cannot render eAuction detail pages** (Imperva refuses datacenter IPs), so the job warns and skips the commit rather than failing weekly or writing an empty cache; the real refresh is `npm run harvest:eauction` from the laptop. Kept scheduled so it resumes by itself if the block lifts |
| `snapshot-history.yml` | Weekly, Mon 05:30 UTC | Records `history/<date>/` and its diff against the previous snapshot, commits if changed |
| `watchdog.yml` | Every 12 hours | Checks `src/data/listings.json` freshness; re-triggers `update-listings.yml` if stale; opens a GitHub Issue if still stale after ~30h |

### Required Secrets

| Secret | Required | Used by |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | ✅ | `deploy.yml`, `update-listings.yml` |
| `CLOUDFLARE_ACCOUNT_ID` | ✅ | `deploy.yml`, `update-listings.yml` |

`GITHUB_TOKEN` for `watchdog.yml`'s workflow-dispatch/Issue-creation is provided automatically by GitHub Actions — no setup needed.

---

## Git Workflow

```
feature/my-feature  →  dev  →  master
```

- **Never** commit directly to `dev` or `master`
- Every change: new branch → commit → merge to `dev` → merge `dev` to `master`
- Push to `master` triggers a Cloudflare Pages deploy

---

## Adding a New Source

1. Add `scripts/scrape-<source>.mjs`, exporting a `scrape<Source>()` async function that returns an array of listing objects matching the shape used by the other scrapers (see any existing scraper for the exact fields: `source`, `title`, `price`, `priceDisplay`, `location`, `district`, `image`, `link`, `houseSqm`, `plotSqm`, `beds`, `baths`, `posted`, `buildYear`, `ref`)
2. Import and call it from `scripts/scrape-all.mjs`
3. Add a row to the Data Sources table above
4. If the new source shows a `source-tag` color in the UI, add a matching `.source-<Name>` CSS rule in `src/template/page.html`

---

## Releases

See [CHANGELOG.md](./CHANGELOG.md) for full history.

Latest: **v2.3.0** — a planning-zone filter on the Plots & Land page and a zones FAQ built from the Department of Town Planning's own legend; the full eAuction ad harvest (all ~420 lots, their documents, photos and property facts) plus its plot and land auctions; a map view on both pages; the complete Bazaraki catalogue (9,069 houses, 6,210 plots); and both pages rebuilt to open in about a second on 15k+ listings.

---

## Map view

Both pages have a Grid/Map toggle. The map shares the filter state, so whatever
the filters select is what gets plotted.

**Only listings with real coordinates are shown.** Bazaraki publishes a genuine
per-listing pin (plus the zoom the advertiser used, kept as `geoZoom` — a low
zoom means they placed it vaguely); the scrapers had been discarding both.
Coverage today:

| Source | Coordinates |
|---|---|
| Bazaraki houses and plots | exact, per listing |
| Kazo Real Estate, Cyprus Properties | published as `data-lat` on detail pages — **not yet scraped**, would need a per-listing pass |
| Kadis Estates | detail pages refuse plain fetches; would need its AJAX path |
| DOM real estate and the rest | none published |

Unmapped listings stay in the grid and the map reports its own coverage against
the current filter ("51 of 101 shown listings have exact coordinates").

The alternative — placing the rest at their town or district centre — was
deliberately rejected: a pin at a village square renders identically to a real
one, so it would quietly turn an honest gap into false precision.

Leaflet and markercluster are **vendored** in `public/vendor/`, so there is no
CDN dependency at runtime. Map tiles come from openstreetmap.org, which is the
one external request a real map cannot avoid. The map is constructed on first
click, not on page load.

---

## District resolution

Sources disagree about what "district" means. Some publish the district, some the
town, some the neighbourhood — and a few publish the listing title, because their
location field was empty and the scraper fell back to it. That produced districts
like `Studio`, `Property` and `Sea caves luxury villas`, which then silently
vanished from the district filter and the `npm run analyze` breakdown.

`scripts/lib/districts.mjs` resolves this once, centrally, in `scrape-all.mjs`
rather than per scraper. Order matters:

1. `district`, if it is already a district or a known spelling (`Pafos`, `Larnaka`, `Lefkosia`, …)
2. a district named in `location`
3. a district named in `title`
4. a district named in `link` — home.cy encodes it in the slug and publishes no location at all
5. a known town in any of those → its parent district (`Geroskipou` → Paphos, `Aradippou` → Larnaca)
6. `null` — an honest gap beats a wrong district

`location` is checked before `title` on purpose: titles name roads and landmarks
in other districts ("10 minutes from Limassol").

Adding a town to the map is the normal way to fix an unresolved listing. Leave
genuinely ambiguous names out — a listing filed in the wrong district is worse
than one filed in none, because nothing surfaces it again. Five listings are
currently unresolved, all from sources that publish no location whatsoever.

---

## Bazaraki and Zyprus: why they only refresh locally

> **Bazaraki since 2026-12-10:** paused until 2026-12-17, then new ads only, at most 40 requests a day
> (shared with deals-blog), and one refusal stops it for a week. Full loads are switched off. The rules
> live in `scripts/lib/bazaraki-gate.mjs`; tests: `node --test tests/bazaraki-batch.test.mjs`.
> The older notes below describe how the full loads used to work.

Both sit behind Cloudflare, and both return zero from GitHub Actions. **The block
is by IP reputation, not by client.** This was measured, not guessed — probing
from an Actions runner (Azure IP `13.87.231.101`) with five different clients:

| Client | From the runner | From the laptop |
|---|---|---|
| `curl` bare | 403 challenge | 200 |
| `curl` + browser UA | 403 challenge | 200 |
| `curl` + `--http2` / `--http1.1` | 403 challenge | 200 |
| Node `fetch()` | 403 challenge | 403 challenge |
| Headless Chromium + stealth | 403 challenge | — |

Every client gets the full "Just a moment" managed challenge from the datacenter
IP; the same `curl` binary and flags get a 200 from a residential Cyprus IP. So
there is no header, TLS or browser trick that fixes this in CI — only a different
egress would. Self-hosted runners are out of scope for this project, so these
two sources refresh from the laptop by hand and that is the settled answer.

Note the one asymmetry: Node's `fetch()` is refused even from the laptop, where
curl succeeds. So on the laptop the transport genuinely matters — **don't port
these two scrapers back to `fetch()`**, it will look cleaner and return 403s.

What this means in practice:

- The 6-hourly CI refresh covers 15 of the 17 sources and always will.
- **`scrape-all.mjs` and `scrape-plots.mjs` carry over any source that scraped
  nothing**, rather than rewriting the file without it. This is what makes the
  laptop refresh stick: without it the next CI run silently deleted the work,
  which is exactly what happened on 2026-07-26 — 9,069 Bazaraki houses, 360
  Zyprus listings and 6,210 Bazaraki plots survived about eleven hours. Carried
  rows age visibly until the next local refresh; deleted rows just vanish.
- Bazaraki (houses **and** plots) and Zyprus refresh from the laptop with
  `npm run refresh:local`, which scrapes just those, merges them into
  `src/data/listings.json` and `src/data/plots.json`, rebuilds both pages and
  leaves the result staged for you to commit. A full run walks the entire
  Bazaraki catalogue (~9,000 houses, ~6,200 plots) and takes 15-20 minutes.
- `scrape-all.mjs` counts a source that returns zero as *failed*, not succeeded.
  Before that, this exact outage reported "17/17 sources succeeded" for weeks.

---

## Known Limitations

- **Build year** is not published on most sources' listing/search pages (only inside individual property detail pages in some cases) — not currently scraped. If you need it, extend the relevant scraper to open each listing's detail page (slower, and easy to get rate-limited). eAuction is the exception: its weekly harvest does open every detail page and its documents, and derives the build year from the valuer's stated age.
- **eAuction Cyprus** publishes a direct photo (`/Auction/GetAuctionImage`) for only a minority of lots; the rest carry legal-notice and "additional information" documents. Those are now read by the weekly `harvest-eauction.mjs` pass, which extracts their embedded photos (filtering out cadastral maps and form banners) along with plot/covered area, build year, floors, planning zone and room counts. Legacy `.doc` attachments are read for text only — images inside them are not extracted.
- **BuySellCyprus.com** has ~28,000 house listings total; this scraper takes a bounded "recently listed" sample (~360 by default) rather than the full catalogue.
- **FOX Realty** only captures page 1 per district (~12 listings) since their own site's pagination beyond page 1 is AJAX-driven with no stable URL.
- **Bazaraki** listing links point to the district search page, not the individual ad, when the scraper couldn't resolve a stable direct URL for a card (rare — most listings do link directly).
- Scrapers rely on each site's current HTML structure. If a site redesigns its listings page, the corresponding `scrape-*.mjs` will need updating — `watchdog.yml` will flag this by opening an Issue once data goes stale.

---

*Data aggregated from public Cyprus real-estate listing pages · Deployed on Cloudflare Pages*
