import { JsonLd, organization, website } from "@/lib/jsonld";

/**
 * The Organization and the WebSite, once, in the root layout — so every page carries them and
 * every other node on the site can refer to the company by `@id` instead of describing it again.
 *
 * The `SoftwareApplication` used to be here too, which put the same generic node on every page,
 * the blog and the glossary included. It belongs to the pages that describe the product and is
 * declared by each of them (`softwareApplication` in `lib/jsonld`).
 */
export function OrgJsonLd() {
  return (
    <>
      <JsonLd data={organization()} />
      <JsonLd data={website()} />
    </>
  );
}
