import type { MetadataRoute } from "next";
import { absolute } from "@/lib/site";
import { livePages, siteLastChanged } from "@/lib/site-index";

/**
 * Every URL comes from the same constant the canonical tags do, so the sitemap and the canonical
 * cannot disagree about what this site is called.
 *
 * The pages come from `livePages()` (`lib/site-index`), which is also what `llms.txt` and
 * `llms-full.txt` list — one enumeration, so a page cannot be in one and missing from another.
 * Drafts and held-back routes are absent because that list only holds what is published.
 *
 * ## `lastmod` is the date the page's content last changed
 *
 * Not the build. Every page used to carry the moment of the deploy, which told a crawler that the
 * whole site had been revised each time one sentence was. The date now comes from the history of
 * the page's own source (`lib/last-changed`), and where that history cannot be read the field is
 * left out rather than filled in.
 */
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const entry = (path: string, lastModified: Date | undefined, rest: { changeFrequency?: "weekly" | "monthly"; priority: number }) => ({
    url: absolute(path),
    ...(lastModified ? { lastModified } : {}),
    ...(rest.changeFrequency ? { changeFrequency: rest.changeFrequency } : {}),
    priority: rest.priority,
  });

  /**
   * THE MACHINE-READABLE FILES, listed on purpose (Sprint SEO-5 §5(b)).
   *
   * These are not pages — they are plain text and JSON written for an answer engine to fetch — and
   * nothing on the site links to them, by design. A crawler that reads the sitemap finds them; one
   * that only follows anchors never would. Low priority deliberately. Each is rebuilt from every
   * page, so each changed when the newest page did.
   *
   * `/ai` is NOT here, and that is a finding rather than an omission: the product has no
   * artificial-intelligence features, so §5(d) of the sprint said to build nothing.
   */
  const files = ["/llms.txt", "/llms-full.txt", "/ai-products.json"];
  const filesChanged = siteLastChanged();

  return [
    ...livePages().map((p) => entry(p.path, p.lastModified, p)),
    ...files.map((f) => entry(f, filesChanged, { changeFrequency: "weekly", priority: 0.4 })),
  ];
}
