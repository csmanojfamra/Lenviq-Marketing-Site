import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { publishedPosts } from "@/lib/content";
import { publishedHelp } from "@/lib/help";
import { TERMS } from "@/lib/glossary";
import { PRODUCTS } from "@/lib/products";
import { TOOLS } from "@/lib/tools";
import { publishedRoutes } from "@/lib/publication";
import { publishedCommercial, pathOf } from "@/lib/commercial";
import { lastChanged, lastChangedEntry, latest } from "@/lib/last-changed";

/**
 * EVERY LIVE PAGE, ONCE — for the sitemap, `llms.txt` and `llms-full.txt`.
 *
 * Each of the three kept its own list. The sitemap mapped over the loaders; the two text files
 * named pages by hand, and by the time anyone compared them `llms.txt` was missing 59 of the
 * sitemap's pages and `llms-full.txt` 21 — the origination and servicing pages among them. A page
 * added tomorrow is added here and reaches all three.
 *
 * "Live" is the publication rule and nothing else: a route page whose state is `published`, and a
 * content file whose front matter does not say `draft`. A held-back page is in none of the three.
 */
export interface LivePage {
  path: string;
  /** What the page is called in a list. */
  title: string;
  /** One line on what is there, where the source has one. */
  note?: string;
  group: Group;
  lastModified?: Date;
  changeFrequency?: "weekly" | "monthly";
  priority: number;
}

export const GROUPS = ["Product", "By loan product", "Free tools", "Glossary", "Writing", "Help", "Solutions", "Enterprise", "Company"] as const;
export type Group = (typeof GROUPS)[number];

/** The hand-written pages: what each is called, which list it belongs in, and what else it is made of. */
const ROUTE: Record<string, { title: string; note?: string; group: Group; sources?: string[] }> = {
  "/": { title: "Lenviq", note: "what the product is and who it is for", group: "Product" },
  "/platform/": { title: "NBFC software", note: "the modules, from lead to closure", group: "Product" },
  "/loan-origination-software/": { title: "Loan origination software", note: "lead to disbursement", group: "Product" },
  "/loan-management-system/": { title: "Loan management software", note: "disbursement to the no-dues letter", group: "Product" },
  "/compliance/": { title: "Compliance", note: "each regulatory position with the direction it comes from", group: "Product" },
  "/reports/": { title: "Reports", note: "the reports produced, and the date each is as at", group: "Product" },
  "/security/": { title: "Security", note: "hosting, access control, tenancy and audit", group: "Product" },
  "/signup/": { title: "Sign up", note: "ask for an account", group: "Company" },
  "/about/": { title: "About", note: "the company behind the product", group: "Company" },
  "/contact/": { title: "Contact", note: "demo requests, phone and email", group: "Company" },
  "/privacy/": { title: "Privacy policy", group: "Company", sources: ["content/legal/privacy.md"] },
  "/terms/": { title: "Terms", group: "Company", sources: ["content/legal/terms.md"] },
  "/blog/": { title: "Blog", note: "every post", group: "Writing", sources: ["content/blog"] },
  "/glossary/": { title: "Glossary", note: "Indian lending and RBI terms", group: "Glossary", sources: ["src/lib/glossary.ts"] },
  "/help/": { title: "Help", note: "how to run the product", group: "Help", sources: ["content/help"] },
};

const appFile = (path: string) => (path === "/" ? "src/app/page.tsx" : `src/app${path}page.tsx`);

/** The spec file a product's slug is declared in — found, not assumed from its name. */
function productSource(slug: string): string[] {
  const dir = "src/lib/products";
  const file = readdirSync(join(process.cwd(), dir)).find((f) =>
    readFileSync(join(process.cwd(), dir, f), "utf8").includes(`slug: "${slug}"`),
  );
  return [...(file ? [`${dir}/${file}`] : []), `src/app/${slug}/page.tsx`];
}

export function livePages(): LivePage[] {
  const routes = publishedRoutes().map((p): LivePage => {
    const r = ROUTE[p.path];
    if (!r) throw new Error(`site-index: ${p.path} is published and has no entry in ROUTE — name it there.`);
    return {
      path: p.path, title: r.title, note: r.note, group: r.group,
      lastModified: lastChanged([appFile(p.path), ...(r.sources ?? [])]),
      changeFrequency: p.changeFrequency, priority: p.priority,
    };
  });

  return [
    ...routes,
    ...PRODUCTS.map((p): LivePage => ({
      path: `/${p.slug}/`, title: p.title, note: p.description, group: "By loan product",
      lastModified: lastChanged(productSource(p.slug)), changeFrequency: "monthly", priority: 0.9,
    })),
    {
      path: "/tools/", title: "Free tools", note: "calculators, no sign-up", group: "Free tools",
      lastModified: lastChanged(["src/app/tools/page.tsx", "src/lib/tools/index.ts"]), changeFrequency: "monthly", priority: 0.7,
    },
    ...TOOLS.map((t): LivePage => ({
      path: `/tools/${t.slug}/`, title: t.name, note: t.description, group: "Free tools",
      lastModified: latest(lastChangedEntry("src/lib/tools/index.ts", t.slug), lastChanged([`src/app/tools/${t.slug}`])),
      changeFrequency: "monthly", priority: 0.7,
    })),
    ...TERMS.map((t): LivePage => ({
      path: `/glossary/${t.slug}/`, title: t.term, note: t.short, group: "Glossary",
      lastModified: lastChangedEntry("src/lib/glossary.ts", t.slug), priority: 0.5,
    })),
    ...publishedPosts().map((p): LivePage => ({
      path: `/blog/${p.slug}/`, title: p.title, note: p.description, group: "Writing",
      /*
       * The file's own history; and where that cannot be read, the date the post states for
       * itself, which is the one date on this site that does not need a repository to be true.
       */
      lastModified: lastChanged([`content/blog/${p.slug}.md`]) ?? new Date(p.updated ?? p.date), priority: 0.6,
    })),
    ...publishedHelp().map((p): LivePage => ({
      path: `/help/${p.slug}/`, title: p.title, note: p.description, group: "Help",
      lastModified: lastChanged([`content/help/${p.slug}.md`]), priority: 0.5,
    })),
    ...(["solutions", "enterprise"] as const).flatMap((section) =>
      publishedCommercial(section).map((p): LivePage => ({
        path: pathOf(p), title: p.title, note: p.description, group: section === "solutions" ? "Solutions" : "Enterprise",
        lastModified: lastChanged([`content/${section}/${p.slug}.md`]), changeFrequency: "monthly", priority: p.priority,
      })),
    ),
  ];
}

/** The newest change anywhere — the date of a file that is rebuilt from all of them. */
export const siteLastChanged = (): Date | undefined => latest(...livePages().map((p) => p.lastModified));

/**
 * A grouped list of every live page a text file does not already name, as markdown.
 *
 * `already` is the text written so far: a page linked by hand above, with a better line than this
 * would give it, is not listed a second time.
 */
export function everyPageSection(already: string, line: (p: LivePage, url: string) => string, url: (path: string) => string): string {
  const out: string[] = [];
  for (const g of GROUPS) {
    const rest = livePages().filter((p) => p.group === g && !new RegExp(`${url(p.path).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9/-])`).test(already));
    if (rest.length) out.push(`### ${g}\n\n${rest.map((p) => line(p, url(p.path))).join("\n")}`);
  }
  return out.join("\n\n");
}
