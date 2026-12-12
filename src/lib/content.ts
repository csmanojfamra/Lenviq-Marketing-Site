import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Posts are files. No CMS, no database, no build ceremony — adding one is one file.
 *
 * ## Drafts are built, at their own URL, and reach no listing
 *
 * `draft: true` is the one field and `publication.ts` holds what it means. A draft is filtered out
 * of `publishedPosts`, which every LISTING loads, so it appears in no index, no feed, no
 * related-posts block and no sitemap entry — and therefore offers a crawler no path by which to
 * discover it. It does get a route, carrying `noindex, nofollow`, so the person whose name goes on
 * a regulatory claim can read it before it ships.
 *
 * The rule it serves is unchanged: one wrong regulatory claim on a page a lender might act on costs
 * more credibility than five correct posts earn.
 *
 * **This paragraph used to say the opposite** — that a draft had no route at all. That was true of
 * the original mechanism and is the stronger guarantee against accidental indexing; Sprint SEO-3
 * reversed it deliberately, because an unbuilt draft could only be read by running `next dev` on
 * somebody's laptop, and a review gate nobody can review through is how seven pages went live
 * unreviewed. `publication.ts` records the trade. Left stale, this comment was itself an instance of
 * the defect this project keeps finding: prose asserting behaviour the code does not have.
 */
export interface Post {
  slug: string;
  /** The H1, and the name the post goes by everywhere on the site: cards, lists, breadcrumbs. */
  title: string;
  /**
   * The `<title>`, where it differs from the H1 — an optional `seoTitle:` in the front matter.
   *
   * A search result has about sixty characters and the brand takes nine of them, so the line that
   * wins the click is often shorter and blunter than the heading a reader wants on the page.
   * Falls back to `title`, which is what every post did before this field existed.
   */
  seoTitle: string;
  /**
   * An optional line under the H1, from `subhead:` — used where a post was re-headed for the term
   * people search and the line it used to carry is worth keeping in view.
   */
  subhead?: string;
  /**
   * The standfirst. Shown on the blog index under the title, so it is written to be READ and is
   * often longer than a search result can display.
   */
  description: string;
  /**
   * The search-result line, capped near 155 characters — a separate field because the two jobs
   * genuinely differ. Thirty-three posts shipped a `description` between 162 and 301 characters,
   * every one of which Google cut off mid-clause. A meta description is not a ranking factor; it is
   * the only sales copy in the result, so it has to finish its sentence.
   *
   * Falls back to `description` where the standfirst is already short enough to serve as both.
   */
  metaDescription: string;
  /**
   * The date of the last SUBSTANTIVE revision, from an optional `updated:` in the front matter.
   *
   * Absent on a post that has not been revised, and then `dateModified` in the structured data is
   * the publication date — which is the truthful answer. Stamping today's date on every build to
   * look fresh is the freshness signal everybody tries, and it is worthless: it claims a revision
   * that did not happen, on every article at once, which is exactly the pattern it would be
   * discounted for. A regulatory post that has genuinely been revised gets a real date here.
   */
  updated?: string;
  date: string;
  category: string;
  author: string;
  /**
   * The slug of the tool this post's subject has one of, from an optional `tool:` in the front
   * matter. Used by the in-article card, which follows the practice on the sites this competes
   * with: mid-article points at the free tool, not at the product.
   */
  tool?: string;
  /**
   * THE QUESTION THE PAGE ANSWERS, in the words a person would type (Sprint SEO-4 §1.2 block 5).
   *
   * Present, the route labels the opening as a quick answer and puts this above it. The opening
   * paragraphs are already the answer — the route has always split the body at the first `##` and
   * rendered what precedes it first — so this adds the half that was missing, which is the question
   * itself. An answer engine lifts a question joined to its answer; it does not lift a first
   * paragraph that happens to be responsive to a query nobody wrote down.
   *
   * Absent on the fifty-six posts that predate it, and they render exactly as before.
   *
   * The discipline that goes with the field, which no code can enforce: the answer has to be true
   * with any sentence naming Lenviq deleted, and it has to answer the question before it mentions
   * the product. A quick answer that opens by selling is one a reader stops reading.
   */
  question?: string;
  /**
   * SIX TO EIGHT SLUGS, hand-picked, for the reading list at the foot (Sprint SEO-4 §1.2 block 11).
   *
   * Distinct from `relatedPosts`, which is automatic, three long and category-driven — fine for a
   * post whose neighbours are obvious, and too few for a page written as the hub of a cluster. This
   * is a choice: the slugs a reader of THIS page should go to next, in the order they should go.
   *
   * Resolved through `postBySlug`, which is the PUBLISHED loader. That is deliberate and it is
   * consequence 3 of `publication.ts`: a hand-written list naming a draft would be a listing link
   * into unreviewed content, which is the exact leak Sprint SEO-3 found in the tools' further-reading
   * block. A slug that is a draft, or misspelt, silently drops out; `tests/site.test.ts` asserts a
   * published post's list resolves whole, so a typo fails the build rather than shortening a list.
   */
  related: string[];
  draft: boolean;
  body: string;
  readingMinutes: number;
}

const DIR = join(process.cwd(), "content/blog");

function parse(file: string): Post {
  const raw = readFileSync(join(DIR, file), "utf8");
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`${file}: no frontmatter`);
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  const body = m[2];
  return {
    slug: file.replace(/\.md$/, ""),
    title: meta.title ?? file,
    seoTitle: meta.seoTitle || meta.title || file,
    subhead: meta.subhead || undefined,
    description: meta.description ?? "",
    metaDescription: meta.metaDescription || meta.description || "",
    updated: meta.updated || undefined,
    date: meta.date ?? "",
    tool: meta.tool || undefined,
    question: meta.question || undefined,
    // Comma-separated slugs. Empty entries dropped so a trailing comma is not a lookup for "".
    related: (meta.related ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    category: meta.category ?? "Regulatory",
    author: meta.author ?? "Lenviq",
    draft: meta.draft === "true",
    body,
    // 200 words a minute, rounded up. An estimate, and labelled as one on the page.
    readingMinutes: Math.max(1, Math.round(body.split(/\s+/).length / 200)),
  };
}

/**
 * WHICH POST LEADS WHEN SEVERAL SHARE A DATE.
 *
 * Fifteen posts published on one day all carry that day's date, so the sort had nothing left to go
 * on and fell back on the filename — reversed, which put `write-off-what-it-does` in the top slot
 * and left `collection-efficiency-how-to-compute` fourteenth. The most-seen position in the blog
 * was being allocated by the alphabet.
 *
 * Giving them different dates would have been the easy fix and a false one: they were published on
 * the same day and the date says so. So the tie-break is declared instead, and these three lead
 * because the evidence says they are the best bets rather than because of how they are spelt:
 *
 *   · flat-rate-vs-reducing-balance    — "flat rate" and "reducing balance" appeared NOWHERE on
 *                                        this site before it, which for an Indian lending site is
 *                                        the largest single gap found
 *   · collection-efficiency-how-to-compute — the term already ranks at 10.8 off a mention inside
 *                                        another post; this is the page that should hold it
 *   · static-pool-analysis-how-to-build — same shape, already at 2.7 off a mention
 *
 * Anything not listed keeps its filename order, which is arbitrary and harmless once the top of
 * the page is deliberate.
 */
const LEADS = [
  "flat-rate-vs-reducing-balance",
  "collection-efficiency-how-to-compute",
  "static-pool-analysis-how-to-build",
];
const leadRank = (slug: string) => {
  const i = LEADS.indexOf(slug);
  return i === -1 ? LEADS.length : i;
};

function all(): Post[] {
  if (!existsSync(DIR)) return [];
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".md"))
    .map(parse)
    /*
     * Newest first, then the declared order above, then stable.
     *
     * The old comparator returned 1 or -1 and never 0, so two posts sharing a date were reported
     * as strictly ordered in both directions — an inconsistent comparator, whose result is whatever
     * the engine's sort happens to do with it. Returning 0 for a genuine tie is what makes this
     * stable across builds.
     */
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return leadRank(a.slug) - leadRank(b.slug);
    });
}

/**
 * Published posts only — every LISTING loads this, so a draft is in no index, no feed and no
 * related-posts block (`publication.ts`, consequence 3).
 */
export const publishedPosts = (): Post[] => all().filter((p) => !p.draft);

/**
 * Every post, draft included — for the POST ROUTE and nothing else.
 *
 * A draft is built at its own URL carrying `noindex, nofollow` so the person whose name is on a
 * regulatory claim can read it before it ships. It used to get no route at all, which left `next dev`
 * on somebody's laptop as the only way to review one; `publication.ts` records why that reversed.
 *
 * Never call this from a listing. `publishedPosts` is what a listing wants, and the two names are
 * deliberately not interchangeable.
 */
export const allPostsIncludingDrafts = (): Post[] => all();

/** Count of drafts, for the notice on the index. The COUNT is public; the content is not. */
export const draftCount = (): number => all().filter((p) => p.draft).length;

export const postBySlug = (slug: string): Post | undefined =>
  publishedPosts().find((p) => p.slug === slug);

/** The post at this slug whether or not it is published — for the post route's own lookup. */
export const anyPostBySlug = (slug: string): Post | undefined =>
  all().find((p) => p.slug === slug);

/**
 * The hand-picked reading list, resolved to posts — PUBLISHED ones only.
 *
 * `postBySlug` rather than `anyPostBySlug`, and that is the whole point: this list renders as links
 * on a live page, so it is a listing under `publication.ts` consequence 3. A draft named here drops
 * out silently rather than becoming a crawl path into something nobody has signed off.
 *
 * A misspelt slug drops out the same way, which is why `tests/site.test.ts` checks that every
 * published post's list resolves to the same number of entries it names. Silence is right at
 * runtime and wrong at build time.
 */
export function readingList(p: Post): Post[] {
  return p.related.map((s) => postBySlug(s)).filter((x): x is Post => Boolean(x));
}

/**
 * The FAQ pairs out of a post body, for FAQPage structured data.
 *
 * Read from the prose rather than duplicated in frontmatter, so the questions a reader sees and the
 * questions a search engine is told about cannot differ — the failure mode of hand-maintained
 * structured data is that it slowly stops describing the page it sits on, and Google treats that as
 * a reason to ignore all of it.
 *
 * The convention is a `## Frequently asked questions` heading followed by `### question` blocks.
 */
export function postFaqs(body: string): { q: string; a: string }[] {
  const i = body.search(/^##\s+Frequently asked questions\s*$/im);
  if (i < 0) return [];
  // Past the heading line before splitting: slicing FROM the heading and then splitting on the
  // heading pattern makes the first piece the empty string before it, and the section is lost.
  const after = body.slice(i).replace(/^[^\n]*\n/, "");
  const section = after.split(/^##\s+(?!#)/m)[0];
  const out: { q: string; a: string }[] = [];
  const parts = section.split(/^###\s+/m).slice(1);
  for (const part of parts) {
    const [head, ...rest] = part.split("\n");
    const answer = plainText(rest.join(" "));
    if (head?.trim() && answer) out.push({ q: plainText(head), a: answer });
  }
  /*
   * The older posts write the question as a bold line of its own and the answer under it, with no
   * `###`. Those blocks are just as visible on the page and were being marked up as nothing.
   */
  if (!out.length) {
    const bold = section.split(/^\*\*(.+?)\*\*[ \t]*$/m);
    for (let j = 1; j + 1 < bold.length; j += 2) {
      const answer = plainText(bold[j + 1].replace(/\n/g, " "));
      if (bold[j].trim() && answer) out.push({ q: plainText(bold[j]), a: answer });
    }
  }
  return out;
}

/**
 * MARKDOWN OFF, for text that goes somewhere markdown is not read.
 *
 * `postFaqs` feeds `acceptedAnswer.text` in the FAQPage structured data, and it used to hand over
 * the raw markdown — so an answer containing a link shipped
 * `… it is what [provisioning is computed on](/blog/nbfc-provisioning-worked-examples/).` to Google,
 * brackets, parentheses, URL and all, and `**not**` shipped its asterisks. Measured across the
 * build: **sixty of sixty-three posts** were doing it, fifty-four of them written long before the
 * sprint that found it.
 *
 * It is not a cosmetic bug. That string is the answer an answer engine may read aloud or lift into
 * a result, and a URL embedded mid-sentence in it is both noise and a reason to discount the block.
 * The visible page was never affected — it renders through `renderMarkdown` — which is exactly why
 * this survived: nobody reading the page could see it.
 *
 * Deliberately a stripper rather than a renderer. The destination is a JSON string field that must
 * not contain markup of any kind, so the link's LABEL is the right output and the href is dropped:
 * structured data has no business carrying navigation.
 */
function plainText(md: string): string {
  return md
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // a link becomes its label; the href is dropped
    .replace(/`([^`]+)`/g, "$1") // code spans
    .replace(/\*\*([^*]+)\*\*/g, "$1") // bold
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1$2") // emphasis, not a bare asterisk
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Up to three posts to read next.
 *
 * Category first, because on this site the category IS the topic — a reader on a penal-charges
 * post wants the other Regulatory pieces, not the most recent thing published. Topped up with
 * recent posts only when a category is too small to fill three, so a one-post category still gets
 * a block rather than a gap.
 *
 * Never itself, and the order is stable across builds: `publishedPosts()` is already sorted by
 * date, so two builds of the same content link to the same three articles.
 */
export function relatedPosts(slug: string, limit = 3): Post[] {
  const all = publishedPosts();
  const self = all.find((p) => p.slug === slug);
  if (!self) return [];
  const others = all.filter((p) => p.slug !== slug);
  const sameTopic = others.filter((p) => p.category === self.category);
  const rest = others.filter((p) => p.category !== self.category);
  return [...sameTopic, ...rest].slice(0, limit);
}
