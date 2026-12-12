import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * WHEN A PAGE'S CONTENT LAST CHANGED, FROM THE HISTORY OF THE FILES IT IS MADE OF.
 *
 * The sitemap stamped every page with the moment of the build, so a deploy that changed one
 * sentence told a crawler that all 124 pages had been revised that minute. A `lastmod` that moves
 * on every deploy is the freshness signal everybody tries, and a search engine that sees it stops
 * reading the field at all — Google says in terms that it uses `lastmod` only where it is
 * "consistently and verifiably accurate".
 *
 * So the date is the last COMMIT that touched the page's own source: the markdown file for a post,
 * the spec for a product, and — where many pages share one file, as the glossary's terms do — the
 * newest line inside that page's own block of it, read from `git blame`.
 *
 * ## Where there is no history, there is no date
 *
 * A build from a tarball, or from a shallow clone (a CI checkout at depth 1 dates every file to
 * the newest commit), cannot answer the question. It answers `undefined`, and the sitemap then
 * prints no `lastmod` for that page, which is allowed and is true. Inventing one is what this file
 * exists to stop. The workflow checks out full history for that reason.
 */
const ROOT = process.cwd();

function git(args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

let usable: boolean | undefined;
/** True only where the whole history is here to be read. */
export function historyAvailable(): boolean {
  if (usable === undefined) {
    usable = git(["rev-parse", "--is-inside-work-tree"]) === "true" && git(["rev-parse", "--is-shallow-repository"]) === "false";
  }
  return usable;
}

const byPath = new Map<string, Date | undefined>();

/** The newest commit touching any of these files or directories. Paths are relative to the repo root. */
export function lastChanged(paths: readonly string[]): Date | undefined {
  if (!historyAvailable()) return undefined;
  let newest: Date | undefined;
  for (const p of paths) {
    if (!byPath.has(p)) {
      const iso = existsSync(join(ROOT, p)) ? git(["log", "-1", "--format=%cI", "--", p]) : null;
      byPath.set(p, iso ? new Date(iso) : undefined);
    }
    const d = byPath.get(p);
    if (d && (!newest || d > newest)) newest = d;
  }
  return newest;
}

const blamed = new Map<string, number[] | null>();

/** Committer time of every line of a file, in order. One `git blame` per file, however many pages share it. */
function lineTimes(file: string): number[] | null {
  if (!blamed.has(file)) {
    const out = historyAvailable() ? git(["blame", "--line-porcelain", "--", file]) : null;
    blamed.set(file, out ? [...out.matchAll(/^committer-time (\d+)$/gm)].map((m) => Number(m[1]) * 1000) : null);
  }
  return blamed.get(file) ?? null;
}

/**
 * The newest line inside one entry of a file that holds many — a glossary term, a tool.
 *
 * The entry is found by its `slug: "<slug>"` line and runs from the `{` that opens it to the `},`
 * that closes it at the same indentation. A slug that cannot be found answers `undefined` rather
 * than the whole file's date, because a wrong block is a wrong date.
 */
export function lastChangedEntry(file: string, slug: string): Date | undefined {
  const times = lineTimes(file);
  if (!times) return undefined;
  const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
  const at = lines.findIndex((l) => l.includes(`slug: "${slug}"`));
  if (at < 0) return undefined;
  let start = at;
  while (start > 0 && !/^\s*\{\s*$/.test(lines[start])) start--;
  const indent = /^\s*/.exec(lines[start])![0];
  let end = at;
  while (end < lines.length - 1 && !new RegExp(`^${indent}\\},?\\s*$`).test(lines[end])) end++;
  const newest = Math.max(...times.slice(start, end + 1));
  return Number.isFinite(newest) ? new Date(newest) : undefined;
}

/** The later of several dates, ignoring the ones that could not be read. */
export function latest(...dates: (Date | undefined)[]): Date | undefined {
  return dates.reduce<Date | undefined>((a, b) => (b && (!a || b > a) ? b : a), undefined);
}
