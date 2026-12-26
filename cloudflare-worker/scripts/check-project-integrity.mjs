import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ignored = new Set([".git", "node_modules", ".wrangler-check"]);
const errors = [];
let jsChecked = 0;
let inlineChecked = 0;
let refsChecked = 0;
let jsonChecked = 0;

function walk(dir) {
  const found = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignored.has(item.name)) continue;
    const full = path.join(dir, item.name);
    if (item.isDirectory()) found.push(...walk(full));
    else found.push(full);
  }
  return found;
}

const files = walk(root);
const relative = (file) => path.relative(root, file).split(path.sep).join("/");
const insideRoot = (file) => file === root || file.startsWith(root + path.sep);

function checkReference(raw, owner, description) {
  const value = String(raw || "").trim();
  if (!value || /^(?:https?:|data:|blob:|\/\/|#|mailto:|tel:|javascript:)/i.test(value)) return;
  // Values assembled at runtime inside template-generated HTML are not filesystem paths.
  if (value.includes("${") || value.includes("'+") || value.includes("+'")) return;
  let pathname;
  try {
    const base = "https://bharatmart.local/" + relative(owner);
    const url = new URL(value, base);
    if (url.origin !== "https://bharatmart.local") return;
    pathname = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  } catch {
    errors.push(description + ": invalid URL " + value + " in " + relative(owner));
    return;
  }
  const target = path.resolve(root, pathname);
  if (!insideRoot(target)) {
    errors.push(description + ": path escapes project root: " + value + " in " + relative(owner));
    return;
  }
  const exists = fs.existsSync(target) || (fs.existsSync(target + ".html"));
  if (!exists) errors.push(description + ": missing " + value + " in " + relative(owner));
  refsChecked++;
}

for (const file of files.filter((f) => /\.(?:js|mjs|cjs)$/i.test(f))) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) {
    errors.push("JavaScript syntax error in " + relative(file) + ": " + (result.stderr || result.stdout).trim());
  } else {
    jsChecked++;
  }
}

for (const file of files.filter((f) => /\.html?$/i.test(f))) {
  const source = fs.readFileSync(file, "utf8");
  const tagPattern = /<(script|link|img|source)\b([^>]*)>/gi;
  let tag;
  while ((tag = tagPattern.exec(source))) {
    const kind = tag[1].toLowerCase();
    const attr = kind === "script" ? "src" : kind === "link" ? "href" : "src";
    const match = tag[2].match(new RegExp("\\b" + attr + "\\s*=\\s*(?:\"([^\"]*)\"|\'([^\']*)\')", "i"));
    if (match) checkReference(match[1] ?? match[2], file, kind + " " + attr);
  }

  const scripts = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let script;
  let index = 0;
  while ((script = scripts.exec(source))) {
    const attrs = script[1] || "";
    if (/\bsrc\s*=/.test(attrs) || /type\s*=\s*["']application\/ld\+json["']/i.test(attrs)) continue;
    const code = (script[2] || "").trim();
    if (!code) continue;
    try {
      new vm.Script(code, { filename: relative(file) + ":inline-" + (++index) });
      inlineChecked++;
    } catch (error) {
      errors.push("Inline JavaScript syntax error in " + relative(file) + ": " + error.message);
    }
  }
}

for (const file of files.filter((f) => /\.css$/i.test(f))) {
  const source = fs.readFileSync(file, "utf8");
  for (const match of source.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    checkReference(match[2], file, "CSS url()");
  }
}

const jsonCandidates = files.filter((f) => /\.json$/i.test(f)).concat(
  files.filter((f) => path.basename(f) === ".firebaserc")
);
for (const file of jsonCandidates) {
  try {
    JSON.parse(fs.readFileSync(file, "utf8"));
    jsonChecked++;
  } catch (error) {
    errors.push("Invalid JSON in " + relative(file) + ": " + error.message);
  }
}

const sw = path.join(root, "sw.js");
if (fs.existsSync(sw)) {
  const source = fs.readFileSync(sw, "utf8");
  const cacheList = source.match(/cache\.addAll\(\s*\[([\s\S]*?)\]\s*\)/);
  if (cacheList) {
    for (const match of cacheList[1].matchAll(/["']([^"']+)["']/g)) {
      checkReference(match[1], sw, "Service worker precache");
    }
  } else {
    errors.push("Service worker precache list could not be inspected.");
  }
}

const manifestPath = path.join(root, "manifest.json");
if (fs.existsSync(manifestPath)) {
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    for (const icon of manifest.icons || []) {
      if (icon.src) checkReference(icon.src, manifestPath, "PWA icon");
    }
  } catch (error) {
    errors.push("PWA manifest could not be validated: " + error.message);
  }
}

const clientPath = path.join(root, "backend-client.js");
const workerPath = path.join(root, "cloudflare-worker/src/index.js");
if (fs.existsSync(clientPath) && fs.existsSync(workerPath)) {
  const client = fs.readFileSync(clientPath, "utf8");
  const worker = fs.readFileSync(workerPath, "utf8");
  const routes = [...new Set([...client.matchAll(/\bpath:\s*["'](\/[^"']+)["']/g)].map((m) => m[1]))];
  for (const route of routes) {
    if (!worker.includes('"' + route + '"') && !worker.includes("'" + route + "'")) {
      errors.push("Backend route " + route + " is configured in backend-client.js but missing from Cloudflare Worker.");
    }
  }
}

if (errors.length) {
  console.error("BharatMart project checks failed:");
  for (const error of errors) console.error(" - " + error);
  process.exit(1);
}

console.log("BharatMart project checks passed.");
console.log("JavaScript files: " + jsChecked + "; inline scripts: " + inlineChecked + "; local references: " + refsChecked + "; JSON files: " + jsonChecked + ".");
