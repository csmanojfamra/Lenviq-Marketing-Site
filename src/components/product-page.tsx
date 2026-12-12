import { JsonLd, softwareApplication, breadcrumbList, faqPage, productName } from "@/lib/jsonld";
import Link from "next/link";
import { Section, SectionHead, Spec, ButtonLink } from "@/components/ui";
import { Reveal } from "@/components/reveal";
import { Shot } from "@/components/shot";
import { absolute, SITE } from "@/lib/site";
import type { ProductSection, ProductSpec } from "@/lib/products/types";
import { proseLinks } from "@/lib/prose-links";

/**
 * The skeleton every product page renders through — heading order and CTA, nothing else.
 *
 * What is deliberately NOT here: any sentence. All prose comes from the spec, because four pages
 * that differ only by a swapped noun are the doorway pattern and would be treated as
 * near-duplicates. See `src/lib/products/types.ts` for the test each string had to pass.
 */
function SpecList({ section }: { section: ProductSection }) {
  return (
    <>
      {/*
        * The prose goes through `proseLinks`, so a `[label](/path/)` inside a sentence a spec
        * already contains becomes a real link. Before this, the only links on a product page came
        * from the template, which is why all seven linked to `/compliance/` and `/reports/` and to
        * nothing else at all.
        */}
      <SectionHead title={section.head} lead={section.lead ? proseLinks(section.lead) : undefined} />
      <dl className="mt-s4 border-b border-line">
        {section.points.map(([term, body]) => (
          <Reveal key={term}>
            <Spec term={term}>{proseLinks(body)}</Spec>
          </Reveal>
        ))}
      </dl>
    </>
  );
}

export function ProductPage({ spec }: { spec: ProductSpec }) {
  const url = absolute(`/${spec.slug}/`);

  /*
   * Structured data, all of it from `lib/jsonld`: the application as THIS page describes it (named
   * for the asset class, described by the page's own meta description), where the page sits, and
   * the questions printed further down. No rating, review, offer or price — the site states none.
   */
  return (
    <>
      <JsonLd data={softwareApplication({ name: productName(spec.title), description: spec.description, path: `/${spec.slug}/` })} />
      {/* "Product" is the word the menu uses for this section; the breadcrumb says what the reader sees. */}
      <JsonLd data={breadcrumbList([{ name: "Product", path: "/platform/" }, { name: spec.eyebrow, path: `/${spec.slug}/` }])} />
      <JsonLd data={faqPage(spec.faqs)} />

      <Section className="pt-s7">
        <Reveal>
          <nav className="text-[13px] text-muted">
            <Link href="/platform/" className="hover:text-ink">
              The platform
            </Link>
            <span aria-hidden="true"> · </span>
            <span>{spec.eyebrow}</span>
          </nav>
          <h1 className="mt-s2 max-w-4xl text-[34px] font-extrabold leading-[1.1] tracking-display-tight text-ink sm:text-[46px]">
            {spec.h1}
          </h1>
          {/* §4.1 — the plain confirming line, on pages whose H1 is literary. See ProductSpec.subhead. */}
          {spec.subhead && (
            <p className="mt-s3 max-w-3xl text-[20px] font-medium leading-snug text-ink/80 sm:text-[22px]">
              {spec.subhead}
            </p>
          )}
          {spec.intro.map((p) => (
            <p key={p.slice(0, 24)} className="mt-s4 max-w-prose text-[18px] leading-prose text-slate-mid">
              {proseLinks(p)}
            </p>
          ))}
        </Reveal>
        {spec.shots && <Shot {...spec.shots.afterIntro} />}
      </Section>

      <Section tone="sand">
        <SpecList section={spec.lifecycle} />
      </Section>

      {/* The section that carries the page: what is true of this asset class and no other. */}
      <Section>
        <SpecList section={spec.specific} />
        {spec.shots && <Shot {...spec.shots.afterSpecific} />}
      </Section>

      <Section tone="sand">
        <SpecList section={spec.compliance} />
        <p className="mt-s4 max-w-prose text-[15px] leading-relaxed text-slate-mid">
          Every position above is implemented against a named direction. The{" "}
          <Link href="/compliance/" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
            compliance page
          </Link>{" "}
          sets out each one with the instrument it comes from and its date.
        </p>
      </Section>

      <Section>
        <SpecList section={spec.documents} />
      </Section>

      <Section tone="sand">
        <SpecList section={spec.reports} />
        <p className="mt-s4 max-w-prose text-[15px] leading-relaxed text-slate-mid">
          Each names the one question it answers and the date it is as at. The{" "}
          <Link href="/reports/" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
            full reporting catalogue
          </Link>{" "}
          lists what is available across the book.
        </p>
      </Section>

      <Section>
        <SectionHead eyebrow="Questions" title="What lenders ask about this book" />
        <dl className="mt-s4 border-b border-line">
          {spec.faqs.map((f) => (
            <Reveal key={f.q}>
              <Spec term={f.q}>{f.a}</Spec>
            </Reveal>
          ))}
        </dl>
      </Section>

      <Section tone="sand">
        <SectionHead eyebrow="Related" title="Read further" />
        <ul className="mt-s4 space-y-s3">
          {spec.related.map((r) => (
            <Reveal key={r.href}>
              <li className="border-t border-line pt-s3">
                <Link
                  href={r.href}
                  className="font-display text-[16px] font-bold tracking-display text-ink underline decoration-line-strong underline-offset-4 hover:text-cta"
                >
                  {r.label}
                </Link>
                <p className="mt-1 text-[15px] leading-relaxed text-slate-mid">{r.note}</p>
              </li>
            </Reveal>
          ))}
        </ul>
      </Section>

      <Section>
        <Reveal>
          <h2 className="max-w-3xl text-[30px] font-bold leading-[1.15] tracking-display text-ink sm:text-[36px]">
            See it against your own book.
          </h2>
          <p className="mt-s3 max-w-prose text-[16px] leading-prose text-slate-mid">
            A demonstration runs on your product mix rather than a script — bring the case you think
            is hardest.
          </p>
          <div className="mt-s4 flex flex-wrap gap-s3">
            <ButtonLink href="/contact/">Request a demo</ButtonLink>
            <ButtonLink href={SITE.appUrl} variant="secondary" external>
              Login
            </ButtonLink>
          </div>
        </Reveal>
      </Section>
    </>
  );
}
