/**
 * THE BUILT STRUCTURED DATA, CHECKED AGAINST SCHEMA.ORG'S OWN VOCABULARY.
 *
 * Google's Rich Results Test only reads a live URL, so it cannot say anything about a build that
 * has not shipped. This reads `out/` instead and asks the question that test asks first: is every
 * type a real schema.org type, and is every property one that schema.org defines FOR that type
 * (its own, or one inherited from a parent)?
 *
 * The vocabulary is schema.org's published definition file, fetched once and cached under
 * `node_modules/.cache/` — nothing about this site is sent anywhere.
 *
 *   node scripts/check-jsonld.mjs                       # every page
 *   node scripts/check-jsonld.mjs / /platform/          # only these, printed in full
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const OUT = join(process.cwd(), "out");
const CACHE = join(process.cwd(), "node_modules/.cache/schemaorg-current-https.jsonld");
const VOCAB_URL = "https://schema.org/version/latest/schemaorg-current-https.jsonld";

async function vocabulary() {
  if (!existsSync(CACHE)) {
    const res = await fetch(VOCAB_URL);
    if (!res.ok) throw new Error(`could not fetch the schema.org vocabulary: ${res.status}`);
    mkdirSync(join(CACHE, ".."), { recursive: true });
    writeFileSync(CACHE, await res.text());
  }
  const graph = JSON.parse(readFileSync(CACHE, "utf8"))["@graph"];
  const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]).map((x) => x["@id"].replace("schema:", ""));
  const parents = new Map();
  const domains = new Map();
  for (const n of graph) {
    const id = n["@id"].replace("schema:", "");
    const types = [].concat(n["@type"]);
    if (types.includes("rdfs:Class")) parents.set(id, list(n["rdfs:subClassOf"]));
    if (types.includes("rdf:Property")) domains.set(id, list(n["schema:domainIncludes"]));
  }
  const ancestors = (t, seen = new Set()) => {
    if (seen.has(t)) return seen;
    seen.add(t);
    for (const p of parents.get(t) ?? []) ancestors(p, seen);
    return seen;
  };
  return { parents, domains, ancestors };
}

function pages(dir = OUT, acc = []) {
  for (const name of readdirSync(dir)) {
    const f = join(dir, name);
    if (statSync(f).isDirectory()) pages(f, acc);
    else if (name === "index.html") acc.push(f);
  }
  return acc;
}

const blocks = (html) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);

function check(node, v, where, errors) {
  if (Array.isArray(node)) return node.forEach((n) => check(n, v, where, errors));
  if (node === null || typeof node !== "object") return;
  const type = node["@type"];
  if (!type) return void errors.push(`${where}: an object with no @type`);
  if (!v.parents.has(type)) return void errors.push(`${where}: "${type}" is not a schema.org type`);
  const lineage = v.ancestors(type);
  for (const [k, val] of Object.entries(node)) {
    if (k.startsWith("@")) continue;
    const dom = v.domains.get(k);
    if (!dom) errors.push(`${where}: ${type}.${k} is not a schema.org property`);
    else if (!dom.some((d) => lineage.has(d))) errors.push(`${where}: ${k} is not defined for ${type}`);
    if (val === null || val === "" || (Array.isArray(val) && !val.length)) errors.push(`${where}: ${type}.${k} is empty`);
    check(val, v, `${where} › ${k}`, errors);
  }
}

const v = await vocabulary();
const only = process.argv.slice(2);
const errors = [];
let nodes = 0;
let read = 0;
for (const f of pages()) {
  const path = f.replace(OUT, "").replace(/index\.html$/, "");
  if (only.length && !only.includes(path)) continue;
  read++;
  const found = blocks(readFileSync(f, "utf8"));
  const types = [];
  for (const raw of found) {
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      errors.push(`${path}: a block that is not valid JSON (${e.message})`);
      continue;
    }
    nodes++;
    if (data["@context"] !== "https://schema.org") errors.push(`${path}: @context is ${JSON.stringify(data["@context"])}`);
    types.push(data["@type"]);
    check(data, v, `${path} ${data["@type"]}`, errors);
  }
  if (only.length) console.log(`${path.padEnd(52)} ${types.join(", ")}`);
}
if (only.length && read !== only.length) errors.push(`asked for ${only.length} pages and found ${read}`);
console.log(`\n${read} pages, ${nodes} JSON-LD blocks, ${errors.length} errors against schema.org`);
for (const e of errors) console.log(`  ✗ ${e}`);
process.exit(errors.length ? 1 : 0);
