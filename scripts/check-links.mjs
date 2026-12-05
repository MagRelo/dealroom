// Checks relative Markdown links and #anchors across the repo's docs.
// prior-art/ is archived and skipped. Run: npm run check:links
import { readFileSync, existsSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve, relative } from "node:path";

const root = resolve(import.meta.dirname, "..");
const files = execFileSync("git", ["ls-files", "*.md"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter((file) => file && !file.startsWith("prior-art/"));

function slug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[`*_~[\]()]/g, (ch) => (ch === "_" ? "_" : ""))
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

const anchorCache = new Map();
function anchors(file) {
  if (anchorCache.has(file)) return anchorCache.get(file);
  const seen = new Map();
  const result = new Set();
  let fenced = false;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    if (fenced) continue;
    const match = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const base = slug(match[1]);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    result.add(count === 0 ? base : `${base}-${count}`);
  }
  anchorCache.set(file, result);
  return result;
}

const problems = [];
for (const file of files) {
  const abs = resolve(root, file);
  const text = readFileSync(abs, "utf8").replace(/```[\s\S]*?```/g, "");
  for (const match of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1];
    if (/^[a-z]+:/i.test(target)) continue;
    const [path, anchor] = target.split("#");
    const dest = path ? resolve(dirname(abs), decodeURI(path)) : abs;
    if (!existsSync(dest)) {
      problems.push(`${file}: missing file ${target}`);
      continue;
    }
    if (anchor && statSync(dest).isFile() && dest.endsWith(".md") && !anchors(dest).has(anchor)) {
      problems.push(`${file}: missing anchor ${target} (in ${relative(root, dest)})`);
    }
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} broken link(s)`);
  process.exit(1);
}
console.log(`links ok across ${files.length} files`);
