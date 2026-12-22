import fs from "node:fs";
import vm from "node:vm";

const files = [
  "../../index.html",
  "../../admin-dashboard.html",
  "../../seller-dashboard.html",
  "../../delivery-dashboard.html"
];
let checked = 0;
for (const file of files) {
  const source = fs.readFileSync(new URL(file, import.meta.url), "utf8");
  const pattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let match;
  let index = 0;
  while ((match = pattern.exec(source))) {
    const attributes = match[1] || "";
    if (/\bsrc\s*=/.test(attributes)) continue;
    if (/type\s*=\s*["']application\/ld\+json["']/i.test(attributes)) continue;
    const code = (match[2] || "").trim();
    if (!code) continue;
    new vm.Script(code, { filename: file + ":inline-script-" + (++index) });
    checked++;
  }
}
console.log("JavaScript syntax checks passed for " + checked + " inline scripts.");
