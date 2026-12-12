import { SITE, COMPANY, absolute } from "@/lib/site";

/**
 * EVERY PIECE OF STRUCTURED DATA ON THE SITE IS BUILT HERE.
 *
 * It was written out by hand in ten files, and the ten had drifted: the company was named by its
 * legal name in one node and not at all in another, each page declared its own anonymous
 * `Organization` as publisher — so a reader of one blog post met three organisations where there is
 * one — and four of the pages that describe the product carried no `SoftwareApplication` at all.
 *
 * Three rules, and the tests in `tests/site.test.ts` hold all three over the built pages:
 *
 * 1. **One organisation.** It is declared once, in the root layout, with an `@id`. Everything else
 *    refers to it by that `@id` (`ORG_REF`) — as `provider`, as `publisher` — and never describes
 *    it again.
 * 2. **Nothing a page does not say.** A description is the page's own meta description, a question
 *    is one printed on the page, a date is the one in the post's front matter. No `offers`, no
 *    price, no `aggregateRating`, no `review` on anything that describes the platform: the site
 *    states none, and a machine reading a rating cannot tell that it was invented.
 * 3. **One node per type per page.** Two `SoftwareApplication` nodes on one page are two
 *    applications to whoever parses it.
 */
export const ORG_ID = `${SITE.url}/#organization`;
export const SITE_ID = `${SITE.url}/#website`;

/** A reference to the one Organization. Named as well, so a consumer that does not resolve `@id` still has a name. */
export const ORG_REF = { "@type": "Organization", "@id": ORG_ID, name: SITE.name } as const;

type Json = Record<string, unknown>;

/** The company, once. `name` is what the product is called; `legalName` is who stands behind it. */
export function organization(): Json {
  const org: Json = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: SITE.name,
    legalName: COMPANY.legalName,
    url: absolute("/"),
    logo: absolute("/brand/lockup-horizontal.svg"),
    email: COMPANY.email,
    telephone: COMPANY.phone,
  };
  /*
   * A registration number appears only where it is confirmed, never filled with a plausible value.
   * The CIN and the registered office are stated in the legal documents; the GSTIN is not, so
   * `taxID` stays absent rather than apologising for itself.
   */
  if (COMPANY.cin) org.identifier = COMPANY.cin;
  if (COMPANY.gstin) org.taxID = COMPANY.gstin;
  /*
   * The registered office as a `PostalAddress`, parsed from the one value in `site.ts` — the same
   * string the contact page and the footer print, so there is still one address on this site.
   */
  if (COMPANY.registeredOffice) {
    const parts = COMPANY.registeredOffice.split(",").map((x) => x.trim());
    const last = parts[parts.length - 1] ?? "";
    const postal = /(\d{6})$/.exec(last)?.[1];
    const locality = parts.length >= 3 ? parts[parts.length - 2] : undefined;
    org.address = {
      "@type": "PostalAddress",
      streetAddress: parts.slice(0, locality ? -2 : -1).join(", "),
      ...(locality ? { addressLocality: locality } : {}),
      addressRegion: postal ? last.replace(postal, "").trim() : last,
      ...(postal ? { postalCode: postal } : {}),
      addressCountry: "IN",
    };
  }
  return org;
}

/**
 * `WebSite`, so the site is an entity and not only the company behind it.
 *
 * No `potentialAction` / `SearchAction`: Google retired the Sitelinks Search Box on 21 November
 * 2024, and it would describe a search endpoint this static site does not have.
 */
export function website(): Json {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": SITE_ID,
    name: SITE.name,
    url: absolute("/"),
    inLanguage: SITE.locale,
    description: SITE.tagline,
    publisher: ORG_REF,
  };
}

/**
 * The product as one page describes it.
 *
 * `description` is the page's own meta description — passed in, never rewritten here, so the
 * sentence in the search result and the sentence in the markup are the same sentence.
 *
 * No `offers`, `price`, `aggregateRating` or `review`. That also means no software rich result,
 * which requires exactly those fields. That is the correct trade.
 */
export function softwareApplication(p: { name: string; description: string; path: string }): Json {
  const url = absolute(p.path);
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${url}#software`,
    name: p.name,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description: p.description,
    url,
    provider: ORG_REF,
    audience: { "@type": "Audience", audienceType: "Non-Banking Financial Companies in India" },
  };
}

/** Home first, then each step down to the page itself. Paths, not URLs: `absolute` is applied here. */
export function breadcrumbList(trail: { name: string; path: string }[]): Json {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [{ name: "Home", path: "/" }, ...trail].map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: absolute(c.path),
    })),
  };
}

/**
 * `FAQPage`, from the questions the page prints and nothing else.
 *
 * It earns no rich result — Google withdrew the feature on 7 May 2026. It is emitted because the
 * type is still valid and still read to understand the page. The same array feeds the visible
 * block and this, so the two cannot say different things.
 */
export function faqPage(faqs: readonly { q: string; a: string }[]): Json {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

/**
 * The name a product page gives the application: "Lenviq gold loan software".
 *
 * Taken from the page's own title up to its first qualifier, so a page renamed in its spec is
 * renamed here with it.
 */
export function productName(title: string): string {
  const head = title.split(/ for | — | \(/)[0].trim();
  // "Gold loan software" → "gold loan software"; "NBFC compliance software" keeps its capitals.
  const lower = /^[A-Z][a-z]/.test(head) ? head.charAt(0).toLowerCase() + head.slice(1) : head;
  return `${SITE.name} ${lower}`;
}

/** One `<script type="application/ld+json">`. `<` is escaped so no string can close the tag. */
export function JsonLd({ data }: { data: Json }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
