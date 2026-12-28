// Puts the whole app in one HTML file that needs no other files, no server and no internet:
// node tools/single.mjs <out.html>
// Its Content Security Policy names the hash of the one script and the one style sheet inside. Nothing else
// can run or load, and changing a single letter of either makes the browser refuse it.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SITE = new URL("../site/", import.meta.url);
const read = (path) => readFileSync(new URL(path, SITE), "utf8");
const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

export function single(html = read("index.html")) {
  const scripts = [...html.matchAll(/  <script defer src="([^"]+)"><\/script>\n/g)];
  const code = `\n${scripts.map(([, src]) => `// ---- ${src}\n${read(src)}`).join("\n")}`;
  if (/<\/script|<!--/i.test(code)) throw new Error("A script holds text that would end it early.");
  const style = `\n${read("style.css")}`;
  const policy = `default-src 'none'; script-src ${hash(code)}; style-src ${hash(style)}; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; require-trusted-types-for 'script'; trusted-types 'none'`;
  let out = html
    .replace(/(http-equiv="Content-Security-Policy" content=")[^"]+/, (_, start) => start + policy)
    .replace('<html lang="en"', '<html lang="en" data-single')
    .replace(/  <link rel="(?:manifest|apple-touch-icon)".*\n/g, "")
    .replace('  <link rel="stylesheet" href="style.css">\n', () => `  <style>${style}</style>\n`);
  for (const [tag] of scripts) out = out.replace(tag, "");
  // At the end of the body, because a script inside the page can't wait for it with defer.
  out = out.replace("</body>", () => `<script>${code}</script>\n</body>`);
  if (/(?:src|href)="(?!data:|#|https:\/\/github\.com\/)/.test(out.replace(code, ""))) throw new Error("Something still points to another file.");
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [out = "thermal-studio.html"] = process.argv.slice(2);
  const text = single();
  writeFileSync(out, text);
  console.log(`${out}: ${Math.round(text.length / 1024)} KB, sha256 ${createHash("sha256").update(text).digest("hex")}`);
}
