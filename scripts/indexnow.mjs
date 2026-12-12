/**
 * TELL THE SEARCH ENGINES WHICH PAGES CHANGED — after a deploy, never before one.
 *
 * IndexNow is one POST to api.indexnow.org naming the URLs that were added or changed; Bing,
 * Yandex, Naver, Seznam and others share what they receive. Google does not take part, so this
 * does not replace the sitemap — it shortens the wait everywhere else.
 *
 *   npm run indexnow:dry        # what WOULD be sent. Touches nothing: no network, no state.
 *   npm run indexnow            # send it. Run this once the new build is live.
 *   node scripts/indexnow.mjs --since 2026-12-01    # everything changed on or after a date
 *   node scripts/indexnow.mjs --all                 # every page (the first submission)
 *
 * ## What "changed" means
 *
 * A URL in `out/sitemap.xml` whose `lastmod` is later than the last successful ping. `lastmod` is
 * the date the page's own source last changed (`src/lib/last-changed.ts`), so this is the set of
 * pages a deploy actually altered, and not the whole site every time. The time of the last ping is
 * kept in `.indexnow-state.json` beside this repository — local, gitignored — and where there is
 * none this is the first submission and every page goes.
 *
 * ## It refuses to announce a build that is not live
 *
 * Telling a crawler a page changed sends it to fetch the page. If the deploy has not happened it
 * fetches the old one and has no reason to come back. So before sending, the live site is asked
 * two things: is the key file there, and is the commit it reports the commit this `out/` was built
 * from. Either answer being no ends the run with nothing sent.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const STATE = join(ROOT, ".indexnow-state.json");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const dry = flag("--dry-run");

const { host, key } = JSON.parse(readFileSync(join(ROOT, "indexnow.json"), "utf8"));
const origin = `https://${host}`;

const sitemapFile = join(ROOT, "out/sitemap.xml");
if (!existsSync(sitemapFile)) {
  console.error("no out/sitemap.xml — run `npm run build` first");
  process.exit(2);
}
const pages = [...readFileSync(sitemapFile, "utf8").matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => ({
  url: /<loc>([^<]+)<\/loc>/.exec(m[1])?.[1],
  lastmod: /<lastmod>([^<]+)<\/lastmod>/.exec(m[1])?.[1],
}));
const foreign = pages.filter((p) => !p.url?.startsWith(`${origin}/`));
if (foreign.length) {
  console.error(`the sitemap lists ${foreign.length} URL(s) that are not on ${host}; nothing sent`);
  process.exit(2);
}

const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const since = flag("--all") ? undefined : value("--since") ?? state.lastPing;
if (since && Number.isNaN(Date.parse(since))) {
  console.error(`--since ${since} is not a date`);
  process.exit(2);
}
/*
 * A page with no lastmod has no readable history (a build from a shallow clone). It cannot be
 * shown to have changed, so it goes only with a first or a full submission.
 */
const changed = pages.filter((p) => (since ? p.lastmod && Date.parse(p.lastmod) > Date.parse(since) : true));
const body = { host, key, keyLocation: `${origin}/${key}.txt`, urlList: changed.map((p) => p.url) };

console.log(
  since
    ? `${changed.length} of ${pages.length} pages changed since ${since}`
    : `${changed.length} pages — ${flag("--all") ? "everything, as asked" : "no earlier ping on record, so this is the first submission"}`,
);
for (const p of changed.slice(0, 15)) console.log(`  ${p.lastmod?.slice(0, 10) ?? "no date  "}  ${p.url}`);
if (changed.length > 15) console.log(`  … and ${changed.length - 15} more`);

if (dry) {
  console.log(`\nDRY RUN — nothing sent, nothing recorded.\nWould POST to https://api.indexnow.org/indexnow:`);
  console.log(JSON.stringify({ ...body, urlList: [`<${body.urlList.length} URLs>`] }, null, 2));
  process.exit(0);
}
if (!changed.length) {
  console.log("nothing to send");
  process.exit(0);
}

const fail = (why) => {
  console.error(`\nNOT SENT — ${why}`);
  process.exit(1);
};
const get = async (url) => {
  try {
    const res = await fetch(url, { cache: "no-store" });
    return res.ok ? (await res.text()).trim() : null;
  } catch {
    return null;
  }
};

const liveKey = await get(body.keyLocation);
if (liveKey !== key) fail(`${body.keyLocation} does not serve the key. Deploy this build first.`);

const built = existsSync(join(ROOT, "out/build-info.json")) ? JSON.parse(readFileSync(join(ROOT, "out/build-info.json"), "utf8")) : null;
const liveInfo = await get(`${origin}/build-info.json`);
const live = liveInfo ? JSON.parse(liveInfo) : null;
if (!built || !live || built.commit !== live.commit) {
  fail(`the live site is at ${live?.shortCommit ?? "an unknown commit"} and this build is ${built?.shortCommit ?? "unstamped"}. Deploy this build first.`);
}

const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify(body),
});
// 200 and 202 are both acceptance; 202 means the key is still being checked.
if (res.status !== 200 && res.status !== 202) fail(`api.indexnow.org answered ${res.status} ${await res.text()}`);
writeFileSync(STATE, JSON.stringify({ lastPing: new Date().toISOString(), commit: built.commit, urls: changed.length }, null, 2) + "\n");
console.log(`\nsent — ${changed.length} URLs accepted (${res.status}). Recorded in .indexnow-state.json.`);
