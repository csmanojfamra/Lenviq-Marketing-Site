# Lenviq Marketing Site

The public site at **lenviq.in**. Standalone: its own brand sources, its own guards, and no product
code — it ships no authentication and no database access, by design.

```bash
npm ci
npm run build        # → out/   (static export, no server)
npm run dev          # → localhost:3100
npm test             # the guards
```

`npm run build` from a fresh clone is all it takes. `prebuild` syncs the brand assets out of
`brand/` into `public/`, so nothing outside this checkout is needed.

## Running against a local product

The signup form posts cross-origin to the product's API, because this site is a static export with
no server of its own. In production that is `app.lenviq.in`, resolved from `SITE.appUrl` — the one
place a domain is written down.

Locally the site is on `:3100` and the product on `:3000`, which are different origins. Point the
form at the local product:

```bash
# .env.development.local  (gitignored)
NEXT_PUBLIC_SIGNUP_API=http://localhost:3000/api/public/signup
```

The product allows a `localhost` origin only outside production (`src/lib/api/public-cors.ts`), so
this works locally and cannot be used to reach the live API from anywhere else. **Without it the
local form posts at production**, which is not what anybody testing wants — and it fails visibly
rather than quietly, because production's CORS list does not include localhost.

## What is generated and what is source

`brand/` is the source. `public/` and `src/styles/*.generated.css` are **copies**, made at build
time and gitignored — Next can only serve what sits in `public/`, and a second set of files kept by
hand is how a favicon ends up a revision behind a logo with nobody noticing.

To change the logo, the colours or the fonts, edit `brand/` and run `node scripts/build-brand.mjs`
(needs `sharp` and a headless browser for the OG image) or `python3 scripts/subset-fonts.py` for the
font subsets. Day to day neither is needed: the generated outputs in `brand/public` and
`brand/fonts` are committed.

## The guards, and why they matter more than the tests usually do

`npm test` checks what the site **says**, not just that it builds:

- **No draft ships.** Every post declares `draft:` explicitly — a missing line would default to
  published, which is the wrong default for regulatory writing.
- **Every regulatory claim carries a source that can be opened.** Two posts were wrong at draft
  stage: a circular cited by the wrong number, and penal-charge dates that a later circular had
  extended. A citation nobody can click is a citation nobody checks.
- **Nothing is claimed that cannot be checked** — no counters, no adoption figures, no uptime
  numbers, no testimonials.
- **The domain is written down once**, and there is no `.com` anywhere.
- **A hand-picked reading list resolves whole.** `related:` is resolved through the *published*
  loader, which is right at runtime — a draft named there must drop out — and silent at authoring
  time, so a misspelt slug would shorten a list nobody counted. The guard counts.
- **No reading list names a draft**, and **a published artefact+software page has three contextual
  inbound sources**. A new page with no sentence anywhere pointing at it is a new page Google
  declines; thirteen of them were, on 10 October 2026.

One wrong regulatory claim published under a practising CA and CS's company name costs more
credibility than five correct posts earn. That is what these are for.

## Writing a post

Front matter. `title`, `description`, `metaDescription`, `date`, `category`, `author` and `draft`
are required on every post; the rest are optional and absent on the posts that predate them.

| Field | What it does |
|---|---|
| `draft:` | `true` builds the page at its own URL with `noindex, nofollow`, out of the sitemap and out of every listing. `src/lib/publication.ts` holds all four consequences and why a draft is built at all |
| `updated:` | The date of a genuine revision. Absent means `dateModified` is the publication date, which is the truthful answer |
| `tool:` | The slug of a free tool this subject has one of. Drives the in-article card |
| `question:` | The question the page answers, in the words a person would type. Renders the opening paragraphs as a labelled **Quick answer** with this above them. The answer must be true with any sentence naming Lenviq deleted |
| `related:` | Six to eight slugs, comma-separated, hand-picked and in reading order. Renders as **Related reading** and replaces the automatic three-item "Read next" |

The **artefact+software** pages (`<artefact>-software-nbfc`) are the type Sprint SEO-4 added: one
named artefact joined to what a lending system has to do about it. Each carries a question, a
reading list, and a column saying what the software **must not pretend to do** — the claims rule
applied to marketing copy, and a guard checks it is there. `docs/SPRINT_SEO4_REPORT.md` has the
reasoning and the measurements.

## Indexable — except the two legal drafts

The site-wide gate came off on 11 August 2026. **Privacy and Terms are still excluded**, because
they are still the generated drafts and say so on the page. Three independent mechanisms hold them
out, and CI fails if any one of them slips:

1. `robots: { index: false }` on each page
2. `Disallow:` for both in `robots.ts`
3. Absent from the sitemap

When the reviewed versions land, all three come off together — that is the whole change.

A note on the ordering, because it is the opposite of intuitive: the `noindex` was lifted and
crawling allowed in **one** change. A crawler that obeys `Disallow: /` never fetches the page and so
never reads the `noindex` on it — lifting one without the other leaves URLs indexable but
unreadable, which is worse than either state alone.

## Deployment

aaPanel + nginx serves the static export at `lenviq.in` and `www.lenviq.in`. `app.lenviq.in` and
`admin.lenviq.in` are the product and are served separately — nothing here touches them.

### After every deploy: tell the search engines what changed

There is no deploy script in this repository — the export in `out/` is put on the host by hand —
so this is a step to run, not a hook that fires:

```bash
npm run build          # writes out/, including the IndexNow key file at the site root
#  … upload out/ to the host …
npm run check:live     # the live site reports the commit that was just built
npm run indexnow:dry   # what would be sent; touches nothing
npm run indexnow       # sends it
```

`npm run indexnow` posts to `api.indexnow.org` the pages whose `lastmod` in the sitemap is later
than the last ping — and `lastmod` is the date each page's own source last changed, so that is the
set a deploy actually altered. It refuses to send unless the live site serves the key file and
reports the same commit as `out/`, because announcing a change that is not live sends a crawler to
fetch the old page. The key is in `indexnow.json`; it is public by design.

### Redirects the host has to make

`deploy/nginx-redirects.conf` — one hop from http, from `www`, and from a URL without its trailing
slash. Paste it at the TOP of the `server { }` block; the file says how to verify it.

### Caching headers the host is not sending

`lenviq.in` responds with **no `Cache-Control` header at all**. gzip is on, so transfer is fine, but
with no caching directive every browser applies its own heuristic — and one of them held a
screenshot for long enough that a reader saw a version of `/compliance/` several deploys old and
reported the product as broken. The bytes on the server were correct the whole time.

The immediate cause is fixed in code: every screenshot URL now carries a content fingerprint
(`?v=<hash>`), so a changed image is a changed URL and no cache can serve the old one. The header is
still worth setting, because it is what makes the fingerprinted assets cacheable for a useful length
of time instead of being re-fetched on every visit.

The config is `deploy/nginx-cache.conf` — paste it inside the site's `server { }` block
(aaPanel: Website → lenviq.in → Config File), reload nginx, then run `npm run check:delivery`
to confirm. It is a real file rather than a snippet here so there is one copy of it.
