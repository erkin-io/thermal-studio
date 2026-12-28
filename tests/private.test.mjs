// The promise of this fork: nothing that's typed can leave the page. If one of these fails, don't publish.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { single } from "../tools/single.mjs";

const SITE = new URL("../site/", import.meta.url);
const read = (path) => readFileSync(new URL(path, SITE), "utf8");
const files = readdirSync(SITE, { recursive: true }).map((path) => path.replaceAll("\\", "/"));
const scripts = files.filter((path) => path.endsWith(".js"));

test("no script can talk to the internet", () => {
  const ways = /\bfetch\s*\(|XMLHttpRequest|WebSocket|WebTransport|EventSource|sendBeacon|RTCPeerConnection|importScripts|\bimport\s*\(|\beval\s*\(|new Function|innerHTML|outerHTML|insertAdjacentHTML|document\.write|window\.open|document\.cookie|\.submit\(|credentials\.|new Worker|SharedWorker|BroadcastChannel/;
  for (const path of scripts) {
    if (path === "sw.js") continue; // gets the page's own files, below
    const found = read(path).split("\n").filter((line) => ways.test(line.replace(/\/\/ .*/, "")));
    assert.deepEqual(found, [], path);
  }
});

test("addresses in the code are only there to be printed, read or thanked", () => {
  const allowed = /^https?:\/\/(\$\{|wa\.me|www\.w3\.org|github\.com|example\.(com|org)|\$\{|[\w.-]*example\.(com|org|net))/;
  for (const path of [...scripts, "index.html", "style.css"]) {
    const code = read(path).replace(/<pre>.*?<\/pre>/gs, "").split("\n") /* licence texts */.filter((line) => !/^\s*(\/\/|\/?\*|<!--)/.test(line)).join("\n");
    for (const [url] of code.matchAll(/https?:\/\/[^\s"'`<>)\\]{3,}/g)) assert.match(url, allowed, `${path}: ${url}`);
  }
  assert.ok(!/@import|url\(/.test(read("style.css")));
});

test("the service worker only asks its own server, and only for the page's own files", () => {
  const sw = read("sw.js");
  assert.equal(sw.match(/\bfetch\(/g).length, 2);
  assert.match(sw, /if \(url\.origin !== self\.location\.origin\) return;/);
});

test("the page's rule blocks every connection, and the single file allows only its own script and style", () => {
  const page = read("index.html"), rule = (html) => /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  for (const part of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "img-src data:;"]) assert.ok(rule(page).includes(part), part);
  assert.ok(!/https?:|\*|unsafe/.test(rule(page)));
  const out = single(), csp = rule(out);
  const [, code] = /<script>([\s\S]*?)<\/script>/.exec(out), [, style] = /<style>([\s\S]*?)<\/style>/.exec(out);
  for (const text of [code, style]) assert.ok(csp.includes(createHash("sha256").update(text).digest("base64")));
  assert.ok(!/'self'|https?:|unsafe/.test(csp));
  assert.equal(out.match(/<script/g).length, 1);
});

test("text boxes keep what's typed away from spelling and suggestion services", () => {
  assert.match(read("panels.js"), /control\.spellcheck = false/);
  assert.match(read("panels.js"), /writingsuggestions: "false"/);
  assert.match(read("app.js"), /querySelectorAll\("input, textarea"\)\) keepLocal\(control\)/);
});

test("settings are the only thing kept without asking", () => {
  const keys = scripts.flatMap((path) => [...read(path).matchAll(/"(tp\.[\w.]+)"/g)].map(([, key]) => key));
  assert.deepEqual([...new Set(keys)].filter((key) => key !== "tp.").sort(), ["tp.apart", "tp.choices", "tp.dark", "tp.install", "tp.model", "tp.papers", "tp.smallPackets", "tp.way", "tp.zoom"]);
});

test("every copy of the page carries the licences", () => {
  const texts = ["../LICENSE", ...readdirSync(new URL("../licences/", import.meta.url)).map((name) => `../licences/${name}`)].map(read);
  for (const page of [read("index.html"), single()]) for (const text of texts) {
    assert.ok(page.includes(`<pre>${text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/^\n+|\n+$/g, "")}</pre>`), text.slice(0, 80));
  }
});
