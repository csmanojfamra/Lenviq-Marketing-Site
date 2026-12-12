import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, sep, resolve, relative } from "node:path";
import { execSync } from "node:child_process";
import { stripComments } from "./helpers/every-match";
import { intentMap } from "../src/lib/seo-intent";
import sitemap from "../src/app/sitemap";
import { COMPANY } from "../src/lib/site";
import { TOOLS, toolsMenu } from "../src/lib/tools";
import { autolinkGlossary } from "../src/lib/autolink";

/**
 * The marketing site, checked from the product's suite because that is the gate that runs.
 *
 * Two properties carry the risk here and get the attention: **a draft must not ship**, and **there
 * is no .com**. The first because one wrong regulatory claim published under a practising CA and
 * CS's company name costs more credibility than five correct posts earn. The second because "we
 * all know that" is exactly how a wrong domain reaches a prospect's browser bar.
 */
const SITE = join(__dirname, "..");
const src = (p: string) => readFileSync(join(SITE, p), "utf8");

describe("the site is its own application", () => {
  it("is its own package, reaching into no other repository", () => {
    const pkg = JSON.parse(src("package.json"));
    expect(pkg.name).toBe("lenviq-marketing-site");
    // The whole point of the split: the build must not climb out of this checkout.
    expect(pkg.scripts.prebuild).not.toMatch(/cd \.\./);
  });

  it("statically exports, and ships no authentication or database access", () => {
    expect(src("next.config.mjs")).toMatch(/output: "export"/);
    const pkg = JSON.parse(src("package.json"));
    for (const dep of ["@prisma/client", "prisma", "bcrypt", "ioredis", "bullmq"]) {
      expect(pkg.dependencies?.[dep], `${dep} must not be a site dependency`).toBeUndefined();
    }
  });

  it("carries its own brand sources, so a fresh clone builds with nothing else", () => {
    // This is why the repository is independent rather than a folder: `npm ci && npm run build`
    // from a clean checkout has to work. brand/ is what the prebuild syncs from.
    for (const f of ["brand/public/favicon.svg", "brand/tokens.css", "brand/fonts/fonts.css"]) {
      expect(existsSync(join(SITE, f)), f + " missing — the build is not standalone without it").toBe(true);
    }
  });
});

describe("the domain is written down once", () => {
  const site = src("src/lib/site.ts");

  it("there is one constant and it is lenviq.in", () => {
    expect(site).toMatch(/url: "https:\/\/lenviq\.in"/);
    expect(site).toMatch(/appUrl: "https:\/\/app\.lenviq\.in"/);
  });

  it("no page hard-codes a domain", () => {
    // Canonical URLs, OG URLs and the sitemap all read from the constant, so a future change is
    // one value rather than twenty — and the sitemap cannot disagree with the canonical tag.
    for (const f of walk(join(SITE, "src"))) {
      const text = stripComments(readFileSync(f, "utf8"));
      if (f.endsWith("lib/site.ts")) continue;
      expect(text, `${f} hard-codes a domain`).not.toMatch(/https:\/\/(www\.)?lenviq\./);
    }
  });

  it("there is no .com, anywhere", () => {
    for (const f of [...walk(join(SITE, "src")), ...walk(join(SITE, "content"))]) {
      expect(readFileSync(f, "utf8"), `${f} references a .com`).not.toMatch(/lenviq\.com/i);
    }
  });

  it("every Login affordance points at the product", () => {
    const header = src("src/components/site-header.tsx");
    expect(header).toMatch(/href=\{SITE\.appUrl\}/);
    expect(src("src/components/site-footer.tsx")).toMatch(/href=\{SITE\.appUrl\}/);
  });
});

describe("a draft does not ship", () => {
  const posts = readdirSync(join(SITE, "content/blog")).filter((f) => f.endsWith(".md"));

  it("every post is explicitly one or the other — never silent", () => {
    // A post with no `draft` line would be loaded as published by default, which is the wrong
    // default for regulatory writing.
    expect(posts.length).toBeGreaterThanOrEqual(5);
    for (const f of posts) {
      expect(src(`content/blog/${f}`), `${f} does not declare draft:`).toMatch(/^draft: (true|false)$/m);
    }
  });

  it("every published post cites a source that can be opened", () => {
    // The five were verified against the RBI notifications before publication, and two of them
    // were WRONG at draft stage: the KFS circular was cited as RBI/2023-24/122 when it is
    // RBI/2024-25/18, and the penal-charge transition dates had been extended by a later circular.
    // A citation nobody can click is a citation nobody checks.
    for (const f of posts) {
      const text = src(`content/blog/${f}`);
      if (/^draft: true$/m.test(text)) continue;
      const regulatory = /Companies Act|PMLA|RBI\/|DOR\.|DoR\./.test(text);
      if (!regulatory) continue;
      /*
       * STATE ACTS COUNT TOO, and the guard said otherwise until three of them were written.
       *
       * It was shaped when every regulatory post here was an RBI one, so it accepted only an
       * rbi.org.in link. The money-lending pages cite the Tamil Nadu, Kerala and Bengal Acts, whose
       * published copies live on state and legislature sites — a primary source, openable, and
       * exactly what this test is for. The rule is "a citation nobody can click is a citation
       * nobody checks", not "the source must be the Reserve Bank's".
       */
      expect(text, `${f} makes a regulatory claim with no linked source`)
        .toMatch(/\]\(https:\/\/(www\.)?(rbi(docs)?\.org\.in|cra\.tn\.gov\.in|prsindia\.org|indiacode\.nic\.in|cdn\.s3waas\.gov\.in)\/|Companies Act, 2013|Prevention of Money-laundering Act, 2002/);
    }
  });

  it("no published post still carries its unreviewed banner", () => {
    for (const f of posts) {
      const text = src(`content/blog/${f}`);
      if (/^draft: false$/m.test(text)) {
        expect(text, `${f} is published but still says it is not`).not.toMatch(/not reviewed, not published/);
      }
    }
  });

  /**
   * THESE TWO USED TO ASSERT THAT A DRAFT GETS NO PAGE AT ALL.
   *
   * That was the mechanism until Sprint SEO-3 §1(c), and it was stronger against accidental
   * indexing — there was no HTML to index. It was also unreviewable: the only way to read a draft
   * was `next dev` on somebody's laptop, so the person whose name goes on a regulatory claim could
   * not read it before it shipped, and seven pages went live unreviewed through that gap.
   *
   * A draft is now BUILT at its own URL carrying `noindex, nofollow`, and the other three
   * consequences are what hold it out of the index. So these assert the new mechanism with the same
   * rigour, rather than being deleted — `publication.ts` carries the reasoning in full.
   */
  it("the published filter is still the only loader a LISTING uses", () => {
    const content = stripComments(src("src/lib/content.ts"));
    expect(content).toMatch(/publishedPosts = \(\): Post\[\] => all\(\)\.filter\(\(p\) => !p\.draft\)/);
    // The sitemap is a listing: a draft must not be offered to a search engine.
    // It is built from `livePages()` (lib/site-index), and that list reads only the published loaders.
    expect(stripComments(src("src/app/sitemap.ts"))).toMatch(/livePages\(\)/);
    const index = stripComments(src("src/lib/site-index.ts"));
    expect(index).toMatch(/publishedPosts\(\)/);
    expect(index).toMatch(/publishedHelp\(\)/);
    expect(index).toMatch(/publishedCommercial\(/);
    expect(index).toMatch(/publishedRoutes\(\)/);
    expect(index).not.toMatch(/allPostsIncludingDrafts|allHelpIncludingDrafts|allCommercial|everyCommercialPage|ROUTE_PAGES/);
    // The index, the related-posts block and the authors page all read the same filter.
    expect(stripComments(src("src/app/blog/page.tsx"))).toMatch(/publishedPosts\(\)/);
    expect(content).toMatch(/relatedPosts[\s\S]{0,400}publishedPosts\(\)/);
  });

  it("a draft is built at its own URL, and says so in its robots tag", () => {
    /*
     * The route generates a param for every post including drafts — that is consequence 4,
     * reachable for review. Consequence 2 is that the SAME front-matter field produces the tag,
     * passed to `pageMetadata` as `excluded` rather than hand-written beside it, so a page cannot
     * be a draft in the sitemap and indexable in its own head.
     */
    const route = stripComments(src("src/app/blog/[slug]/page.tsx"));
    expect(route).toMatch(/generateStaticParams\(\)[\s\S]{0,160}allPostsIncludingDrafts\(\)/);
    expect(route).toMatch(/excluded: p\.draft/);
    // And a reviewer can tell by looking at the page, not by reading its source.
    expect(route).toMatch(/Draft — pending review/);
  });

  it("there is exactly one place a noindex is emitted", () => {
    /*
     * The gate is worth nothing if a page can opt itself out by hand. `pageMetadata` reads the one
     * field — front matter for a content file, `ROUTE_PAGES` for a hand-written page — so the
     * sitemap and the tag cannot disagree.
     */
    const seo = stripComments(src("src/lib/seo.ts"));
    expect(seo).toMatch(/isExcludedRoute\(m\.path\)/);
    expect(seo).toMatch(/robots: HELD_BACK_ROBOTS/);

    // Nothing else may write a robots object. `layout.tsx` sets the site-wide default, and the
    // renamed-slug redirect shim is a deliberate exception that carries its reason in place.
    const ALLOWED = ["src/app/layout.tsx", "src/lib/publication.ts", "src/lib/seo.ts",
                     "src/app/blog/interest-in-paise-not-float/page.tsx", "src/app/preview/[slug]/page.tsx"];
    const offenders = walkExt(join(SITE, "src"), /\.tsx?$/)
      .filter((f) => /robots:\s*\{/.test(stripComments(readFileSync(f, "utf8"))))
      .map((f) => relative(SITE, f).split(sep).join("/"))
      .filter((rel) => !ALLOWED.includes(rel));
    expect(offenders, "emit noindex through pageMetadata, not by hand").toEqual([]);
  });

  it("a listing that points at posts by hand still honours the field", () => {
    /*
     * Found by the §1(c) negative control, not by reading the code: a post flipped to `draft`
     * vanished from the blog index, the authors page and five related-posts blocks, and went on
     * being linked from a tool's further-reading block, whose hrefs are literal strings in
     * `TOOLS[].reading`. That is a crawl path into unreviewed content.
     */
    const toolPage = stripComments(src("src/components/tools/tool-page.tsx"));
    expect(toolPage).toMatch(/postBySlug/);
    expect(toolPage, "the block must render the filtered list, not tool.reading").not.toMatch(/\{tool\.reading\.map/);
  });

  it("the legal pages carry the reviewed documents, not a transcription of them", () => {
    /**
     * These two used to assert the opposite: a draft notice, a `noindex`, and an entry in the
     * robots disallow list. That was right while nothing had been reviewed, and both were removed
     * together when the reviewed Terms of Service and Privacy Policy were published — lifting a
     * `noindex` while leaving a `Disallow` behind would have left the URLs indexable but
     * unreadable, since a crawler that obeys the disallow never fetches the page and so never
     * reads the tag.
     *
     * What is asserted now is the property that replaced it: the pages RENDER the converted
     * documents rather than a hand-written summary, because a page that has drifted from the
     * document it purports to reproduce is worse than no page at all — a customer relies on it.
     */
    for (const p of ["privacy", "terms"]) {
      const page = src(`src/app/${p}/page.tsx`);
      expect(page, `${p} should render the converted document`).toMatch(/legalDoc\(/);
      const shipped = stripComments(page);
      expect(shipped, `${p} should no longer be marked a draft`).not.toMatch(/Draft — pending legal review/);
      expect(shipped, `${p} should no longer be noindex`).not.toMatch(/robots: \{ index: false/);
    }
    // Generated, never typed: the next revision arrives as a .docx and is re-imported.
    expect(existsSync(join(SITE, "content/legal/terms.md")), "run node scripts/import-legal.mjs").toBe(true);
    expect(existsSync(join(SITE, "content/legal/privacy.md"))).toBe(true);
  });

  it("the site is indexable, and nothing is excluded any more", () => {
    expect(src("src/app/layout.tsx")).toMatch(/robots: \{ index: true, follow: true \}/);
    const robots = src("src/app/robots.ts");
    expect(robots, "the blanket disallow should be gone").not.toMatch(/disallow: \["\/"/);
    expect(robots, "the two drafts became real documents").not.toMatch(/disallow: \["\/privacy\/", "\/terms\/"\]/);
    /*
     * And they are now offered to search, which is the other half of the same change.
     *
     * Asserted against the GENERATED sitemap rather than a literal in `sitemap.ts`. The paths moved
     * into `ROUTE_PAGES` when route pages gained a publication state, and a test that greps the
     * generator's source for a string breaks on a refactor while saying nothing about the output.
     */
    const listed = new Set(sitemap().map((e) => new URL(e.url).pathname));
    expect(listed.has("/privacy/")).toBe(true);
    expect(listed.has("/terms/")).toBe(true);
  });
});

describe("nothing is claimed that cannot be checked", () => {
  /**
   * The built HTML — what actually reaches a reader — not the source.
   *
   * Scanning source flagged the comments that EXPLAIN why counters and testimonials are forbidden,
   * which is the check failing on its own rationale. The output has no comments and no rationale;
   * it has only what ships.
   */
  const OUT = join(SITE, "out");
  /**
   * The MARKETING output — the legal pages are excluded, and the reason is the same one that made
   * this read output rather than source.
   *
   * Scanning source flagged the comments that EXPLAIN why counters and testimonials are forbidden.
   * Scanning the legal pages flags the contract clauses that FORBID them: clause 19.5 says neither
   * party may use the other's name in a case study without consent, and Schedule B says Fastlegal
   * gives no uptime commitment. Both are the opposite of the claim being guarded against, and both
   * are quotations from a reviewed document that this repository must not be editing to satisfy a
   * regex.
   *
   * The guard is about what the site CLAIMS. A contract disclaiming a claim is not one.
   */
  const LEGAL = ["/privacy/", "/terms/"];
  const html = existsSync(OUT)
    ? walkExt(OUT, /\.html$/)
        .filter((f) => !LEGAL.some((l) => f.includes(l.replace(/\//g, sep))))
        .map((f) => readFileSync(f, "utf8"))
        .join("\n")
    : null;

  it("no counters, no adoption claims", () => {
    // "trusted by 50+ NBFCs", "₹X crore processed", an uptime figure — none of it is measured, so
    // none of it appears. An animated counter is the same claim with more emphasis.
    expect(html, "run `npm run build` in site/ — this checks the OUTPUT").not.toBeNull();
    expect(html!).not.toMatch(/trusted by\s*\d|\d+\+\s*(NBFC|lender|customer)|uptime|crore (processed|disbursed)/i);
  });

  it("no testimonials, logos or case studies", () => {
    expect(html!).not.toMatch(/testimonial|case stud|as featured in|our customers include/i);
  });

  /**
   * A registration number is blank, or it is the real one — never an approximation.
   *
   * This used to assert the CIN stayed empty, which was right while nobody had it. It is known now
   * and printed on three pages, so the guard moves to the thing it was actually protecting: the
   * number in `site.ts` must be a well-formed CIN AND must be the same one the legal documents
   * state. A prospect checks it against the MCA register, and a site that quotes two different CINs
   * is worse than one that quotes none.
   */
  it("states a registration number only where it is the real one", () => {
    const site = src("src/lib/site.ts");
    const cin = /cin: "([^"]*)"/.exec(site)?.[1] ?? "";
    const gstin = /gstin: "([^"]*)"/.exec(site)?.[1] ?? "";

    if (cin) {
      expect(cin, "not a well-formed CIN").toMatch(/^[UL]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/);
      for (const doc of ["privacy", "terms", "subscription-agreement"]) {
        const legal = readFileSync(join(SITE, `content/legal/${doc}.md`), "utf8");
        expect(legal.includes(cin), `${doc}.md states a different CIN`).toBe(true);
      }
    }
    // Still genuinely unknown. Blank, and nothing on any page apologising for its absence.
    expect(gstin).toBe("");

    /*
     * And where a real number exists, it is in the footer — on every page, unadorned, which is
     * where Razorpay, Clear and Khatabook all keep theirs. It spent one deploy as a section on the
     * About page with a sentence explaining why it was not in the footer, which no comparable
     * company does.
     */
    const footer = src("src/components/site-footer.tsx");
    expect(footer).toContain("COMPANY.cin");
    expect(footer).toContain("COMPANY.registeredOffice");
    const about = readFileSync(join(SITE, "src/app/about/page.tsx"), "utf8");
    expect(about).not.toContain("GSTIN");
    expect(about, "the About page explains its own layout to the reader").not.toMatch(
      /footer nobody reads|which is why these are here/,
    );
  });

  it("the contact CTA delivers somewhere, rather than discarding what it is given", () => {
    // A form posting nowhere is the same defect as a "Forgot password?" link for a flow that does
    // not exist, except that here it costs a real prospect.
    const contact = src("src/app/contact/page.tsx");
    expect(contact).toMatch(/mailto:\$\{COMPANY\.email\}/);
    expect(stripComments(contact)).not.toMatch(/<form/);
  });
});

describe("signup asks for a code, and never swallows what was typed", () => {
  const form = src("src/components/signup-form.tsx");
  const page = src("src/app/signup/page.tsx");

  it("posts to the product's API through the one constant that holds a domain", () => {
    // The site is a static export with no server, so the form calls the product cross-origin. The
    // domain still may not be written here — `SITE.appUrl` is the single place it lives.
    expect(form).toMatch(/SITE\.appUrl.*api\/public\/signup/);
    expect(stripComments(form)).not.toMatch(/https:\/\/(www\.)?lenviq\./);
  });

  it("there are three steps and the middle one is the code", () => {
    // A signup that creates the account before the address is proved is a queue anybody can fill
    // with somebody else's company name.
    expect(form).toMatch(/"details" \| "code" \| "done"/);
    for (const path of ["start", "verify", "resend"]) {
      expect(form, `the ${path} call is missing`).toContain(`post("${path}"`);
    }
  });

  it("a failed call hands the reader their content back rather than losing it", () => {
    // The same rule the demo form follows: a form that discards a submission costs a real prospect
    // and nobody ever finds out.
    expect(form).toMatch(/sendByEmail/);
    expect(form).toMatch(/mailto:\$\{COMPANY\.email\}/);
    expect(form).toMatch(/Nothing you typed is lost/);
  });

  it("carries a honeypot that a person cannot fill", () => {
    expect(form).toMatch(/name="website"/);
    expect(form).toMatch(/tabIndex=\{-1\}/);
  });

  it("the page delegates the form, as the contact page does", () => {
    // Pages stay server components; only the form is a client one. Same shape as /contact/.
    expect(stripComments(page)).not.toMatch(/<form/);
    expect(page).toMatch(/<SignupForm \/>/);
  });

  it("it is reachable and indexed", () => {
    // The generated sitemap, not a literal in its source — see the note on /privacy/ above.
    expect(new Set(sitemap().map((e) => new URL(e.url).pathname)).has("/signup/")).toBe(true);
    expect(src("src/components/site-header.tsx")).toMatch(/href="\/signup\/"/);
    expect(src("src/components/site-nav.tsx")).toMatch(/href="\/signup\/"/);
  });
});

describe("the forms do not assume the visitor is an NBFC", () => {
  const signup = src("src/components/signup-form.tsx");
  const demo = src("src/components/demo-form.tsx");

  /**
   * A lending platform's customer is not always an NBFC — an HFC, a co-operative society, a Nidhi
   * company or a fintech running a book are all people this is built for. Asking for "NBFC name"
   * at the first question, and for an RBI Certificate of Registration further down, tells every
   * one of them the software is not for them before they have typed anything.
   */
  it("asks for a company or institution, not an NBFC", () => {
    // Comments stripped: the code must not ASK it. The comments above each field explain why the
    // wording changed, and asserting on prose would forbid recording the decision.
    for (const [name, form] of [["signup", signup], ["demo", demo]] as const) {
      const code = stripComments(form);
      expect(code, `${name} form still asks for an NBFC name`).not.toMatch(/NBFC name/);
      expect(code, `${name} form still says "registered with the RBI"`).not.toMatch(/registered with the RBI/);
      expect(code).toMatch(/Company \/ institution name/);
    }
  });

  it("does not ask for a registration only one kind of lender holds", () => {
    // The RBI CoR. Whatever registration an applicant has is a question for the review call.
    expect(stripComments(signup)).not.toMatch(/rbiCorNumber|RBI CoR/);
  });

  it("the signup form asks four required things and no book size", () => {
    // Four required fields is already the most a first request should ask for. Scale is a
    // question for the conversation, not a gate on getting an account.
    expect(stripComments(signup)).not.toMatch(/portfolioSizeRange|Active loan accounts/);
    const required = [...stripComments(signup).matchAll(/<span className="text-cta">\*<\/span>/g)];
    expect(required).toHaveLength(4);
  });
});

describe("motion has an off switch that leaves the page complete", () => {
  const css = src("src/app/globals.css");

  it("the hidden starting state is gated on reduced-motion AND on JavaScript having run", () => {
    // Content that only appears after an animation is content that does not exist for that reader.
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)/);
    expect(css).toMatch(/\.js \.reveal \{/);
    expect(src("src/app/layout.tsx")).toMatch(/classList\.add\("js"\)/);
  });

  it("transform and opacity only — nothing that triggers layout", () => {
    const transitions = [...css.matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1]);
    for (const t of transitions) {
      expect(t, `animates a layout property: ${t}`).not.toMatch(/\b(width|height|top|left|margin|padding)\b/);
    }
  });

  it("nothing loops", () => {
    expect(css).not.toMatch(/animation-iteration-count:\s*infinite|infinite/);
  });

  it("a jump down the page still reveals what it skipped", () => {
    // Measured: scrolling in 500px jumps left ten of twenty-eight sections permanently hidden,
    // because IntersectionObserver fires on a CHANGE of state and an element can go from below the
    // viewport to above it between two frames.
    const reveal = stripComments(src("src/components/reveal.tsx"));
    expect(reveal).toMatch(/getBoundingClientRect\(\)\.top < window\.innerHeight/);
    expect(reveal).toMatch(/threshold: 0,/);
  });

  it("a reveal never replays", () => {
    const reveal = stripComments(src("src/components/reveal.tsx"));
    expect(reveal).toMatch(/observer\?\.unobserve\(el\)/);
  });
});

/** Every .ts/.tsx/.md under a directory. */
const walk = (dir: string) => walkExt(dir, /\.(ts|tsx|md)$/);

function walkExt(dir: string, re: RegExp): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return walkExt(p, re);
    return re.test(e.name) ? [p] : [];
  });
}

/**
 * The build stamp.
 *
 * Added after three commits sat undeployed while the site served an earlier one with nothing
 * anywhere saying so. A stale site is not a broken site — it is an older correct site — which is
 * exactly why it goes unnoticed, and why the stamp has to be asserted rather than assumed present.
 */
describe("a running site can say which version it is", () => {
  it("the stamp is generated before every build and dev run", () => {
    const pkg = JSON.parse(src("package.json"));
    expect(pkg.scripts.prebuild).toMatch(/build-stamp/);
    expect(pkg.scripts.predev, "dev would break on the missing import without this").toMatch(/build-stamp/);
  });

  it("it degrades rather than failing the build", () => {
    // A deploy from a tarball has no git history. A stamp that breaks that build would be worse
    // than no stamp at all.
    const stamp = src("scripts/build-stamp.mjs");
    expect(stamp).toMatch(/catch \{\s*return fallback;/);
    expect(stamp).toMatch(/"unknown"/);
  });

  it("it records a build from a dirty tree as dirty", () => {
    // Such a build is not the commit it claims to be, and the stamp saying so is the whole point.
    expect(src("scripts/build-stamp.mjs")).toMatch(/dirty = git\("status --porcelain", ""\) !== ""/);
  });

  it("and reaches the page as well as the file", () => {
    // The JSON answers curl; the meta tag answers "which version is this tab showing".
    expect(src("src/app/layout.tsx")).toMatch(/<meta name="build-commit" content=\{BUILD\.shortCommit\}/);
    expect(src("scripts/build-stamp.mjs")).toMatch(/public\/build-info\.json/);
  });

  it("every entry point generates the stamp before it needs it", () => {
    /**
     * This broke CI, and it passed locally for the reason such things always do: a previous build
     * had left the generated file lying around, so the missing-module error only appeared on a
     * clean checkout. The layout imports the stamp, the stamp is gitignored, and anything that
     * typechecks or tests must therefore produce it first.
     */
    const pkg = JSON.parse(src("package.json"));
    for (const s of ["prebuild", "predev", "pretest", "typecheck"]) {
      expect(pkg.scripts[s], `${s} must generate the stamp`).toMatch(/build-stamp/);
    }
    // And CI must go through the script rather than calling tsc directly.
    const ci = src(".github/workflows/ci.yml");
    expect(ci).toMatch(/run: npm run typecheck/);
    expect(ci, "a bare tsc runs before the stamp exists").not.toMatch(/run: npx tsc --noEmit/);
  });

  it("NEGATIVE CONTROL — the generated file is never committed", () => {
    // It changes on every build. Committed, it would make every tree dirty and every stamp lie.
    const ignore = src(".gitignore");
    expect(ignore).toMatch(/build-info\.generated\.ts/);
    expect(ignore).toMatch(/build-info\.json/);
  });
});

/**
 * The one-line descriptor, pinned at this end too.
 *
 * It lives in two repositories because the site is a standalone static export (SITE-2), so nothing
 * can enforce that both copies agree — except a test at each end that names the same string. If
 * somebody changes one, this fails and says which.
 */
describe("one descriptor, and the product uses the same words", () => {
  const EXPECTED = "Loan origination, servicing and accounting for NBFCs";
  // `SITE` in this file is the repository path, so the config is read the way everything else here
  // reads source: as text.
  const config = src("src/lib/site.ts");
  const tagline = config.match(/\n\s*tagline:\s*"([^"]+)"/)?.[1] ?? "";

  it("is the string the product's email shell also uses", () => {
    expect(tagline).toBe(EXPECTED);
  });

  it("says nothing twice, and nothing the reader already knows", () => {
    const t = tagline.toLowerCase();
    // The old line was "Lending platform for Indian NBFCs — …": lending/lenders repeated,
    // "platform" said nothing, and "Indian" told an Indian NBFC something it knew.
    expect(t).not.toContain("platform");
    expect(t).not.toContain("indian");
    expect((t.match(/lend/g) ?? []).length).toBeLessThanOrEqual(1);
  });

  it("reaches the meta description and the share card from that one constant", () => {
    expect(src("src/app/layout.tsx")).toContain("SITE.tagline");
    // The OG card is generated from the same string, not typed again.
    const brand = src("scripts/build-brand.mjs");
    expect(brand).toContain("SITE.tagline from src/lib/site.ts");
    expect(brand).not.toMatch(/Lending platform for Indian NBFCs\s*\n\s*<\/p>/);
  });
});

/**
 * A page's title, its canonical and its `og:url` are one fact, so one function states them.
 *
 * All three had drifted, and none of it was visible without reading the built HTML:
 *
 * - Six pages ended their own title with `— Lenviq` while `layout.tsx` was already appending
 *   `· Lenviq`, so they shipped as `… — Lenviq · Lenviq`.
 * - Forty pages inherited `openGraph.url` from the root layout and told every crawler they were the
 *   home page. A canonical and an `og:url` that disagree is a duplicate-content signal.
 * - Thirty-eight pages overrode `openGraph` and lost `images` with it, because Next merges metadata
 *   per key rather than per field. Every share of a blog post rendered a blank card.
 *
 * These tests do not re-check the HTML — they check that no page can state those facts any way
 * except through `pageMetadata`, which is the property that makes the HTML right.
 */
describe("one page, one identity", () => {
  /**
   * `/preview/` is excluded, and only this one exclusion exists.
   *
   * `pageMetadata()` states a page's canonical URL and its `og:url`. A preview has neither — it is
   * never built, never in the sitemap and has no live address — so putting it through the helper
   * would have it declare a canonical for a URL that does not resolve. It carries `noindex`
   * instead, and the preceding describe block asserts it never reaches the build at all.
   */
  const pages = walkExt(join(SITE, "src/app"), /^page\.tsx$/).filter(
    (f) => !f.includes(`${sep}preview${sep}`),
  );

  it("finds the pages at all", () => {
    expect(pages.length).toBeGreaterThan(10);
  });

  it("every page builds its metadata through the one helper", () => {
    for (const f of pages) {
      const text = stripComments(readFileSync(f, "utf8"));
      if (!/\bmetadata\b|generateMetadata/.test(text)) continue;
      expect(text, `${f} declares metadata without pageMetadata()`).toContain("pageMetadata(");
    }
  });

  it("no page hand-writes a canonical or an og:url beside it", () => {
    for (const f of pages) {
      const text = stripComments(readFileSync(f, "utf8"));
      expect(text, `${f} sets alternates directly — pageMetadata owns that`).not.toMatch(/alternates:\s*\{/);
      expect(text, `${f} sets openGraph directly — pageMetadata owns that`).not.toMatch(/openGraph:\s*\{/);
    }
  });

  it("no title appends the brand the template is already appending", () => {
    // `layout.tsx` holds `template: "%s · Lenviq"`. A page that also names the product doubles it.
    // The home page is exempt: a title template does not apply to its own segment, only to
    // children, so `app/page.tsx` has to carry the brand itself.
    for (const f of pages) {
      if (f.endsWith(join("src", "app", "page.tsx"))) continue;
      const text = stripComments(readFileSync(f, "utf8"));
      const title = text.match(/\n\s*title:\s*"([^"]+)"/)?.[1];
      if (!title) continue;
      expect(title, `${f} title already says Lenviq; the template appends it again`).not.toMatch(/Lenviq/);
    }
  });

  it("the template is still the thing that appends it", () => {
    expect(src("src/app/layout.tsx")).toMatch(/template:\s*`%s · \$\{SITE\.name\}`/);
  });
});

/**
 * A meta description is not a ranking factor. It is the only sales copy in a search result, which
 * is why it has to finish its sentence: thirty-three posts shipped between 162 and 301 characters
 * and every one was cut off mid-clause.
 *
 * `metaDescription` exists separately from `description` because the two have different jobs — the
 * standfirst on the index page is written to be read, and is allowed to be longer.
 */
describe("every description fits in a search result", () => {
  const LIMIT = 160;

  it("no blog post's search line overruns", () => {
    const dir = join(SITE, "content/blog");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
      const raw = readFileSync(join(dir, file), "utf8");
      const meta = raw.match(/\nmetaDescription: "([^"]+)"/)?.[1]
        ?? raw.match(/\ndescription: "([^"]+)"/)?.[1]
        ?? "";
      expect(meta.length, `${file}: ${meta.length} characters`).toBeLessThanOrEqual(LIMIT);
    }
  });

  it("no page's description overruns either", () => {
    for (const f of walkExt(join(SITE, "src/app"), /^page\.tsx$/)) {
      const text = stripComments(readFileSync(f, "utf8"));
      for (const m of text.matchAll(/\n\s*description:\s*\n?\s*"([^"]+)"/g)) {
        expect(m[1].length, `${f}: ${m[1].length} characters`).toBeLessThanOrEqual(LIMIT);
      }
    }
  });
});

/**
 * The tokens are one file in two repositories, and until now nothing watched the seam.
 *
 * `brand/tokens.css` is the single source WITHIN each repository — `design-tokens.test.ts` in the
 * product and the brand test here both assert that no application stylesheet declares a colour of
 * its own. Neither asserts the thing that actually matters across the split: that the product's
 * copy and the site's copy are the SAME FILE. They are identical today because somebody kept them
 * so by hand, which is the arrangement this codebase has been bitten by six times — role code
 * versus name, the permission string, three copies of `scopeSql()`, two money formatters that
 * genuinely disagreed. Every time, all copies were correct until one changed.
 *
 * A published package for eleven kilobytes of custom properties needs versioning, publishing and a
 * resolution story in two build systems; a submodule needs everyone to remember `--recurse`. The
 * lightest thing that FAILS LOUDLY is a digest pinned at both ends — the same pattern this suite
 * already uses for the one-line descriptor, which is shared across the same seam for the same
 * reason.
 *
 * When the palette legitimately changes: edit `brand/tokens.css`, copy it to the other repository,
 * run either suite, and paste the digest it prints into BOTH files. The failure is the point — it
 * makes a one-sided change impossible to land quietly.
 */
describe("the palette is the same file in both repositories", () => {
  /** sha256 of brand/tokens.css. The identical constant lives in fintrustsuite's design-tokens.test.ts. */
  const TOKENS_SHA256 = "6794fa90b17d30cadf4660458cb9011591e6695c88112a5b39495e78c734490a";

  it("matches the digest the product also pins", () => {
    const actual = createHash("sha256").update(readFileSync(join(SITE, "brand/tokens.css"))).digest("hex");
    expect(
      actual,
      "brand/tokens.css changed. Copy it to the other repository and update TOKENS_SHA256 in BOTH test files — " +
        `the new digest is ${actual}`,
    ).toBe(TOKENS_SHA256);
  });

  it("and the site's stylesheet still declares no colour of its own", () => {
    // The within-repo half of the same rule: a stylesheet allowed one exception acquires a second.
    const generated = readFileSync(join(SITE, "src/styles/tokens.generated.css"), "utf8");
    expect(generated).toMatch(/GENERATED by scripts\/sync-brand\.mjs/);
    const own = [...stripComments(src("src/app/globals.css")).matchAll(/^\s*(--color-[\w-]+)\s*:/gm)].map((m) => m[1]);
    expect(own, "a token crept into globals.css — put it in brand/tokens.css").toEqual([]);
  });
});

/**
 * The intent map is the thing that stops two pages answering the same query.
 *
 * A keyword map kept in a document is correct the day it is written and wrong by the third new
 * page, because nothing connects it to the routes. These two tests are the connection: a page with
 * no stated intent fails the suite, and two pages claiming the same primary keyword fail it by
 * name. Cannibalisation is not hypothetical here — the home page, the platform page and four
 * product pages all sit inside one topic, and one careless title is all it takes for two of them to
 * start splitting their own signal.
 */
describe("no two pages compete for the same query", () => {
  const map = intentMap();

  it("covers every URL the sitemap offers", () => {
    const mapped = new Set(map.map((e) => e.url));
    /*
     * PAGES ONLY. The sitemap also carries `llms.txt`, `llms-full.txt` and `ai-products.json` —
     * machine-readable files an answer engine fetches on purpose, listed because nothing links to
     * them and a crawler following anchors would never find them (Sprint SEO-5 §5(b)).
     *
     * They are deliberately NOT given intent entries. An entry in `seo-intent.ts` is a commitment
     * that a page should rank for a stated query, which is what makes this guard worth having; a
     * plain-text file written for machines has no such query and declaring one would be a claim
     * about where it belongs in a result page it should never appear on.
     *
     * Matched by extension rather than by a list of the three, so a fourth such file does not
     * silently acquire an obligation to rank.
     */
    const listed = sitemap()
      .map((e) => new URL(e.url).pathname)
      .filter((p) => !/\.(txt|json|xml)$/.test(p));
    for (const url of listed) {
      expect(mapped.has(url), `${url} is in the sitemap with no stated search intent — add it to seo-intent.ts`).toBe(true);
    }
  });

  it("offers nothing the sitemap does not", () => {
    // The other direction: an entry for a page that no longer exists is a map describing a site
    // that is not this one.
    const listed = new Set(sitemap().map((e) => new URL(e.url).pathname));
    for (const e of map) {
      expect(listed.has(e.url), `${e.url} has an intent but is not in the sitemap`).toBe(true);
    }
  });

  it("gives each page a primary keyword nothing else claims", () => {
    const seen = new Map<string, string>();
    for (const e of map) {
      const key = e.primary.toLowerCase().trim();
      const already = seen.get(key);
      expect(already, `"${e.primary}" is claimed by both ${already} and ${e.url} — differentiate or consolidate`).toBeUndefined();
      seen.set(key, e.url);
    }
  });

  it("puts the commercial pages at the top of the queue", () => {
    // Priority 1 is what gets submitted to Search Console first, so it must be the pages the site
    // exists to be found through — not whatever was published most recently.
    const top = map.filter((e) => e.priority === 1).map((e) => e.url).sort();
    expect(top).toEqual([
      "/", "/business-loan-software/", "/cash-credit-software/", "/compliance/",
      "/gold-loan-software/", "/loan-against-property-software/", "/loan-management-system/",
      "/loan-origination-software/",
      // A LENDER TYPE rather than an asset class, and the first of its kind here. It earns
      // priority 1 on the same ground as the rest: it is a door the site exists to be found
      // through. See the note on PRODUCTS in src/lib/products/index.ts.
      "/microfinance-software/",
      "/personal-loan-software/", "/platform/",
      "/vehicle-loan-software/",
    ]);
  });
});

/**
 * Every page a stranger lands on from a search result says who is behind it and how to reach them.
 *
 * These pages are written well enough to be mistaken for a consultancy's, which is the failure this
 * guards: a reader agrees with a worked provisioning example, leaves, and never learns that the
 * people who wrote it sell the software that does it. The listing hubs count too — they rank in
 * their own right.
 */
describe("a search visitor can always find the product and a person", () => {
  const OUT = resolve(__dirname, "../out");
  const pages = existsSync(OUT)
    ? execSync(`find ${OUT} -name index.html`, { encoding: "utf8" }).trim().split("\n")
    : [];

  /** Legal and utility pages are not conversion surfaces and are excluded on purpose. */
  const EXEMPT = /\/(privacy|terms|security|contact|signup|404|_not-found)\/index\.html$/;

  const seoPages = pages.filter((f) => !EXEMPT.test(f) && !f.endsWith("out/index.html"));

  it.runIf(pages.length > 0)("carries a demo ask and a reachable number", () => {
    const missing = seoPages.filter((f) => {
      const html = readFileSync(f, "utf8");
      const asks = /Book a demo|Request a demo|See it on your own book/.test(html);
      return !(asks && html.includes(COMPANY.phoneDisplay));
    });
    expect(missing.map((f) => f.replace(`${OUT}/`, ""))).toEqual([]);
  });

  /**
   * One interruption in the reading column, never two. A second card partway down a page that
   * already carries one is the point at which a content page starts reading as an advertisement.
   */
  it.runIf(pages.length > 0)("interrupts the reading column at most once", () => {
    const noisy = seoPages.filter((f) => {
      const body = readFileSync(f, "utf8").split("<!--$")[0];
      return (body.match(/While you are here/g) ?? []).length > 2;
    });
    expect(noisy.map((f) => f.replace(`${OUT}/`, ""))).toEqual([]);
  });
});

/**
 * A preview is for review, and review is not publication.
 *
 * The gate is `generateStaticParams` returning a placeholder outside development, which is only
 * as good as the assertion that nothing leaked past it — a mistake here does not fail a build,
 * it quietly publishes an unreviewed page.
 */
describe("a preview page never reaches the build", () => {
  const OUT = resolve(__dirname, "../out");

  it.runIf(existsSync(OUT))("emits no preview content and no preview URL", () => {
    const previewOnly = readFileSync(
      resolve(__dirname, "../src/app/preview/[slug]/page.tsx"),
      "utf8",
    ).includes("Preview — not published");
    expect(previewOnly).toBe(true);

    const files = execSync(`find ${OUT} -type f`, { encoding: "utf8" }).trim().split("\n");
    const leaked = files.filter((f) => readFileSync(f, "utf8").includes("Preview — not published"));
    expect(leaked).toEqual([]);

    const sitemapXml = readFileSync(join(OUT, "sitemap.xml"), "utf8");
    expect(sitemapXml).not.toContain("/preview/");
  });
});

/**
 * `.prose-lenviq > * + *` is what puts a gap between two paragraphs, and the `>` is load-bearing.
 *
 * Wrapping the article HTML in one more `<div>` — which is the obvious way to insert anything into
 * the middle of it — makes every paragraph a grandchild, the rule stops matching, and every post on
 * the site loses its paragraph spacing. Nothing errors and nothing looks broken in a diff; it is
 * visible only in a screenshot of a rendered page. That is exactly the class of regression a test
 * has to hold, so this one asserts the relationship the CSS depends on.
 */
describe("article paragraphs are spaced", () => {
  const OUT = resolve(__dirname, "../out");

  it.runIf(existsSync(OUT))("keeps prose as a direct child of the element that styles it", () => {
    const posts = execSync(`find ${OUT}/blog -name index.html`, { encoding: "utf8" })
      .trim().split("\n").filter((f) => !f.endsWith("blog/index.html"))
      /*
       * A REDIRECT SHIM UNDER /blog/ IS NOT A POST.
       *
       * One path here exists only to carry a renamed slug to its new home — no article, no prose
       * wrapper, and `noindex` precisely because it is not a page anybody should land on. This
       * check is about how an ARTICLE is marked up, so it skips those rather than being loosened
       * for them: every real post is still held to the rule.
       */
      .filter((f) => !/content="noindex/.test(readFileSync(f, "utf8")));
    expect(posts.length).toBeGreaterThan(5);

    const broken = posts.filter((f) => {
      const html = readFileSync(f, "utf8");
      // The opening tag that carries the class, then whatever it contains first.
      const m = html.match(/class="prose-lenviq[^"]*"[^>]*>\s*(<[a-z0-9]+)/i);
      return !m || /^<div$/i.test(m[1]);
    });
    expect(broken.map((f) => f.replace(`${OUT}/`, ""))).toEqual([]);
  });
});

/**
 * A fenced block reaches the page as a block.
 *
 * The renderer had no block form at all until it was needed for worked arithmetic, and two posts
 * had been written with fences on the assumption that it did. Their journal entries shipped as
 * run-on paragraphs with the fence characters visible — for months, on pages whose whole point was
 * the entries. Nothing errors when this breaks, which is why it is asserted here.
 */
describe("worked examples are laid out as written", () => {
  const OUT = resolve(__dirname, "../out");

  it.runIf(existsSync(OUT))("renders every fence as a block and leaves none visible", () => {
    const posts = execSync(`find ${OUT}/blog -name index.html`, { encoding: "utf8" })
      .trim().split("\n").filter((f) => !f.endsWith("blog/index.html"));

    const wrong = posts.filter((f) => readFileSync(f, "utf8").includes("```"));
    expect(wrong.map((f) => f.replace(`${OUT}/`, ""))).toEqual([]);

    // Every post whose source is fenced must actually emit a <pre>.
    const SRC = resolve(__dirname, "../content/blog");
    const fenced = readdirSync(SRC)
      .filter((n) => n.endsWith(".md") && readFileSync(join(SRC, n), "utf8").includes("\n```"))
      .map((n) => n.replace(/\.md$/, ""));
    expect(fenced.length).toBeGreaterThan(0);

    const missing = fenced.filter((slug) => {
      const f = join(OUT, "blog", slug, "index.html");
      return existsSync(f) && !readFileSync(f, "utf8").includes("<pre>");
    });
    expect(missing).toEqual([]);
  });
});

/**
 * The navigation cannot omit a tool, and cannot miscount them.
 *
 * The menu was a hand-written list that also announced how many tools there were. Adding the ninth
 * left the menu showing eight and the label reading "Eight free calculators" — a live page with no
 * route into it from the navigation, beside a number that was simply wrong. The list is derived
 * now; this asserts that it stays derived.
 */
describe("every tool is reachable from the navigation", () => {
  it("lists all of them, and counts them correctly", () => {
    const menu = toolsMenu();
    for (const t of TOOLS) {
      expect(menu.map((m) => m.href)).toContain(`/tools/${t.slug}/`);
    }
    expect(menu[0].note).toContain(String(TOOLS.length));
  });

  it("keeps the nav list out of the component that renders it", () => {
    const nav = readFileSync(resolve(__dirname, "../src/components/site-nav.tsx"), "utf8");
    const hardcoded = nav.match(/href: "\/tools\/[a-z-]+\//g) ?? [];
    expect(hardcoded).toEqual([]);
  });
});

/**
 * The autolinker never writes a link inside a link.
 *
 * It rewrites HTML it is itself producing, which is the whole difficulty: the protected regions
 * have to be recomputed after every insertion, or a later phrase matches text inside an anchor the
 * previous phrase just wrote. One post shipped `href="/glossary/<a href="/glossary/dcb/">collection`
 * for exactly that reason, and neither the build nor the type-checker had anything to say about it.
 */
describe("glossary links are well formed", () => {
  const OUT = resolve(__dirname, "../out");

  it("produces no nested anchor and no anchor inside an attribute", () => {
    const html = autolinkGlossary(
      "<p>Collection efficiency against demand, collection and balance, with days past due.</p>",
    );
    expect(html).not.toMatch(/href="[^"]*<a\b/);
    expect(html).not.toMatch(/<a\b[^>]*>[^<]*<a\b/);
  });

  it.runIf(existsSync(OUT))("ships none across the whole site", () => {
    const pages = execSync(`find ${OUT} -name index.html`, { encoding: "utf8" }).trim().split("\n");
    const broken = pages.filter((f) => /href="[^"]*<a\b/.test(readFileSync(f, "utf8")));
    expect(broken.map((f) => f.replace(`${OUT}/`, ""))).toEqual([]);
  });
});

/**
 * A menu that renders its links only after a click gives those pages nothing in the markup.
 *
 * The dropdowns were `{open && …}`, so the built HTML carried no link from the site-wide navigation
 * to any of the nine tool pages or the four product pages. They were reachable through their hubs,
 * but the strongest internal signal a page gets was missing from every page on the site.
 */
describe("navigation links exist in the HTML, not just after a click", () => {
  const OUT = resolve(__dirname, "../out");

  it.runIf(existsSync(OUT))("links every tool from the home page markup", () => {
    const home = readFileSync(join(OUT, "index.html"), "utf8");
    for (const t of TOOLS) {
      expect(home, `no nav link to ${t.slug}`).toContain(`href="/tools/${t.slug}/"`);
    }
  });
});

/**
 * A markdown table in a post reaches the page as a table.
 *
 * The stylesheet carried `.prose-lenviq table` rules from the beginning — written for the JSX
 * tables on the tool pages — which made tables look supported in posts when the renderer had no
 * parser for them at all. Seven of them shipped as a wall of pipe characters in one paragraph.
 * Two of the rules were also dead: they referenced `--color-border` variables that resolve, but the
 * code block beside them used `--color-line`, which is a Tailwind utility name and not a variable,
 * so that border never drew.
 */
describe("tables and code blocks in posts render", () => {
  const OUT = resolve(__dirname, "../out");
  const SRC = resolve(__dirname, "../content/blog");

  it.runIf(existsSync(OUT))("emits one <table> per markdown table, and no stray pipes", () => {
    for (const name of readdirSync(SRC).filter((n) => n.endsWith(".md"))) {
      const src = readFileSync(join(SRC, name), "utf8");
      const wanted = (src.match(/^\|[\s:|-]+\|\s*$/gm) ?? []).length;
      if (wanted === 0) continue;

      const f = join(OUT, "blog", name.replace(/\.md$/, ""), "index.html");
      if (!existsSync(f)) continue;
      const html = readFileSync(f, "utf8");
      expect((html.match(/<table>/g) ?? []).length, `${name} tables`).toBe(wanted);
      expect(html, `${name} has a separator row as text`).not.toMatch(/\|\s*---\s*\|/);
    }
  });

  /** Every colour a rule names has to be a variable that exists, or the rule does nothing. */
  it("names only colour variables that are defined", () => {
    const css = readFileSync(resolve(__dirname, "../src/app/globals.css"), "utf8");
    const tokens = readFileSync(resolve(__dirname, "../src/styles/tokens.generated.css"), "utf8");
    const used = new Set(css.match(/--color-[a-z0-9-]+/g) ?? []);
    const defined = new Set(tokens.match(/--color-[a-z0-9-]+/g) ?? []);
    const inGlobals = new Set(css.match(/^\s*(--color-[a-z0-9-]+)\s*:/gm)?.map((m) => m.trim().replace(/\s*:$/, "")) ?? []);
    const missing = [...used].filter((v) => !defined.has(v) && !inGlobals.has(v));
    expect(missing).toEqual([]);
  });
});

/**
 * The structural standard every post is held to.
 *
 * Two things, both learnt from auditing the corpus rather than decided in advance.
 *
 * **A blank cell in the body of a table is a content gap, not a formatting choice.** Twelve of them
 * shipped — an SMA-1 row with no description, a Loss row with no explanation — and they read as
 * omissions because that is what they were. A blank leading cell in a HEADER row is different: it
 * is the empty corner of a comparison table, and it is allowed.
 *
 * **Every post carries a FAQ section**, which is what produces the FAQPage schema an answer engine
 * lifts. It is also the discipline that catches a post which never states its own question.
 */
describe("every post meets the structural standard", () => {
  const SRC = resolve(__dirname, "../content/blog");
  const posts = readdirSync(SRC)
    .filter((n) => n.endsWith(".md"))
    .map((n) => ({ slug: n.replace(/\.md$/, ""), raw: readFileSync(join(SRC, n), "utf8") }))
    .filter((p) => !/^draft:\s*true/m.test(p.raw.split("---\n")[1] ?? ""))
    .map((p) => ({ ...p, body: p.raw.split("---\n").slice(2).join("---\n") }));

  it("finds the posts", () => {
    expect(posts.length).toBeGreaterThan(30);
  });

  it("has a FAQ section in each, so each emits FAQPage", () => {
    const without = posts.filter((p) => !/^## Frequently asked questions\s*$/m.test(p.body));
    expect(without.map((p) => p.slug)).toEqual([]);
  });

  it("leaves no blank cell in the body of a table", () => {
    const sep = /^\|[\s:|-]+\|\s*$/;
    const bad: string[] = [];
    for (const p of posts) {
      const lines = p.body.split("\n");
      lines.forEach((l, i) => {
        const t = l.trim();
        if (!t.startsWith("|") || sep.test(t)) return;
        const cells = t.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        // cells[0] may be blank: that is the empty corner of a comparison table's header.
        if (cells.slice(1).some((c) => c === "")) bad.push(`${p.slug}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

/**
 * A heading names what is under it, and no two headings claim the same anchor.
 *
 * The contents list is built from the `##` headings and links to ids derived from their own words,
 * so two identical headings produce two elements with one id — both entries in the list scroll to
 * the first, and the second section becomes unreachable. One post shipped two sections called
 * "A worked example".
 *
 * The second rule is editorial rather than mechanical. A contents list is the first thing a reader
 * uses, and an entry reading "The principle", "The floor", "The cycle" or "The test" tells them
 * nothing about whether the section is the one they want. Every heading has to carry a noun from
 * its own subject.
 */
describe("headings say what is under them", () => {
  const SRC = resolve(__dirname, "../content/blog");
  const posts = readdirSync(SRC)
    .filter((n) => n.endsWith(".md"))
    .map((n) => ({ slug: n.replace(/\.md$/, ""), body: readFileSync(join(SRC, n), "utf8").split("---\n").slice(2).join("---\n") }));

  const anchor = (t: string) =>
    t.replace(/[*_`]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").toLowerCase()
     .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

  it("gives every heading in a post its own anchor", () => {
    const clashes: string[] = [];
    for (const p of posts) {
      const ids = (p.body.match(/^##+ (.+)$/gm) ?? []).map((h) => anchor(h.replace(/^#+\s+/, "")));
      const seen = new Set<string>();
      for (const id of ids) {
        if (seen.has(id)) clashes.push(`${p.slug}#${id}`);
        seen.add(id);
      }
    }
    expect(clashes).toEqual([]);
  });

  /**
   * A mechanical floor, not a style check.
   *
   * It catches the shape the corpus actually produced: a heading of four words or fewer that opens
   * with a bare article or pronoun and carries no proper noun or figure — "The principle", "The
   * floor", "The cycle", "The test", "What that argues for". Those tell a reader scanning the
   * contents list nothing about whether the section is the one they want.
   *
   * A short heading that names something specific passes, which is why the proper-noun escape
   * exists: "The other clock: PMLA" is four words and perfectly clear. Everything beyond this floor
   * is editorial judgement and is not asserted here.
   */
  it("uses no section heading of four words that names nothing", () => {
    const BARE_OPENER = /^(The|What (that|this|it)|Why (it|this)|How (it|this))\b/i;
    const vague: string[] = [];
    for (const p of posts) {
      for (const h of p.body.match(/^## (.+)$/gm) ?? []) {
        const text = h.replace(/^##\s+/, "").trim();
        const words = text.split(/\s+/);
        if (words.length > 4 || !BARE_OPENER.test(text)) continue;
        // A capital or a digit anywhere but the first word means it names something.
        const namesSomething = words.slice(1).some((w) => /[A-Z0-9]/.test(w));
        if (!namesSomething) vague.push(`${p.slug}: ${text}`);
      }
    }
    expect(vague).toEqual([]);
  });
});

/**
 * Every guide either documents a product screen or says it does not.
 *
 * The product puts a "How this works" link on the screens these name, and the map is emitted from
 * here by `scripts/emit-help-map.mjs`. Two guides are deliberately unrouted — both document the
 * field app, a phone UI in two languages where a link to a browser page is the wrong affordance —
 * so this asserts a route is *decided*, not that every guide has one.
 */
describe("the help guides know which screen they document", () => {
  const SRC = resolve(__dirname, "../content/help");
  const guides = readdirSync(SRC)
    .filter((n) => n.endsWith(".md"))
    .map((n) => ({ slug: n.replace(/\.md$/, ""), raw: readFileSync(join(SRC, n), "utf8") }));

  const FIELD_ONLY = ["collect-a-payment-in-the-field", "watch-the-collection-book"];

  it("routes every guide except the two written about the field app", () => {
    const routed = guides.filter((g) => /^route:/m.test(g.raw.split("---")[1] ?? "")).map((g) => g.slug);
    const unrouted = guides.map((g) => g.slug).filter((s) => !routed.includes(s));
    expect(unrouted.sort()).toEqual(FIELD_ONLY.sort());
  });

  it("never points two guides at the same screen", () => {
    const routes = guides
      .map((g) => /^route:\s*"([^"]+)"/m.exec(g.raw.split("---")[1] ?? "")?.[1])
      .filter(Boolean);
    expect(new Set(routes).size).toBe(routes.length);
  });
});

/**
 * The site does not explain its own editorial decisions to the reader.
 *
 * A page said the registration details were in the body "rather than in a footer nobody reads",
 * and then that they could be checked against the MCA register. Both were the site narrating how
 * it was written, and neither is something any comparable company does — Zoho, Clear, Razorpay,
 * Chargebee, Freshworks and Khatabook were all checked, and none writes a sentence justifying what
 * it is showing. Stating a fact is stronger than explaining why you are stating it.
 *
 * Sweeping for the same shape found four more: a tool page arguing that a calculator disagreeing
 * with its own software "would be worse than no calculator", a product page explaining twice why a
 * column is absent, and two places saying the site asks a question "rather than pretending" to
 * answer it.
 *
 * The line this draws: a sentence about LENDING or about what Lenviq does is content. A sentence
 * about how this website was written is not. Disclaimers are content — "nothing here is a legal
 * opinion" tells a reader something they need — and so is the security page's list of what the
 * company does not claim.
 */
describe("the site does not narrate its own authoring", () => {
  const OUT = resolve(__dirname, "../out");

  const NARRATES_ITSELF = [
    /footer nobody reads/i,
    /which is why (these|this|it) (are|is) here/i,
    /rather than pretending/i,
    /would be worse than no /i,
    /this site (still )?(runs|sets|shows|carries)/i,
    /appear anywhere on this site/i,
  ];

  it.runIf(existsSync(OUT))("has none of it in the built pages", () => {
    const pages = execSync(`find ${OUT} -name index.html`, { encoding: "utf8" }).trim().split("\n");
    const found: string[] = [];
    for (const f of pages) {
      const text = readFileSync(f, "utf8")
        .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ")
        .replace(/<[^>]+>/g, " ");
      for (const re of NARRATES_ITSELF) {
        if (re.test(text)) found.push(`${f.replace(`${OUT}/`, "")}: ${re}`);
      }
    }
    expect(found).toEqual([]);
  });
});

/**
 * The answer comes before the navigation.
 *
 * The contents list sat above the article. On a phone that is 311px of navigation before a single
 * word — the opening paragraph, which is the whole reason these posts answer the query in line one,
 * began at y=766 on an 844px screen. Nobody read it without scrolling, which makes answering first
 * pointless.
 *
 * It is below the opening now, and the split is derived: the answer is whatever precedes the first
 * `<h2>`, which is the shape every post here already has.
 */
describe("a post answers before it navigates", () => {
  const OUT = resolve(__dirname, "../out");

  it.runIf(existsSync(OUT))("puts prose before the contents list on every post", () => {
    const posts = execSync(`find ${OUT}/blog -name index.html`, { encoding: "utf8" })
      .trim().split("\n").filter((f) => !f.endsWith("blog/index.html"));

    const wrong = posts.filter((f) => {
      const html = readFileSync(f, "utf8");
      const toc = html.indexOf('aria-label="On this page"');
      if (toc < 0) return false; // Short posts get no contents list at all.
      const prose = html.indexOf('class="prose-lenviq');
      return prose < 0 || prose > toc;
    });
    expect(wrong.map((f) => f.replace(`${OUT}/`, ""))).toEqual([]);
  });
});

/**
 * A derived heading has to be grammatical for every term it is derived from.
 *
 * The glossary's section headings carry the term, which is the SEO point — "How is DPD calculated?"
 * is a question somebody types. Deriving them from a template got two things wrong: it kept the
 * capital, so a heading read "How is Provisioning calculated?", and it assumed every entry was a
 * singular mass noun, so two came out as "How is Penal charges calculated?" and "How is IRAC norms
 * calculated?".
 */
describe("glossary headings read as English", () => {
  const OUT = resolve(__dirname, "../out");

  it.runIf(existsSync(OUT))("agrees in number and does not capitalise mid-sentence", () => {
    const pages = execSync(`find ${OUT}/glossary -name index.html`, { encoding: "utf8" })
      .trim().split("\n").filter((f) => !f.endsWith("glossary/index.html"));
    expect(pages.length).toBeGreaterThan(15);

    const bad: string[] = [];
    for (const f of pages) {
      const html = readFileSync(f, "utf8").replace(/<footer[\s\S]*?<\/footer>/g, "");
      for (const m of html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)) {
        const h = m[1].replace(/<[^>]+>/g, "").trim();
        // A term is plural when the heading says so; the two forms must never be mixed.
        if (/^How is .* (charges|norms|buckets) calculated\?$/.test(h)) bad.push(`${f}: ${h}`);
        if (/^Why does .* (charges|norms|buckets) matter\?$/.test(h)) bad.push(`${f}: ${h}`);
        // Mid-sentence capital on an ordinary word: "How is Provisioning calculated?"
        const mid = /^(?:How (?:is|are)|Why (?:does|do)|What the regulations say about|What a lending system has to do about) ([A-Z][a-z])/.exec(h);
        if (mid) bad.push(`${f}: ${h}`);
      }
    }
    expect(bad.map((b) => b.replace(`${OUT}/`, ""))).toEqual([]);
  });

  /**
   * The rail: a definition page and a guide both left the right half of a wide screen blank. What
   * goes there differs by page, and deliberately — a glossary term offers the tool that answers it,
   * a guide offers the rest of the path. A guide must NOT offer a demo: these are linked from
   * inside the running product, so a customer is as likely a reader as a prospect.
   */
  it.runIf(existsSync(OUT))("gives a glossary term its tool and a guide its path", () => {
    const gloss = readFileSync(join(OUT, "glossary/provisioning/index.html"), "utf8");
    expect(gloss).toContain("Open the tool");
    expect(gloss).toContain("Provisioning calculator");

    const guides = execSync(`find ${OUT}/help -name index.html`, { encoding: "utf8" })
      .trim().split("\n").filter((f) => !f.endsWith("help/index.html"));
    for (const f of guides) {
      const html = readFileSync(f, "utf8");
      expect(html, `${f} has no path rail`).toContain('aria-label="All guides"');
      expect(html, `${f} pitches a demo in the rail`).not.toMatch(
        /aria-label="All guides"[\s\S]{0,4000}?Book a demo/,
      );
    }
  });
});

/**
 * Every anchor on the site clears the sticky header, and every section link resolves.
 *
 * A jump used to land its target at scroll-top, which is behind the 65px header — so the heading a
 * reader clicked in a contents list was the one thing they could not see. That had been true of
 * every post since contents lists were added; the platform page's section links only made it easy
 * to notice. One `scroll-padding-top` on the scroll container fixes all of them at once.
 */
describe("section links land where they say", () => {
  const OUT = resolve(__dirname, "../out");

  it("offsets anchor targets past the sticky header", () => {
    const css = readFileSync(resolve(__dirname, "../src/app/globals.css"), "utf8");
    const m = /scroll-padding-top:\s*([\d.]+)rem/.exec(css);
    expect(m, "no scroll-padding-top — anchors will land behind the header").toBeTruthy();
    expect(Number(m![1]) * 16).toBeGreaterThan(65);
  });

  /**
   * The long product pages had no ids at all, so no part of them could be linked from an email or
   * a sales conversation. This asserts they keep them, and that nothing links to one that is gone.
   */
  it.runIf(existsSync(OUT))("gives the long product pages linkable sections", () => {
    for (const [page, least] of [["platform", 7], ["compliance", 4], ["reports", 3], ["security", 3], ["", 9]] as const) {
      const html = readFileSync(join(OUT, page, "index.html"), "utf8");
      const ids = html.match(/<section id="[a-z-]+"/g) ?? [];
      expect(ids.length, `${page || "home"} has ${ids.length} linkable sections`).toBeGreaterThanOrEqual(least);
    }
  });

  it.runIf(existsSync(OUT))("has no in-page link pointing at a missing anchor", () => {
    const pages = execSync(`find ${OUT} -name index.html`, { encoding: "utf8" }).trim().split("\n");
    const dangling: string[] = [];
    for (const f of pages) {
      const html = readFileSync(f, "utf8");
      const ids = new Set([...html.matchAll(/id="([a-zA-Z0-9_-]+)"/g)].map((m) => m[1]));
      for (const m of html.matchAll(/href="#([a-zA-Z0-9_-]+)"/g)) {
        if (!ids.has(m[1])) dangling.push(`${f.replace(`${OUT}/`, "")} → #${m[1]}`);
      }
    }
    expect(dangling).toEqual([]);
  });
});

/**
 * The contact page offers a person before it offers a form.
 *
 * The number sat in a card BELOW the whole form, so a reader who would rather ring than fill
 * anything in had to scroll past the exact thing they were avoiding to find it — and the column
 * beside the form's lower half was blank while they did.
 */
describe("contact offers the number without the form", () => {
  const OUT = resolve(__dirname, "../out");

  it.runIf(existsSync(OUT))("puts the phone before the submit button", () => {
    const html = readFileSync(join(OUT, "contact/index.html"), "utf8")
      .replace(/<header[\s\S]*?<\/header>|<footer[\s\S]*?<\/footer>/g, "");
    const phone = html.indexOf("Phone and WhatsApp");
    const submit = html.indexOf("No newsletter, no drip sequence");
    expect(phone, "the contact page does not show a number").toBeGreaterThan(-1);
    expect(submit).toBeGreaterThan(-1);
    expect(phone, "the number is below the form again").toBeLessThan(submit);
  });
});

/**
 * The product section has one name.
 *
 * It was called "Platform" in the bar, "Platform" again in the footer's Product column, and "the
 * Platform page" in copy that linked to it — while the footer's own column headings had already
 * settled on "Product" and "By loan product", and the four pages under it are named
 * `/…-loan-software/`.
 *
 * The word was checked against comparable companies before changing it. Zoho, Clear, Lentra and
 * M2P all say "Products" — and each of them has several. For a single product Linear says
 * "Product", and Tally, whose buyer is nearest to this one, puts the product's own name in the bar.
 * "Platform" appeared once in seven, at Nucleus, where it is plural for two named platforms.
 *
 * The URL does not move, so this asserts the LABEL, not the path.
 */
describe("the product section is called one thing", () => {
  const OUT = resolve(__dirname, "../out");

  it("labels the navigation and the footer the same way", () => {
    const nav = src("src/components/site-nav.tsx");
    expect(nav).toContain('label: "Product"');
    expect(nav, "the bar calls it Platform again").not.toMatch(/label: "Platform"/);

    // The path is deliberately unchanged — a rename of the label, not of the URL.
    expect(nav).toContain('href: "/platform/"');
  });

  it.runIf(existsSync(OUT))("never calls it 'the platform page' in copy", () => {
    const pages = execSync(`find ${OUT} -name index.html`, { encoding: "utf8" }).trim().split("\n");
    const stale = pages.filter((f) => {
      const body = readFileSync(f, "utf8")
        .replace(/<header[\s\S]*?<\/header>|<footer[\s\S]*?<\/footer>|<script[\s\S]*?<\/script>/g, " ")
        .replace(/<[^>]+>/g, " ");
      return /\bplatform page\b/i.test(body);
    });
    expect(stale.map((f) => f.replace(`${OUT}/`, ""))).toEqual([]);
  });

  /** The four loan pages are not four more products, and the menu says so rather than implying it. */
  it("separates the product from the loan types it is used for", () => {
    expect(src("src/components/site-nav.tsx")).toContain('groupBefore: "By loan product"');
  });
});

describe("the mobile menu can be reached to the bottom", () => {
  const nav = readFileSync(join(SITE, "src/components/site-nav.tsx"), "utf8");
  const header = readFileSync(join(SITE, "src/components/site-header.tsx"), "utf8");

  it("the panel bounds its own height and scrolls", () => {
    /**
     * It did neither. `fixed top-16` with no height bound and no scroll container, while the panel
     * locks `body` scroll — so everything past the fold was unreachable. Harmless while the menu was
     * short; the Product menu is now ten entries and Tools twelve, and the panel is 1,140px against
     * a 720px phone.
     */
    expect(nav).toMatch(/id="site-menu"[\s\S]{0,400}overflow-y-auto/);
    expect(nav).toMatch(/maxHeight: "calc\(100dvh - 4rem\)"/);
  });

  it("and does NOT use bottom-0, which collapses it to a pixel", () => {
    /**
     * The obvious fix is `top-16 bottom-0`. It cannot work here: the header carries `backdrop-blur`,
     * and `backdrop-filter` establishes a containing block for fixed descendants — so `bottom-0`
     * resolves against a 65px header rather than the viewport. Measured at height 1px with
     * scrollHeight 1140 before this was understood. If the blur ever leaves the header this
     * assertion can go, which is why it names the reason.
     */
    expect(header).toMatch(/backdrop-blur/);
    const panel = nav.slice(nav.indexOf('id="site-menu"'), nav.indexOf('id="site-menu"') + 400);
    expect(panel).not.toMatch(/\bbottom-0\b/);
  });

  it("the submenus collapse, and the group you are in opens itself", () => {
    // Twenty-two children expanded pushed Contact and About twenty rows down the panel.
    expect(nav).toMatch(/<details open=\{current\}/);
  });
});

describe("nothing on a phone scrolls sideways", () => {
  /**
   * Every one of these was measured in a browser at 390px, not reasoned about. The cause was the
   * same each time and it is not obvious from reading the CSS: a grid item carries
   * `min-width: auto` and refuses to be narrower than its content, so an `overflow-x-auto` wrapper
   * inside one never gets the chance to scroll — it simply widens the page instead.
   */
  it("the article layout lets its columns shrink", () => {
    // A code block or a wide table in a post pushed every blog page to 466px on a 390px phone.
    const post = readFileSync(join(SITE, "src/app/blog/[slug]/page.tsx"), "utf8");
    for (const line of post.split("\n")) {
      if (line.includes("grid-cols-[minmax(")) expect(line).toMatch(/\[&>\*\]:min-w-0/);
    }
  });

  it("prose scrollers can shrink", () => {
    // `overflow-x` was already on both and both were still widening the page.
    const css = readFileSync(join(SITE, "src/app/globals.css"), "utf8");
    const pre = css.slice(css.indexOf(".prose-lenviq pre {"), css.indexOf(".prose-lenviq pre {") + 260);
    const tbl = css.slice(css.indexOf(".prose-lenviq .table-scroll {"), css.indexOf(".prose-lenviq .table-scroll {") + 160);
    expect(pre).toMatch(/min-width:\s*0/);
    expect(tbl).toMatch(/min-width:\s*0/);
  });

  it("the legal documents can break a run of underscores", () => {
    /**
     * The Terms carry signature blanks written as forty-one underscores — one unbreakable token
     * 392px wide, which took the page to 433px. `anywhere` and not `break-word`: only `anywhere`
     * affects the min-content size, and min-content was what widened the column.
     */
    const css = readFileSync(join(SITE, "src/app/globals.css"), "utf8");
    expect(css).toMatch(/\.legal-doc\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });

  it("no form field is small enough to zoom iOS on focus", () => {
    // Safari zooms the whole page when a text-entry control under 16px takes focus.
    for (const f of ["src/components/demo-form.tsx", "src/components/signup-form.tsx"]) {
      expect(readFileSync(join(SITE, f), "utf8"), `${f}: a field is under 16px`)
        .not.toMatch(/bg-card px-3 py-2\.5 text-\[1[0-5]px\]/);
    }
  });
});

/**
 * THE COMMERCIAL TREE IS LINKED BY PROSE, NOT ONLY BY FURNITURE (Sprint SEO-3 §3).
 *
 * Search Console reported the ten most-linked pages on this site with exactly 99 inbound internal
 * links each — the signature of the header and the footer, which every page emits and which
 * therefore says nothing about whether any page links to anything else. Measured with
 * `scripts/link-graph.mjs`, all seven product pages linked contextually to `/compliance/` and
 * `/reports/` and to NOTHING else, because the only links on a product page came from the template;
 * `/platform/` had no contextual outbound link at all.
 *
 * What that costs is not a ranking theory — the hypothesis that contextual links explain this
 * site's unindexed pages was measured and FALSIFIED (`docs/SPRINT_SEO3_REPORT.md` §3). It is that a
 * reader on a gold page had no sentence to follow to the servicing half, and that the two pages the
 * site exists to be found through were reachable only through navigation.
 *
 * Asserted against the BUILT output, because a link a template would emit is not a link. Skipped
 * when `out/` is absent, the same way the conversion-surface guards above are — CI builds first.
 */
describe("the commercial tree links to itself in prose", async () => {
  const OUT_DIR = join(SITE, "out");
  const built = existsSync(OUT_DIR);
  const { buildGraph, linksOn } = built
    ? await import("../scripts/link-graph.mjs")
    : ({} as { buildGraph?: never; linksOn?: never });

  const PILLARS = ["/loan-origination-software/", "/loan-management-system/"];
  const PRODUCTS_PATHS = [
    "/gold-loan-software/", "/vehicle-loan-software/", "/loan-against-property-software/",
    "/microfinance-software/", "/business-loan-software/", "/cash-credit-software/",
    "/personal-loan-software/",
  ];

  it.runIf(built)("every commercial page has three contextual inbound sources", () => {
    /*
     * THREE DISTINCT PAGES, not three links. A page that links to the same target twice has said
     * one thing twice, and §3.1's rule is written about related pages rather than about anchors.
     */
    const graph = buildGraph!();
    const thin = [...PILLARS, ...PRODUCTS_PATHS, "/platform/"]
      .map((p) => [p, graph.get(p)?.from.size ?? 0] as const)
      .filter(([, n]) => n < 3);
    expect(thin, "each needs a sentence on three other pages that links to it").toEqual([]);
  });

  it.runIf(built)("each product page points at both halves of the lifecycle", () => {
    /*
     * Both pillars from every product page, because a product page is where somebody lands and the
     * two pillars are what the site is trying to be found for. These links sit inside sentences the
     * specs already contained — `lib/prose-links.tsx` records why a new field was not the answer.
     */
    const missing: string[] = [];
    for (const p of PRODUCTS_PATHS) {
      const html = readFileSync(join(OUT_DIR, p.slice(1), "index.html"), "utf8");
      const out = new Set(linksOn!(html).filter((l) => l.kind === "contextual").map((l) => l.href));
      for (const pillar of PILLARS) if (!out.has(pillar)) missing.push(`${p} -> ${pillar}`);
    }
    expect(missing).toEqual([]);
  });

  it.runIf(built)("the links are inside prose, not a block of them at the end", () => {
    /*
     * §3.3 forbids a paragraph whose only purpose is holding links, and the cheapest way to breach
     * it is a "You may also like" strip. The related-posts and further-reading blocks on this site
     * are CARDS, which the counter classifies as listings — so a contextual link appearing in one
     * would mean somebody had put bare anchors in a grid.
     */
    const html = readFileSync(join(OUT_DIR, "gold-loan-software", "index.html"), "utf8");
    expect(html).not.toMatch(/You may also like|Related links<|Further reading<\/h2>\s*<ul[^>]*>\s*<li><a/);
  });
});

/**
 * THE ARTEFACT-PLUS-SOFTWARE PAGE TYPE (Sprint SEO-4).
 *
 * Six pages joining one named artefact — a static pool, an SMA bucket, a CKYC upload — to the
 * question of what a lending system has to do about it. The shape was taken from two pages that
 * rank, and three of its blocks did not exist on this site before: a labelled QUICK ANSWER with
 * the question in the words a person would type, a hand-picked reading list of six to eight, and
 * a limits column that names what the software must not pretend to do.
 *
 * Two of those three are mechanisms rather than prose, so they get guards:
 *
 *   · a `question:` in front matter must RENDER as a quick answer block, and must not quietly
 *     become a field nothing reads;
 *   · a `related:` list must resolve WHOLE. It is resolved through the published loader, which is
 *     correct at runtime — a draft named there has to drop out — and dangerous at authoring time,
 *     because a misspelt slug drops out the same silent way. A typo should fail the build, not
 *     shorten a list nobody counted.
 *
 * And one property is the reason the sprint was allowed to publish into this site at all: the
 * limits column. A page of this type that asserts a capability and names no limit is the defect
 * this project has found three times, in marketing clothes.
 */
describe("the artefact-plus-software pages carry the blocks that define them", async () => {
  const OUT_DIR = join(SITE, "out");
  const built = existsSync(OUT_DIR);
  const content = await import("../src/lib/content");
  const commercial = await import("../src/lib/commercial");

  /**
   * The page type, by the convention its slugs hold to — IN BOTH PLACES IT LIVES.
   *
   * Sprint SEO-5 moved most of this type out of `/blog/` and into `/solutions/`, and deliberately
   * left the two pages SEO-4 had already published where they were: Google has spent a crawl on
   * them and a redirect throws that away for a consistent tree. So the type is split across two
   * directories on purpose, and a guard that looked in one of them reported five where there are
   * twelve — which is exactly what it did on the first run after the move.
   *
   * `href` is carried alongside so the built-output assertions below can find each page without
   * re-deriving which directory it came from.
   */
  const TYPE = [
    ...content.allPostsIncludingDrafts()
      .filter((p) => p.slug.endsWith("-software-nbfc"))
      .map((p) => ({ slug: p.slug, question: p.question, related: p.related, draft: p.draft, body: p.body, dir: "blog" })),
    ...commercial.allCommercial("solutions")
      .filter((p) => p.slug.endsWith("-software-nbfc"))
      .map((p) => ({ slug: p.slug, question: p.question, related: p.related, draft: p.draft, body: p.body, dir: "solutions" })),
  ];

  it("there are some, and each declares a question", () => {
    /*
     * The convention is the slug: `<artefact>-software-nbfc`, held across all of them, which is what
     * lets this guard find the type without a list to keep in step. Two pages predate the sprint and
     * carry the suffix without the blocks, so the question is asserted on the ones that declare one
     * rather than on every match — and the count below is what stops that becoming a loophole.
     */
    expect(TYPE.length).toBeGreaterThanOrEqual(6);
    const withQuestion = TYPE.filter((p) => p.question);
    expect(withQuestion.length, "the sprint wrote six of these").toBeGreaterThanOrEqual(6);
    for (const p of withQuestion) {
      expect(p.question, `${p.slug}: a question a person would type ends in one`).toMatch(/\?$/);
    }
  });

  it("every hand-picked reading list resolves whole", () => {
    /*
     * The failure this exists for: `realted:` instead of `related:`, or a slug off by a hyphen.
     * `readingList` filters through `postBySlug` and returns what it found, so the page renders a
     * list of five where eight were written and nothing anywhere says so.
     *
     * Drafts are the one legitimate shortfall and are excluded by name rather than by arithmetic —
     * a list that names a draft SHOULD come back short, because consequence 3 of `publication.ts`
     * is that no listing links to one.
     */
    const drafts = new Set(content.allPostsIncludingDrafts().filter((p) => p.draft).map((p) => p.slug));
    for (const p of content.allPostsIncludingDrafts()) {
      if (p.related.length === 0) continue;
      const expected = p.related.filter((s) => !drafts.has(s));
      const got = content.readingList(p).map((r) => r.slug);
      expect(got, `${p.slug}: ${expected.filter((s) => !got.includes(s)).join(", ")} did not resolve`)
        .toHaveLength(expected.length);
      expect(p.related, `${p.slug}: a related list is six to eight entries`).not.toHaveLength(1);
    }
  });

  it("no reading list names a draft", () => {
    /*
     * Belt and braces over the runtime filter. A front-matter list naming a draft is a crawl path
     * into unreviewed content the moment somebody changes the resolver — which is exactly how the
     * tools' further-reading block leaked in Sprint SEO-3, a literal href list that knew nothing
     * about publication state.
     */
    const drafts = new Set(content.allPostsIncludingDrafts().filter((p) => p.draft).map((p) => p.slug));
    const offenders: string[] = [];
    for (const p of content.allPostsIncludingDrafts())
      for (const s of p.related) if (drafts.has(s)) offenders.push(`${p.slug} -> ${s}`);
    expect(offenders, "name the page after it is published, not before").toEqual([]);
  });

  it("each page names what the software must not pretend to do", () => {
    /*
     * The honesty device, and the house claims rule applied to marketing copy: a page of this type
     * asserts product behaviour, so it carries the column that bounds the assertion. Checked in the
     * SOURCE rather than the build, because what matters is that the author wrote it.
     */
    for (const p of TYPE) {
      if (!p.question) continue; // predates the sprint
      expect(p.body, `${p.slug}: no limits column and no limits section`)
        .toMatch(/must not pretend to do|does \*\*not\*\* do|not yet offered/);
    }
  });

  it.runIf(built)("the question renders as a quick answer, above the contents list", () => {
    /*
     * The field has to reach the page. A front-matter key nothing reads is the cheapest kind of
     * wrong — it looks authored and renders nothing — and the ORDER is the half worth asserting:
     * the answer comes before the contents list, which is this site's deliberate departure from the
     * two pages the structure was taken from. On a phone, a nine-item list above the answer is
     * three hundred pixels of navigation before a single word.
     */
    for (const p of TYPE) {
      if (!p.question) continue;
      const html = readFileSync(join(OUT_DIR, p.dir, p.slug, "index.html"), "utf8");
      expect(html, `${p.slug}: no quick answer block`).toMatch(/Quick answer/);
      expect(html, `${p.slug}: the question is not rendered`).toContain(p.question.replace(/&/g, "&amp;"));
      const answer = html.indexOf("Quick answer");
      const toc = html.indexOf("On this page");
      expect(answer, `${p.slug}: the question is missing from the built page`).toBeGreaterThan(-1);
      if (toc > -1) expect(answer, `${p.slug}: the contents list precedes the answer`).toBeLessThan(toc);
    }
  });

  it.runIf(built)("the reading list renders, and the automatic three do not render beside it", () => {
    /*
     * One list, not two. The automatic "Read next" is three category neighbours and is right for a
     * post with obvious ones; a page written as the hub of a cluster names its own eight. Both at
     * once is two lists a reader scrolls past.
     */
    for (const p of TYPE) {
      if (p.related.length === 0) continue;
      const html = readFileSync(join(OUT_DIR, p.dir, p.slug, "index.html"), "utf8");
      expect(html, `${p.slug}: no related reading block`).toMatch(/Related reading/);
      // Only the blog route has an automatic list to compete with; the commercial renderer has none.
      if (p.dir === "blog") expect(html, `${p.slug}: both reading lists rendered`).not.toMatch(/Read next/);
    }
  });

  it.runIf(built)("a published page of this type has three contextual inbound sources", async () => {
    /*
     * Sprint SEO-4 §4's own precondition, and the evidence for it is in SEO-4 §0: thirteen pages
     * published into a domain with one external backlink were crawled and declined. A new page with
     * no sentence anywhere pointing at it is a new page to be declined.
     *
     * Drafts are exempt by construction — nothing may link to one — which is why this runs on the
     * published ones only, and why publishing one later means adding its inbound links first.
     */
    const { buildGraph } = await import("../scripts/link-graph.mjs");
    const graph = buildGraph();
    const thin = TYPE.filter((p) => !p.draft && p.question)
      .map((p) => [`/${p.dir}/${p.slug}/`, graph.get(`/${p.dir}/${p.slug}/`)?.from.size ?? 0] as const)
      .filter(([, n]) => n < 3);
    expect(thin, "each needs a sentence on three other pages that links to it").toEqual([]);
  });
});

/**
 * THE MACHINE-READABLE TEXT FILES CARRY NO BYTE ABOVE 0x7F.
 *
 * `/llms.txt` and `/llms-full.txt` are route handlers that return `charset=utf-8` in their own
 * code, and `output: "export"` throws that header away: the file is written to disk and nginx types
 * it from the extension, whose default for `.txt` has no charset. Measured live on 13 October 2026 —
 * `content-type: text/plain`, over forty-six correct UTF-8 em dashes that a Latin-1 client renders
 * as mojibake in the middle of sentences written for machines.
 *
 * `deploy/nginx-cache.conf` fixes it at the header and has never been applied on the host, so the
 * files stop depending on the header: ASCII is a subset of UTF-8, Latin-1 and Windows-1252 alike.
 * `src/lib/ascii.ts` folds them and throws on a character it has no mapping for, which fails the
 * build. This is the other half, asserted over the bytes of the shipped file rather than over the
 * source — a fold that stopped being applied at one call site is exactly the failure to catch.
 *
 * `ai-products.json` is deliberately NOT included. JSON text is UTF-8 by specification (RFC 8259),
 * so `application/json` with no charset parameter is unambiguous and the em dash in it is safe.
 */
describe("the files written for machines are ASCII", () => {
  const OUT_DIR = join(SITE, "out");
  const built = existsSync(OUT_DIR);

  it.runIf(built)("llms.txt and llms-full.txt have no byte above 0x7F", () => {
    for (const name of ["llms.txt", "llms-full.txt"]) {
      const bytes = readFileSync(join(OUT_DIR, name));
      const at = bytes.findIndex((b) => b > 0x7f);
      const near = at === -1 ? "" : JSON.stringify(bytes.subarray(Math.max(0, at - 50), at + 50).toString("utf8"));
      expect(at, `${name}: a non-ASCII byte at ${at} — ${near}`).toBe(-1);
    }
  });

  it.runIf(built)("and still say what they said, rather than having been emptied", () => {
    // A fold that threw everything away would also pass the test above.
    for (const name of ["llms.txt", "llms-full.txt"]) {
      const text = readFileSync(join(OUT_DIR, name), "utf8");
      expect(text.length, `${name} is too short to be the file`).toBeGreaterThan(20000);
      expect(text, `${name}: the em dashes did not become the replacement`).toContain(" -- ");
      expect(text, `${name}: a rupee figure lost its unit`).toMatch(/Rs \d/);
    }
  });
});

/**
 * STRUCTURED DATA CARRIES TEXT, NOT MARKDOWN.
 *
 * `postFaqs` feeds `acceptedAnswer.text` in the FAQPage block, and for most of this site's life it
 * handed over the raw markdown. An answer containing a link shipped its brackets, its parentheses
 * and its URL to Google mid-sentence; `**not**` shipped its asterisks. Measured when it was found:
 * **sixty of sixty-three posts**, fifty-four of them written long before the sprint that caught it.
 *
 * It survived because the visible page was never wrong — that renders through `renderMarkdown` —
 * so no amount of reading the page would show it. The only way to see it is to parse the JSON out of
 * the built HTML, which is what this does.
 *
 * Asserted over EVERY post rather than over the new ones, because the defect was site-wide and a
 * guard scoped to the pages that happened to expose it would let the other fifty-four regress.
 */
describe("the FAQ structured data is text, not markdown", () => {
  const OUT_DIR = join(SITE, "out");
  const built = existsSync(OUT_DIR);
  const pages = built
    ? readdirSync(join(OUT_DIR, "blog"), { withFileTypes: true })
        .filter((e) => e.isDirectory() && existsSync(join(OUT_DIR, "blog", e.name, "index.html")))
        .map((e) => e.name)
    : [];

  /** Every FAQPage block on a page, parsed. A page with no FAQ contributes nothing. */
  const faqsOf = (slug: string) => {
    const html = readFileSync(join(OUT_DIR, "blog", slug, "index.html"), "utf8");
    const out: { name: string; text: string }[] = [];
    for (const m of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
      let parsed: unknown;
      try { parsed = JSON.parse(m[1]); } catch { continue; }
      const d = parsed as { "@type"?: string; mainEntity?: { name: string; acceptedAnswer: { text: string } }[] };
      if (d["@type"] !== "FAQPage") continue;
      for (const q of d.mainEntity ?? []) out.push({ name: q.name, text: q.acceptedAnswer.text });
    }
    return out;
  };

  it.runIf(built)("no answer carries a markdown link, a code span or an emphasis marker", () => {
    const offenders: string[] = [];
    for (const slug of pages)
      for (const { name, text } of faqsOf(slug)) {
        /*
         * A markdown link is the expensive one — it puts a URL inside a sentence an answer engine
         * may read aloud. The asterisk pattern deliberately excludes a bare `*` followed by a
         * space, which is a multiplication sign or a footnote marker in prose and not emphasis.
         */
        if (/\[[^\]]+\]\([^)]*\)|`|\*\*|(?<!\w)\*(?!\s)/.test(text))
          offenders.push(`${slug}: ${name}`);
      }
    expect(offenders, "postFaqs must strip markdown before it reaches structured data").toEqual([]);
  });

  it.runIf(built)("no answer carries a URL at all", () => {
    /*
     * Separate from the above because a bare URL typed into an answer would pass the markdown test
     * and is the same defect: structured data has no business carrying navigation.
     */
    const offenders: string[] = [];
    for (const slug of pages)
      for (const { name, text } of faqsOf(slug))
        if (/https?:\/\/|\(\/[a-z]/.test(text)) offenders.push(`${slug}: ${name}`);
    expect(offenders, "an answer is prose; put the link in the visible page").toEqual([]);
  });

  it.runIf(built)("the answers are not empty, so the guard above is measuring something", () => {
    /*
     * The failure this exists for: a stripper that strips everything. Both tests above pass
     * vacuously on an empty string, and they would pass on all sixty-three pages at once.
     */
    const all = pages.flatMap((s) => faqsOf(s));
    expect(all.length, "no FAQ structured data was found at all").toBeGreaterThan(100);
    for (const { name, text } of all) expect(text.length, `${name}: empty answer`).toBeGreaterThan(20);
  });
});

/**
 * THE COMMERCIAL LAYER — `/solutions/` AND `/enterprise/` (Sprint SEO-5).
 *
 * Twenty pages and two hubs, all built unpublished and flipped on a schedule, which makes the
 * publication machinery load-bearing in a way it has not been before: a mistake here does not show a
 * wrong page, it shows a page that was not supposed to exist yet.
 *
 * The guard that matters most is the third one. A link to a page that is not live yet is written NOW,
 * into the body prose of live pages, because nobody comes back on the flip date to add it — and it
 * has to be invisible until the target is live. That is two opposite requirements on one line of
 * markdown, resolved by suppressing the anchor at render. The §7.1 negative control found that this
 * was silently not covering `/solutions/` at all, so it is asserted here rather than trusted.
 */
describe("the commercial layer is held back correctly", async () => {
  const OUT_DIR = join(SITE, "out");
  const built = existsSync(OUT_DIR);
  const commercial = await import("../src/lib/commercial");
  const held = await import("../src/lib/held-back");
  const ALL = commercial.everyCommercialPage();

  it("every page declares its publication state explicitly", () => {
    /*
     * The loader defaults `draft` to TRUE for this layer — the opposite of the blog's default, and
     * deliberate, because the whole layer is built unpublished. That default is a safety net and not
     * a licence: a page with no `draft:` line is far more likely to be unfinished than deliberate.
     */
    expect(ALL.length).toBeGreaterThanOrEqual(20);
    for (const p of ALL) {
      const raw = src(`content/${p.section}/${p.slug}.md`);
      expect(raw, `${p.section}/${p.slug} does not declare draft:`).toMatch(/^draft: (true|false)$/m);
      expect(p.question, `${p.section}/${p.slug}: a question a person would type ends in one`).toMatch(/\?$/);
      expect(p.related.length, `${p.section}/${p.slug}: six to eight reading-list entries`).toBeGreaterThanOrEqual(6);
      /*
       * AND THE QUERY IT EXISTS TO ANSWER, declared before the flip rather than on the day.
       *
       * `seo-intent.ts` derives an entry from this when the page is published, and its own guard
       * refuses a sitemap URL that has no stated intent. Without the field the whole layer was
       * un-flippable: every one of the twenty dates would have turned the suite red, and the only
       * way to find that was to flip a page locally and run it.
       */
      expect(p.keyword, `${p.section}/${p.slug}: no keyword: in front matter`).not.toBe("");
    }
  });

  it("every page's intent entry appears exactly when the page does", () => {
    /*
     * The two halves of the intent guard pull in opposite directions — a sitemap URL with no entry
     * fails one, an entry with no sitemap URL fails the other — so this asserts the derivation
     * tracks `draft` rather than that the map is right today. A draft must have no entry; a
     * published page must have one, carrying the keyword the page itself declares.
     */
    const byUrl = new Map(intentMap().map((e) => [e.url, e]));
    for (const p of ALL) {
      const url = commercial.pathOf(p);
      if (p.draft) expect(byUrl.has(url), `${url} is a draft with an intent entry`).toBe(false);
      else expect(byUrl.get(url)?.primary, `${url} is published with no intent entry`).toBe(p.keyword);
    }
  });

  it("every page names what the software must not pretend to do", () => {
    /*
     * The house claims rule applied to marketing copy. These pages assert product behaviour, so each
     * carries the column that bounds the assertion — and on the gated subjects it is the only honest
     * thing the page can say about the feature.
     */
    /*
     * The DEVICE is what is asserted, not one wording of it. An artefact page carries a three-column
     * table whose last column is "what it must not pretend to do"; a persona page carries a section
     * instead, because a role's limits are about what the software will not do for the reader rather
     * than about a capability. Both are the house claims rule applied to marketing copy, and the
     * alternation below is the set of headings the layer actually uses — a page that invents a
     * seventh phrasing fails here, which is the right outcome: the device should be recognisable.
     */
    for (const p of ALL) {
      expect(p.body, `${p.section}/${p.slug}: no limits column and no limits section`)
        .toMatch(/must not pretend to do|must not be allowed to pretend|does \*\*not\*\* do|not yet offered|not offered|does not do for you|cannot answer, and should not claim to/);
    }
  });

  it("heldBackPaths knows every section a page can live in", () => {
    /*
     * THE BUG THE §7.1 CONTROL FOUND, asserted so it cannot return.
     *
     * `held-back.ts` was written when every held-back page was a blog or help draft. Four pages then
     * moved into `/solutions/`, the module knew nothing about that section, and every inbound link
     * written for them rendered as a live anchor into a `noindex` page on three live posts. It
     * typechecked, and the only way to see it was to build and grep the output.
     *
     * So this asserts the INVARIANT rather than the fix: every draft page in the commercial layer is
     * in the held-back set. A new section added without teaching this module about it fails here.
     */
    const paths = held.heldBackPaths();
    const missing = ALL.filter((p) => p.draft).map(commercial.pathOf).filter((x) => !paths.has(x));
    expect(missing, "a draft page the suppression does not know about is a live link to a noindex page").toEqual([]);
  });

  it.runIf(built)("no live page renders a link to a held-back page", () => {
    /*
     * The whole mechanism, asserted over the BUILT OUTPUT and over every page rather than over the
     * ones that happen to have such links today. A draft page is excluded as a source because it
     * keeps its links on purpose: it is noindex and in no listing, so it creates no crawl path, and a
     * reviewer should be able to follow one page of a new layer to the next.
     */
    const paths = [...held.heldBackPaths()];
    const draftFiles = new Set(ALL.filter((p) => p.draft).map((p) => join(OUT_DIR, p.section, p.slug, "index.html")));
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : e.name === "index.html" ? [join(dir, e.name)] : []);
    const offenders: string[] = [];
    for (const file of walk(OUT_DIR)) {
      if (draftFiles.has(file)) continue;
      const html = readFileSync(file, "utf8");
      // A blog or help draft's own page is also exempt, for the same reason.
      if (/<meta name="robots" content="noindex/.test(html)) continue;
      for (const p of paths) if (html.includes(`href="${p}"`)) offenders.push(`${relative(OUT_DIR, file)} -> ${p}`);
    }
    expect(offenders, "a live page is linking into a page that has not been published").toEqual([]);
  });

  it.runIf(built)("a hub lists only its published children", () => {
    /*
     * A hub's content IS links to its children, which is why both hubs are held back until at least
     * three of theirs are live — publish one on day one and a crawler gets a heading above an empty
     * list. This asserts the other half: that the list is built from the published loader, so a hub
     * flipped early cannot become the crawl path into the rest of the layer.
     */
    for (const section of ["solutions", "enterprise"] as const) {
      const html = readFileSync(join(OUT_DIR, section, "index.html"), "utf8");
      const leaked = commercial.allCommercial(section)
        .filter((p) => p.draft)
        .filter((p) => html.includes(`href="/${section}/${p.slug}/"`));
      expect(leaked.map((p) => p.slug), `${section} hub links to an unpublished child`).toEqual([]);
    }
  });

  it.runIf(built)("every published page of the layer has three contextual inbound sources", async () => {
    /*
     * THE PRECONDITION FOR A FLIP, OVER BOTH SECTIONS.
     *
     * The SEO-4 guard above covers `/blog/` and `/solutions/` — it reads the page type, so it never
     * saw `/enterprise/`, and four of the twenty pages could have been flipped with nothing pointing
     * at them. This one is keyed on the layer instead, so a new section is covered the day it exists.
     *
     * `buildGraph` now skips a `noindex` page as a SOURCE, so these are live sources only: a link
     * from a page that is itself held back passes no weight, and counting it was the weakness
     * SEO-5 reported and measured around by hand.
     */
    const { buildGraph } = await import("../scripts/link-graph.mjs");
    const graph = buildGraph();
    const thin = ALL.filter((p) => !p.draft)
      .map((p) => [commercial.pathOf(p), graph.get(commercial.pathOf(p))?.from.size ?? 0] as const)
      .filter(([, n]) => n < 3);
    expect(thin, "each needs a sentence on three other LIVE pages that links to it").toEqual([]);
  });

  it.runIf(built)("every page carries the blocks, read from the rendered output", () => {
    for (const p of ALL) {
      const html = readFileSync(join(OUT_DIR, p.section, p.slug, "index.html"), "utf8");
      expect(html, `${p.slug}: no quick answer`).toMatch(/Quick answer/);
      expect(html, `${p.slug}: the question is not rendered`).toContain(p.question.replace(/&/g, "&amp;"));
      expect(html, `${p.slug}: no table`).toMatch(/<table/);
      expect(html, `${p.slug}: no FAQ`).toMatch(/Frequently asked questions/);
      expect(html, `${p.slug}: no reading list`).toMatch(/Related reading/);
      if (p.draft) expect(html, `${p.slug}: a draft with no banner`).toMatch(/Draft — pending review/);
    }
  });
});

/**
 * Nothing the build ships sends a crawler to a URL that does not exist, or through two redirects.
 *
 * Search Console, 7 Nov 2026: ten URLs shaped like `/gold-loan-software/-53` returning 404, and
 * four no-slash URLs (`/security`, `/compliance`, `/reports`, `/platform`) as redirect errors.
 *
 * The first was not a link at all. `proseLinks` keyed its anchors `${href}-${offset}`, React
 * serialises keys into the page's inline payload, and a crawler reads any quoted string that looks
 * like a path as one. So the guard is over every quoted string in the output, not only `href`.
 *
 * The second is the host's: a static export cannot redirect, and the site answered
 * http → https → trailing slash as two hops. What the build can guarantee is that no link of its
 * own ever needs a redirect — every internal href is the final URL — and `deploy/nginx-redirects.conf`
 * carries the one-hop rules for everything arriving from outside.
 */
describe("no link needs a redirect and none is broken", () => {
  const OUT = resolve(__dirname, "../out");
  const files = (pattern: string) =>
    execSync(`find ${OUT} -name '${pattern}'`, { encoding: "utf8" }).trim().split("\n").filter(Boolean);

  it("keys an inline prose link on nothing that reads as a path", () => {
    const code = stripComments(src("src/lib/prose-links.tsx"));
    expect(code).toMatch(/key=\{i\}/);
    expect(code).not.toMatch(/key=\{`/);
  });

  it.runIf(existsSync(OUT))("ships no quoted string shaped like /page/-number", () => {
    const hits: string[] = [];
    for (const f of [...files("*.html"), ...files("*.txt")]) {
      for (const m of readFileSync(f, "utf8").matchAll(/["'](\/[a-z0-9/-]*\/-\d+\/?)\\?["']/g)) {
        hits.push(`${f.replace(`${OUT}/`, "")} → ${m[1]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it.runIf(existsSync(OUT))("points every internal href at a page that exists, at its final URL", () => {
    const broken = new Set<string>();
    const redirecting = new Set<string>();
    const relativeHref = new Set<string>();
    let checked = 0;
    for (const f of files("*.html")) {
      const page = f.replace(`${OUT}/`, "");
      for (const m of readFileSync(f, "utf8").matchAll(/href="([^"]*)"/g)) {
        const raw = m[1].replace(/&amp;/g, "&");
        if (/^(https?:|mailto:|tel:|#|data:)/.test(raw) || raw === "") continue;
        if (!raw.startsWith("/")) { relativeHref.add(`${page} → ${raw}`); continue; }
        if (raw.startsWith("//")) continue;
        const path = decodeURI(raw.split("#")[0].split("?")[0]);
        checked++;
        if (path.endsWith("/")) {
          if (!existsSync(join(OUT, path, "index.html"))) broken.add(`${page} → ${raw}`);
        } else if (existsSync(join(OUT, path, "index.html"))) {
          redirecting.add(`${page} → ${raw}`); // a directory without its slash: the host redirects
        } else if (!existsSync(join(OUT, path))) {
          broken.add(`${page} → ${raw}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(1000); // a reader that found nothing proves nothing
    expect([...relativeHref]).toEqual([]);
    expect([...broken]).toEqual([]);
    expect([...redirecting]).toEqual([]);
  });

  it("lists every page in the sitemap at its trailing-slash URL", () => {
    // A file (llms.txt, ai-products.json) is its own final URL; a page is a directory.
    const bad = sitemap().map((e) => e.url).filter((u) => !u.endsWith("/") && !/\.[a-z]+$/.test(u));
    expect(bad).toEqual([]);
  });

  it("carries one-hop redirect rules for the host", () => {
    const conf = src("deploy/nginx-redirects.conf");
    // every rule returns the final URL: canonical scheme, canonical host, trailing slash
    const returns = [...conf.matchAll(/^\s*return 301 (\S+);/gm)].map((m) => m[1]);
    expect(returns.length).toBeGreaterThanOrEqual(3);
    for (const r of returns) expect(r).toMatch(/^https:\/\/lenviq\.in/);
    expect(conf).toMatch(/\/-\\d\+/);
  });
});

/**
 * Structured data says what the page says, once.
 *
 * Read from the built HTML, never from a component: a node a template *would* emit is not a node.
 * `scripts/check-jsonld.mjs` holds the other half — every type and property against schema.org's
 * own vocabulary — and is not run here because it needs the vocabulary file from the network.
 */
describe("structured data matches the page it is on", () => {
  const OUT = resolve(__dirname, "../out");
  type Node = Record<string, any>;
  const page = (path: string) => readFileSync(join(OUT, path, "index.html"), "utf8");
  const nodes = (html: string): Node[] =>
    [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#x27": "'", "#39": "'", nbsp: " " };
  const visible = (html: string) =>
    html
      .replace(/<script[\s\S]*?<\/script>/g, " ")
      .replace(/<style[\s\S]*?<\/style>/g, " ")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<[^>]+>/g, "")
      .replace(/&([a-z0-9#]+);/gi, (m, e) => entities[e] ?? m)
      .replace(/\s+/g, " ");
  const meta = (html: string) =>
    (/<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "").replace(/&([a-z0-9#]+);/gi, (m, e) => entities[e] ?? m);
  const all = () =>
    execSync(`find ${OUT} -name index.html`, { encoding: "utf8" }).trim().split("\n")
      .map((f) => f.replace(OUT, "").replace(/index\.html$/, ""));

  const PRODUCT_PAGES = [
    "/platform/", "/loan-origination-software/", "/loan-management-system/", "/compliance/",
    "/loan-against-property-software/", "/gold-loan-software/", "/personal-loan-software/",
    "/vehicle-loan-software/", "/business-loan-software/", "/cash-credit-software/", "/microfinance-software/",
  ];

  it.runIf(existsSync(OUT))("declares the organisation once on the home page, as the brief states it", () => {
    const orgs = nodes(page("/")).filter((n) => n["@type"] === "Organization");
    expect(orgs).toHaveLength(1);
    const org = orgs[0];
    expect(org.name).toBe("Lenviq");
    expect(org.legalName).toBe(COMPANY.legalName);
    expect(org.url).toBe("https://lenviq.in/");
    expect(org.logo).toBe("https://lenviq.in/brand/lockup-horizontal.svg");
    expect(org.email).toBe(COMPANY.email);
    expect(org.telephone).toBe(COMPANY.phone);
    // the address is the one the contact page prints, part for part
    const contact = visible(page("/contact/"));
    for (const part of [org.address.streetAddress, org.address.addressLocality, org.address.addressRegion, org.address.postalCode]) {
      expect(contact, `the contact page does not show "${part}"`).toContain(part);
    }
  });

  it.runIf(existsSync(OUT))("describes the product on every product page, from that page's own description", () => {
    const names = new Set<string>();
    for (const p of PRODUCT_PAGES) {
      const html = page(p);
      const apps = nodes(html).filter((n) => n["@type"] === "SoftwareApplication");
      expect(apps, `${p}: ${apps.length} SoftwareApplication nodes`).toHaveLength(1);
      const app = apps[0];
      expect(app.name, p).toMatch(/^Lenviq/);
      expect(app.applicationCategory, p).toBe("BusinessApplication");
      expect(app.operatingSystem, p).toBe("Web");
      expect(app.url, p).toBe(`https://lenviq.in${p}`);
      expect(app.description, `${p}: not the meta description`).toBe(meta(html));
      expect(app.provider["@id"], p).toBe("https://lenviq.in/#organization");
      for (const k of ["offers", "price", "aggregateRating", "review"]) expect(app, `${p}: carries ${k}`).not.toHaveProperty(k);
      names.add(app.name);
    }
    expect(names.size).toBe(PRODUCT_PAGES.length); // each page names its own
    // ...and the home page, where a search for the name lands, carries the product too
    const home = nodes(page("/")).filter((n) => n["@type"] === "SoftwareApplication");
    expect(home).toHaveLength(1);
    expect(home[0]).toMatchObject({ name: "Lenviq", url: "https://lenviq.in/", description: meta(page("/")) });
    expect(home[0]).not.toHaveProperty("offers");
    expect(names).toContain("Lenviq gold loan software");
  });

  it.runIf(existsSync(OUT))("places product, tool and glossary pages with a breadcrumb that ends on the page", () => {
    const tools = all().filter((p) => /^\/tools\/[^/]+\/$/.test(p));
    const terms = all().filter((p) => /^\/glossary\/[^/]+\/$/.test(p));
    expect(tools.length).toBeGreaterThan(3);
    expect(terms.length).toBeGreaterThan(10);
    for (const p of [...PRODUCT_PAGES, ...tools, ...terms]) {
      const crumbs = nodes(page(p)).filter((n) => n["@type"] === "BreadcrumbList");
      expect(crumbs, `${p}: ${crumbs.length} breadcrumbs`).toHaveLength(1);
      const items = crumbs[0].itemListElement;
      expect(items.map((i: Node) => i.position), p).toEqual(items.map((_: Node, i: number) => i + 1));
      expect(items[0], p).toMatchObject({ name: "Home", item: "https://lenviq.in/" });
      expect(items[items.length - 1].item, p).toBe(`https://lenviq.in${p}`);
      // every step is a page that exists
      for (const i of items) expect(existsSync(join(OUT, new URL(i.item).pathname, "index.html")), `${p} → ${i.item}`).toBe(true);
      if (PRODUCT_PAGES.includes(p) && p !== "/platform/") expect(items[1], p).toMatchObject({ name: "Product", item: "https://lenviq.in/platform/" });
    }
  });

  it.runIf(existsSync(OUT))("marks up every FAQ block, with the words the page prints", () => {
    let withFaq = 0;
    for (const p of all()) {
      const html = page(p);
      const faqs = nodes(html).filter((n) => n["@type"] === "FAQPage");
      const hasBlock = /<h2[^>]*>(?:What lenders ask|Frequently asked questions|FAQs?)\b/i.test(html);
      if (hasBlock) expect(faqs, `${p}: an FAQ block with no FAQPage`).toHaveLength(1);
      expect(faqs.length, `${p}: more than one FAQPage`).toBeLessThanOrEqual(1);
      if (!faqs.length) continue;
      withFaq++;
      const text = visible(html);
      for (const q of faqs[0].mainEntity) {
        expect(text, `${p}: question not on the page — ${q.name}`).toContain(q.name.replace(/\s+/g, " "));
        if (PRODUCT_PAGES.includes(p)) {
          expect(text, `${p}: answer not on the page — ${q.name}`).toContain(q.acceptedAnswer.text.replace(/\s+/g, " "));
        }
      }
    }
    expect(withFaq).toBeGreaterThanOrEqual(PRODUCT_PAGES.length);
  });

  it.runIf(existsSync(OUT))("types a blog post as a BlogPosting published by the organisation", () => {
    // A renamed post leaves a shim at its old URL whose canonical is the new one. It is not a post.
    const posts = all()
      .filter((p) => /^\/blog\/[^/]+\/$/.test(p))
      .filter((p) => page(p).includes(`rel="canonical" href="https://lenviq.in${p}"`));
    expect(posts.length).toBeGreaterThan(20);
    for (const p of posts) {
      const post = nodes(page(p)).filter((n) => n["@type"] === "BlogPosting");
      expect(post, `${p}: ${post.length} BlogPosting nodes`).toHaveLength(1);
      const b = post[0];
      expect(visible(page(p)), `${p}: headline not on the page`).toContain(b.headline.replace(/\s+/g, " "));
      expect(b.datePublished, p).toMatch(/^\d{4}-\d{2}-\d{2}/);
      expect(b.dateModified >= b.datePublished, `${p}: modified before published`).toBe(true);
      expect(b.author, p).toMatchObject({ "@type": "Person" });
      expect(b.author.name, p).toBeTruthy();
      expect(b.publisher["@id"], p).toBe("https://lenviq.in/#organization");
    }
  });

  it.runIf(existsSync(OUT))("never repeats a type on one page, and never describes a second organisation", () => {
    for (const p of all()) {
      const ns = nodes(page(p));
      const types = ns.map((n) => n["@type"]);
      expect(new Set(types).size, `${p}: ${types.join(", ")}`).toBe(types.length);
      // every other mention of an organisation is a reference to the one declared in the layout
      const refs = JSON.stringify(ns.filter((n) => n["@type"] !== "Organization")).match(/"@type":"Organization"[^}]*/g) ?? [];
      for (const r of refs) expect(r, p).toContain('"@id":"https://lenviq.in/#organization"');
    }
  });

  it.runIf(existsSync(OUT))("claims nothing the site may not claim", () => {
    const banned = /RBI[- ]approved|ISO ?27001|SOC ?2|\bPCI\b|aggregateRating|ratingValue|reviewCount|No\. ?1\b|\bbest\b/i;
    for (const p of [...PRODUCT_PAGES, "/"]) {
      for (const n of nodes(page(p)).filter((x) => x["@type"] !== "FAQPage")) {
        expect(JSON.stringify(n), `${p} ${n["@type"]}`).not.toMatch(banned);
      }
    }
  });
});

/**
 * The title and the H1 say the term a lender searches for (SEO week 1, T3).
 *
 * The pages were headed by sentences about lending — "A gold book is priced by the day and released
 * by the clock" — which is a good line and tells a search result nothing. Each now opens on the
 * plain term and keeps the sentence beneath it. Read from the build, with the brand suffix on, so
 * what is asserted is what a search result shows.
 */
describe("titles and H1s name what the page is", () => {
  const OUT = resolve(__dirname, "../out");
  const html = (p: string) => readFileSync(join(OUT, p, "index.html"), "utf8");
  const decode = (s: string) =>
    s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/<!--.*?-->/g, "");
  const title = (h: string) => decode(/<title>([^<]*)<\/title>/.exec(h)?.[1] ?? "");
  const h1s = (h: string) => [...h.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim());

  const PAGES: [path: string, title: string, h1: string][] = [
    ["/", "Lenviq · Lending software for NBFCs in India", "Lending software for India’s NBFCs that can show its working"],
    ["/platform/", "NBFC software: origination, LMS and accounting · Lenviq", "NBFC software, from the lead to the closure letter."],
    ["/loan-management-system/", "Loan management software for NBFCs (LMS) · Lenviq", "Loan management software for NBFCs, from disbursement to the no-dues letter"],
    ["/loan-origination-software/", "Loan origination software (LOS) for NBFCs · Lenviq", "Loan origination software for NBFCs, from the enquiry to the release"],
    ["/loan-against-property-software/", "Loan against property software for NBFCs · Lenviq", "Loan against property software for NBFCs"],
    ["/gold-loan-software/", "Gold loan software for NBFCs: LTV, renewal, auction · Lenviq", "Gold loan software for NBFCs, built to the RBI 2025 Directions"],
    ["/microfinance-software/", "Microfinance software for NBFC-MFIs and JLG loans · Lenviq", "Microfinance and JLG loan software: one approval per centre, one account per member"],
    ["/compliance/", "NBFC compliance software: RBI returns, KFS, IRAC · Lenviq", "NBFC compliance software: 13 RBI positions and the direction each comes from"],
    ["/business-loan-software/", "Business loan software for NBFCs · Lenviq", "Business loan software for NBFCs, for borrowers that are not people"],
    ["/vehicle-loan-software/", "Vehicle loan software for NBFCs · Lenviq", "Vehicle loan software for NBFCs: the security drives away, and keeps its own calendar"],
    ["/personal-loan-software/", "Personal loan software for NBFCs · Lenviq", "Personal loan software for NBFCs: with no security, the file is the underwriting"],
    ["/cash-credit-software/", "Cash credit and overdraft software for NBFCs · Lenviq", "Cash credit and overdraft software for NBFCs, where there is no instalment to miss"],
    ["/blog/nbfc-software-complete-guide/", "What is NBFC software? Features and what to buy · Lenviq", "What is NBFC software? The features and layers of the stack"],
    ["/blog/loan-management-software-for-nbfc/", "How a loan management system works in an NBFC · Lenviq", "How a loan management system works in an NBFC"],
    ["/blog/gold-loan-management-software-nbfc/", "How to manage a gold loan book in an NBFC · Lenviq", "How to manage a gold loan book in an NBFC"],
  ];

  it.runIf(existsSync(OUT))("carries the agreed title and H1 on each of the fifteen pages", () => {
    for (const [p, t, h] of PAGES) {
      const page = html(p);
      expect(title(page), p).toBe(t);
      expect(h1s(page), p).toEqual([h]);
    }
  });

  it.runIf(existsSync(OUT))("says the count of positions the compliance page actually lists", () => {
    const page = html("/compliance/");
    const n = Number(/(\d+) RBI positions/.exec(h1s(page)[0])?.[1]);
    expect(n).toBeGreaterThan(0);
    // one anchored entry per position, inside the section the H1 introduces
    const section = page.slice(page.indexOf('id="positions"'), page.indexOf('id="classification"'));
    const listed = [...section.matchAll(/<div id="[a-z0-9-]+" class="scroll-mt-24"/g)].length;
    expect(listed).toBe(n);
  });

  it.runIf(existsSync(OUT))("keeps the line each page used to open on, under the new heading", () => {
    const kept: [string, string][] = [
      ["/loan-against-property-software/", "Most of a property loan happens before the money moves."],
      ["/gold-loan-software/", "A gold book is priced by the day and released by the clock."],
      ["/microfinance-software/", "One approval for the centre. An ordinary loan account for each member."],
      ["/blog/nbfc-software-complete-guide/", "NBFC software: the complete guide to what the stack actually contains"],
      ["/blog/loan-management-software-for-nbfc/", "Loan management software for an NBFC: what it has to do, and how to evaluate it"],
      ["/blog/gold-loan-management-software-nbfc/", "Gold loan management software for NBFCs: what the 2025 directions require"],
    ];
    for (const [p, line] of kept) {
      const page = decode(html(p));
      const at = page.indexOf(line);
      expect(at, `${p}: the old line is gone`).toBeGreaterThan(page.indexOf("</h1>"));
    }
  });

  it.runIf(existsSync(OUT))("has exactly one H1 on every page of the site", () => {
    const pages = execSync(`find ${OUT} -name index.html`, { encoding: "utf8" }).trim().split("\n");
    const wrong = pages
      // A page held out of the index is not a search result; `/preview/not-published/` is a notice with no heading.
      .filter((f) => !/<meta name="robots" content="noindex/.test(readFileSync(f, "utf8")))
      .map((f) => [f.replace(OUT, "").replace(/index\.html$/, ""), h1s(readFileSync(f, "utf8")).length] as const)
      .filter(([, n]) => n !== 1);
    expect(wrong).toEqual([]);
  });
});

/**
 * The pages that own a search are linked to in the words of that search (SEO week 1, T4).
 *
 * A footer link is the one link every page carries, so its text is the anchor a page is known by
 * site-wide; and a post about a subject links, early and in a sentence, to the page that sells it.
 */
describe("owner pages are linked in the words they own", () => {
  const OUT = resolve(__dirname, "../out");
  const html = (p: string) => readFileSync(join(OUT, p, "index.html"), "utf8");
  const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const anchor = (h: string, href: string, label: string) =>
    [...h.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].some((m) => m[1] === href && text(m[2]) === label);
  const MONEY = [
    "/platform/", "/loan-origination-software/", "/loan-management-system/", "/compliance/",
    "/personal-loan-software/", "/vehicle-loan-software/", "/loan-against-property-software/",
    "/gold-loan-software/", "/business-loan-software/", "/cash-credit-software/", "/microfinance-software/",
  ];

  it.runIf(existsSync(OUT))("names the product and every loan product in the footer", () => {
    const footer = /<footer\b[\s\S]*?<\/footer>/.exec(html("/"))![0];
    const want: [string, string][] = [
      ["/platform/", "NBFC software"], ["/loan-origination-software/", "Loan origination software"],
      ["/loan-management-system/", "Loan management software"], ["/compliance/", "Compliance"],
      ["/reports/", "Reports"], ["/security/", "Security"],
      ["/personal-loan-software/", "Personal loan software"], ["/vehicle-loan-software/", "Vehicle loan software"],
      ["/loan-against-property-software/", "Loan against property software"], ["/gold-loan-software/", "Gold loan software"],
      ["/business-loan-software/", "Business loan software"], ["/cash-credit-software/", "Cash credit software"],
      ["/microfinance-software/", "Microfinance software"],
    ];
    for (const [href, label] of want) expect(anchor(footer, href, label), `${href} as "${label}"`).toBe(true);
    // one link each: a page listed in two columns is the same anchor twice on every page
    for (const [href] of want) expect(footer.split(`href="${href}"`).length - 1, href).toBe(1);
  });

  it.runIf(existsSync(OUT))("links every product page to the platform as NBFC software", () => {
    for (const p of MONEY.filter((m) => m !== "/platform/")) expect(anchor(html(p), "/platform/", "NBFC software"), p).toBe(true);
  });

  it.runIf(existsSync(OUT))("links each post to its owner page inside the first two hundred words", () => {
    const early: [string, string, string][] = [
      ["/blog/nbfc-software-complete-guide/", "/platform/", "NBFC software"],
      ["/blog/loan-management-software-for-nbfc/", "/loan-management-system/", "loan management software for NBFCs"],
      ["/blog/how-to-choose-loan-management-software-nbfc/", "/loan-management-system/", "loan management software for NBFCs"],
      ["/blog/how-to-automate-loan-origination-nbfc/", "/loan-origination-software/", "loan origination software"],
      ["/blog/gold-loan-management-software-nbfc/", "/gold-loan-software/", "gold loan software"],
      ["/blog/rbi-returns-for-nbfcs/", "/compliance/", "NBFC compliance software"],
      ["/blog/how-to-generate-rbi-returns-nbfc/", "/compliance/", "NBFC compliance software"],
    ];
    for (const [p, href, label] of early) {
      // the article body: from the end of the H1 to the link
      const main = html(p).split("</h1>")[1];
      const m = new RegExp(`<a\\b[^>]*href="${href}"[^>]*>${label}</a>`).exec(main);
      expect(m, `${p}: no "${label}" link to ${href}`).not.toBeNull();
      // byline and reading time sit between the heading and the prose; they are well under fifty words
      expect(text(main.slice(0, m!.index)).split(" ").length, `${p}: the link is not early`).toBeLessThan(250);
    }
    // these two already linked to the owner page further down, in other words; both links stand
    expect(html("/blog/nbfc-software-complete-guide/").split('href="/platform/"').length - 1).toBeGreaterThanOrEqual(2);
    expect(html("/blog/loan-management-software-for-nbfc/").split('href="/loan-management-system/"').length - 1).toBeGreaterThanOrEqual(2);
    expect(anchor(html("/loan-origination-software/"), "/blog/what-is-a-loan-origination-system/", "what is a loan origination system")).toBe(true);
    expect(anchor(html("/glossary/dpd/"), "/blog/bucket-movement-and-flow-rates/", "delinquency bucket")).toBe(true);
  });

  it.runIf(existsSync(OUT))("puts every page in the sitemap within three clicks of home, and eight links behind each money page", () => {
    const links = (p: string) =>
      existsSync(join(OUT, p, "index.html"))
        ? [...new Set([...html(p).matchAll(/<a\b[^>]*href="(\/[^"#?]*)/g)].map((m) => m[1]))]
        : [];
    const depth = new Map<string, number>([["/", 0]]);
    let frontier = ["/"];
    while (frontier.length) {
      const next: string[] = [];
      for (const p of frontier) for (const t of links(p)) {
        if (!depth.has(t) && existsSync(join(OUT, t, "index.html"))) { depth.set(t, depth.get(p)! + 1); next.push(t); }
      }
      frontier = next;
    }
    const far = sitemap().map((e) => new URL(e.url).pathname).filter((p) => p.endsWith("/")).filter((p) => !((depth.get(p) ?? 99) <= 3));
    expect(far).toEqual([]);
    for (const m of MONEY) {
      const from = [...depth.keys()].filter((p) => p !== m && links(p).includes(m));
      expect(from.length, `${m}: ${from.length} pages link to it`).toBeGreaterThanOrEqual(8);
    }
  });
});

/**
 * The sitemap, the two text files and the IndexNow key agree about what is live (SEO week 1, T5).
 */
describe("the sitemap, llms files and IndexNow describe the same live site", () => {
  const OUT = resolve(__dirname, "../out");
  const read = (p: string) => readFileSync(join(OUT, p), "utf8");
  const entries = () =>
    [...read("sitemap.xml").matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => ({
      url: /<loc>([^<]+)<\/loc>/.exec(m[1])![1],
      lastmod: /<lastmod>([^<]+)<\/lastmod>/.exec(m[1])?.[1],
    }));
  const pagesOf = () => entries().filter((e) => e.url.endsWith("/"));
  const fullHistory = () => {
    try {
      return execSync("git rev-parse --is-shallow-repository", { cwd: SITE, encoding: "utf8" }).trim() === "false";
    } catch {
      return false;
    }
  };

  it.runIf(existsSync(OUT))("lists every indexable page that was built, and nothing that was not", () => {
    const built = execSync(`find ${OUT} -name index.html`, { encoding: "utf8" }).trim().split("\n")
      .filter((f) => !/<meta name="robots" content="noindex/.test(readFileSync(f, "utf8")))
      // a renamed post's shim: its canonical is somewhere else
      .filter((f) => {
        const p = f.replace(OUT, "").replace(/index\.html$/, "");
        return readFileSync(f, "utf8").includes(`rel="canonical" href="https://lenviq.in${p}"`);
      })
      .map((f) => `https://lenviq.in${f.replace(OUT, "").replace(/index\.html$/, "")}`)
      .sort();
    expect(pagesOf().map((e) => e.url).sort()).toEqual(built);
    // well formed: one loc per url, every loc on this host, no duplicates
    const urls = entries().map((e) => e.url);
    expect(new Set(urls).size).toBe(urls.length);
    for (const u of urls) expect(u).toMatch(/^https:\/\/lenviq\.in\//);
  });

  it.runIf(existsSync(OUT) && fullHistory())("dates each page from the last change to its own source, not from the build", () => {
    const es = entries();
    const built = Date.parse(JSON.parse(read("build-info.json")).builtAt);
    for (const e of es) {
      expect(e.lastmod, `${e.url}: no lastmod`).toBeTruthy();
      expect(Date.parse(e.lastmod!), `${e.url}: dated after the build`).toBeLessThanOrEqual(built);
    }
    // the defect: one date for the whole site
    expect(new Set(es.map((e) => e.lastmod!.slice(0, 10))).size).toBeGreaterThan(3);
    // a post's date is its file's last commit
    const slug = "rbi-key-facts-statement";
    const committed = execSync(`git log -1 --format=%cI -- content/blog/${slug}.md`, { cwd: SITE, encoding: "utf8" }).trim();
    const listed = es.find((e) => e.url === `https://lenviq.in/blog/${slug}/`)!.lastmod!;
    expect(Date.parse(listed)).toBe(Date.parse(committed));
    // two glossary terms share one file and still carry their own dates when only one was edited
    const term = (s: string) => es.find((e) => e.url === `https://lenviq.in/glossary/${s}/`)!.lastmod!;
    expect(Date.parse(term("dpd"))).toBeGreaterThan(Date.parse(term("npa")));
  });

  it("stamps no page with the time of the build", () => {
    const code = stripComments(src("src/app/sitemap.ts")) + stripComments(src("src/lib/site-index.ts"));
    expect(code).not.toMatch(/new Date\(\)/);
  });

  it.runIf(existsSync(OUT))("names every live page in llms.txt and in llms-full.txt", () => {
    for (const file of ["llms.txt", "llms-full.txt"]) {
      const text = read(file);
      const missing = pagesOf().map((e) => e.url).filter((u) => !new RegExp(`${u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9/-])`).test(text));
      expect(missing, `${file} does not name these`).toEqual([]);
      // and nothing that is not live
      const named = [...text.matchAll(/https:\/\/lenviq\.in\/[a-z0-9/-]*\//g)].map((m) => m[0]);
      const live = new Set(pagesOf().map((e) => e.url));
      expect([...new Set(named)].filter((u) => !live.has(u)), `${file} names a page that is not live`).toEqual([]);
    }
  });

  it.runIf(existsSync(OUT))("serves the IndexNow key at the site root", () => {
    const { host, key } = JSON.parse(src("indexnow.json"));
    expect(host).toBe("lenviq.in");
    expect(key).toMatch(/^[a-f0-9]{32}$/);
    expect(read(`${key}.txt`)).toBe(key);
  });

  it.runIf(existsSync(OUT))("sends nothing on a dry run, and records nothing", () => {
    const state = join(SITE, ".indexnow-state.json");
    const before = existsSync(state) ? readFileSync(state, "utf8") : null;
    // every request the script could make is refused, so a dry run that reached the network would fail
    const out = execSync(
      `node --import 'data:text/javascript,globalThis.fetch=()=>{throw new Error("network reached")}' scripts/indexnow.mjs --dry-run --all`,
      { cwd: SITE, encoding: "utf8" },
    );
    expect(out).toMatch(/DRY RUN — nothing sent/);
    expect(out).toContain(`${entries().length} pages`);
    expect(existsSync(state) ? readFileSync(state, "utf8") : null).toBe(before);
  });
});
