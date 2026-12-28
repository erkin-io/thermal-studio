import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import vm from "node:vm";
import { stamp } from "../tools/stamp.mjs";

const SITE_DIR = new URL("../site/", import.meta.url);
const readSite = (rel) => readFileSync(new URL(rel, SITE_DIR), "utf8");
const readSiteBuf = (rel) => readFileSync(new URL(rel, SITE_DIR));
const siteExists = (rel) => existsSync(new URL(rel, SITE_DIR));

function pngMeta(buf) {
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "valid PNG signature");
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR", "IHDR first chunk");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf[25], // 2 = opaque RGB, 6 = RGBA
  };
}

function makeSwHarness({ scope = "https://gnzlt.com/WebThermalPrint/", fetchImpl, source = readSite("sw.js"), store = new Map(), active = null } = {}) {
  const listeners = new Map();
  // store: cacheName -> Map<url, Response>
  let skippedWaiting = false;
  let claimed = false;

  const caches = {
    async open(name) {
      if (!store.has(name)) store.set(name, new Map());
      const map = store.get(name);
      const keyOf = (req) => (typeof req === "string" ? req : req.url);
      return {
        async put(req, res) { map.set(keyOf(req), res.clone()); },
        async match(req) {
          const hit = map.get(keyOf(req));
          return hit ? hit.clone() : undefined;
        },
        async delete(req) { return map.delete(keyOf(req)); },
      };
    },
    async keys() { return [...store.keys()]; },
    async delete(name) { return store.delete(name); },
  };

  const sandbox = {
    URL,
    Request,
    Response,
    Headers,
    Blob,
    File,
    FormData,
    caches,
    fetch: (...args) => fetchImpl(...args),
    location: new URL(`${scope}sw.js`),
    registration: { scope, active },
    addEventListener(type, fn) { listeners.set(type, fn); },
    async skipWaiting() { skippedWaiting = true; },
    clients: { async claim() { claimed = true; } },
  };
  sandbox.self = sandbox;
  vm.runInNewContext(source, sandbox, { filename: "site/sw.js" });

  async function dispatchLifecycle(type, data) {
    const waited = [];
    listeners.get(type)({ data, waitUntil: (p) => waited.push(p) });
    await Promise.all(waited);
  }

  async function dispatchFetch(request) {
    let responsePromise = null;
    const waited = [];
    listeners.get("fetch")({
      request,
      respondWith: (p) => { responsePromise = Promise.resolve(p); },
      waitUntil: (p) => waited.push(p),
    });
    const response = responsePromise ? await responsePromise : null;
    await Promise.all(waited);
    return response;
  }

  return {
    store,
    caches,
    dispatchLifecycle,
    dispatchFetch,
    get skippedWaiting() { return skippedWaiting; },
    get claimed() { return claimed; },
  };
}

test("manifest.webmanifest satisfies Android, iOS and subpath PWA requirements", () => {
  const manifest = JSON.parse(readSite("manifest.webmanifest"));
  assert.equal(manifest.id, "./");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.name && manifest.short_name);
  assert.ok(manifest.background_color && manifest.theme_color);

  const byKey = new Map();
  for (const { src, ...rest } of manifest.icons) {
    // The icons are inside the manifest, because the page's rule allows no picture from an address, not even its own.
    const file = readdirSync(new URL("icons/", SITE_DIR)).map((name) => `icons/${name}`).concat("logo.svg").find((name) => src === `data:${rest.type};base64,${readSiteBuf(name).toString("base64")}`);
    assert.ok(file, "every icon is one of the files in site/icons");
    const icon = { src: file, ...rest };
    assert.ok(siteExists(icon.src), `icon exists: ${icon.src}`);
    assert.notEqual(icon.purpose, "any maskable", "do not combine any and maskable on one icon");
    if (icon.type === "image/png") {
      const [w, h] = icon.sizes.split("x").map(Number);
      const meta = pngMeta(readSiteBuf(icon.src));
      assert.equal(meta.width, w, `${icon.src} width`);
      assert.equal(meta.height, h, `${icon.src} height`);
      if (icon.purpose === "maskable") {
        assert.equal(meta.colorType, 2, `${icon.src} must be opaque RGB`);
      }
      byKey.set(`${icon.sizes}:${icon.purpose}`, icon.src);
    }
  }

  assert.ok(byKey.has("192x192:any"), "192x192 any PNG icon");
  assert.ok(byKey.has("512x512:any"), "512x512 any PNG icon");
  assert.ok(byKey.has("192x192:maskable"), "192x192 maskable PNG icon");
  assert.ok(byKey.has("512x512:maskable"), "512x512 maskable PNG icon");

  const apple = pngMeta(readSiteBuf("icons/apple-touch-icon.png"));
  assert.deepEqual(apple, { width: 180, height: 180, colorType: 2 });
});

test("index.html includes iOS/Android PWA tags and preserves strict CSP", () => {
  const html = readSite("index.html");
  assert.match(html, /<meta name="viewport" content="[^"]*viewport-fit=cover[^"]*">/);
  assert.match(html, /<meta name="mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="default">/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="Thermal Studio">/);
  assert.match(html, /<link rel="manifest" href="manifest\.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="data:image\/png;base64,[\w+/=]+">/);

  const cspMatch = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(cspMatch, "CSP meta tag present");
  const csp = cspMatch[1];
  for (const directive of [
    "default-src 'none'",
    "script-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "connect-src 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types sw",
  ]) {
    assert.ok(csp.includes(directive), `CSP includes ${directive}`);
  }
});

test("everything the scripts and labels point to is in the page, once", () => {
  const html = readSite("index.html");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], "no id is used twice");
  const wanted = new Set();
  for (const file of ["app.js", "connect.js", "panels.js", "studio.js"]) {
    for (const [, id] of readSite(file).matchAll(/(?:\$|getElementById)\("([\w-]+)"\)/g)) wanted.add(id);
  }
  for (const [, list] of html.matchAll(/\s(?:for|aria-controls|aria-describedby|aria-labelledby|commandfor|list)="([^"]+)"/g)) {
    for (const id of list.split(" ")) wanted.add(id);
  }
  for (const [, id] of html.matchAll(/href="#([\w-]+)"/g)) wanted.add(id);
  wanted.delete("item-note"); // panels.js makes it
  assert.ok(wanted.size > 100, `${wanted.size} ids`);
  assert.deepEqual([...wanted].filter((id) => !ids.includes(id)), []);
});

test("sw.js precaches every static asset referenced by index.html and manifest", () => {
  const html = readSite("index.html");
  const manifest = JSON.parse(readSite("manifest.webmanifest"));
  const swSource = readSite("sw.js");
  const assetsMatch = swSource.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(assetsMatch, "ASSETS list in sw.js");
  const swAssets = new Set([...assetsMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));

  assert.ok(!swAssets.has("./sw.js"), "sw.js must not precache itself");
  assert.ok(swAssets.has("./") && swAssets.has("./index.html"), "precaches root and index.html");

  for (const asset of swAssets) {
    if (asset === "./") continue;
    assert.ok(siteExists(asset.replace(/^\.\//, "")), `sw.js asset exists: ${asset}`);
  }

  const referenced = new Set();
  for (const [, src] of html.matchAll(/<script defer src="([^"]+)"/g)) referenced.add(`./${src}`);
  for (const [, href] of html.matchAll(/<link[^>]+href="([^"]+)"/g)) referenced.add(`./${href}`);
  for (const [, src] of html.matchAll(/<img[^>]+src="([^"]+)"/g)) referenced.add(`./${src}`);

  for (const asset of referenced) {
    if (asset.startsWith("./data:")) continue; // the logo is inside the page
    assert.ok(swAssets.has(asset), `sw.js ASSETS covers ${asset}`);
  }
});

const scope = "https://gnzlt.com/WebThermalPrint/";
const sha256 = (data) => `sha256-${createHash("sha256").update(data).digest("base64")}`;
// What the pretend server sends for a file of a version. Pages name the scripts they want.
const fileOf = (version, url) => `${version}:${url}${/(\/|\.html)$/.test(url) ? ` src="app.js?v=${version}"` : ""}`;
const swVersion = (version) => stamp({
  sw: readSite("sw.js"),
  html: readSite("index.html"),
  read: (path) => fileOf(version, new URL(path, scope).href),
}, version).sw;
const page = { method: "GET", mode: "navigate", url: `${scope}?shared=image` };
const script = { method: "GET", mode: "no-cors", url: `${scope}app.js?v=one` };

// A server holding one version of the site, which can go offline, lose a file, or have a proxy in front
// that still holds some files of an older version (stale: { "design.js": "one" }).
function server(body) {
  const state = { body, online: true, missing: null, stale: {}, asked: [] };
  state.fetchImpl = async (req) => {
    if (!state.online) throw new TypeError("Failed to fetch");
    state.asked.push(req.url);
    if (state.missing && req.url.includes(state.missing)) return new Response("", { status: 404 });
    const url = req.url.replace(/\?.*/, "");
    const file = fileOf(state.stale[url.replace(scope, "")] ?? state.body, url);
    if (req.integrity && req.integrity !== sha256(file)) throw new TypeError("Failed to fetch"); // as browsers do
    return new Response(file);
  };
  return state;
}

test("stamp.mjs versions every script and style, and fails loudly if it can't", () => {
  const files = { sw: readSite("sw.js"), html: readSite("index.html"), read: readSiteBuf };
  const out = stamp(files, "abc123");
  assert.match(out.sw, /const VERSION = "abc123";/);
  const scripts = [...files.html.matchAll(/<script defer src="([^"]+)"/g)].map((m) => m[1]);
  for (const src of [...scripts, "style.css"]) {
    assert.ok(out.html.includes(`"${src}?v=abc123"`), src);
    assert.ok(out.sw.includes(`"./${src}":"${sha256(readSiteBuf(src))}"`), `fingerprint of ${src}`);
  }
  assert.throws(() => stamp({ ...files, ...out }, "abc123"), /Nothing to stamp/);
  assert.throws(() => stamp(files, ""), /version/);
  assert.match(readFileSync(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8"), /single\.mjs site\/thermal-studio\.html[\s\S]*stamp\.mjs site "\$GITHUB_SHA"/);
});

test("a published version is stored whole and served without the network", async () => {
  const web = server("one");
  const sw = makeSwHarness({ scope, fetchImpl: web.fetchImpl, source: swVersion("one") });
  sw.store.set("thermal-studio-v0", new Map());
  sw.store.set("thermal-studio-share", new Map()); // from an earlier version
  sw.store.set("other-site-cache", new Map());

  await sw.dispatchLifecycle("install");
  assert.ok(web.asked.every((url) => url.endsWith("?v=one")), "asks for this version, not a proxy's older copy");
  assert.equal(sw.skippedWaiting, false);
  await sw.dispatchLifecycle("activate");
  assert.equal(sw.claimed, true);
  assert.deepEqual([...sw.store.keys()].sort(), ["other-site-cache", "thermal-studio-one"]);

  web.online = false;
  assert.equal(await (await sw.dispatchFetch(page)).text(), fileOf("one", `${scope}index.html`));
  assert.equal(await (await sw.dispatchFetch(script)).text(), `one:${scope}app.js`);
  assert.equal((await sw.dispatchFetch({ method: "GET", mode: "no-cors", url: `${scope}nothing.js` })).status, 404);

  // Cross-origin and sw.js requests are left alone.
  assert.equal(await sw.dispatchFetch({ method: "GET", mode: "cors", url: "https://example.com/x" }), null);
  assert.equal(await sw.dispatchFetch({ method: "GET", mode: "same-origin", url: `${scope}sw.js` }), null);
  assert.equal(await sw.dispatchFetch({ method: "GET", mode: "navigate", url: `${scope}thermal-studio.html` }), null, "the offline file is a download");
});

test("a newer version is only downloaded when it's wanted, never mixes with the one in use, and waits to be asked", async () => {
  const web = server("one");
  const old = makeSwHarness({ scope, fetchImpl: web.fetchImpl, source: swVersion("one") });
  await old.dispatchLifecycle("install");
  await old.dispatchLifecycle("activate");

  web.body = "two";
  assert.equal(await (await old.dispatchFetch(script)).text(), `one:${scope}app.js`);
  assert.equal(await (await old.dispatchFetch(script)).text(), `one:${scope}app.js`, "still the old one the second time");

  // A download that fails part-way leaves nothing behind.
  const next = () => makeSwHarness({ scope, fetchImpl: web.fetchImpl, source: swVersion("two"), store: old.store, active: {} });
  const asked = web.asked.length;
  await assert.rejects(next().dispatchLifecycle("install"), /Nobody asked/);
  assert.equal(web.asked.length, asked, "not one request");
  assert.deepEqual([...old.store.keys()], ["thermal-studio-one"]);
  const want = () => old.caches.open("thermal-studio-wanted"); // the button on the page
  await want();
  web.missing = "core.js";
  await assert.rejects(next().dispatchLifecycle("install"), /core\.js: 404/);
  assert.deepEqual([...old.store.keys()], ["thermal-studio-one"]);

  web.missing = null;
  await want();
  const fresh = next();
  await fresh.dispatchLifecycle("install");
  assert.equal(fresh.skippedWaiting, false);
  assert.equal(await (await old.dispatchFetch(page)).text(), fileOf("one", `${scope}index.html`));
  await fresh.dispatchLifecycle("message", "something else");
  assert.equal(fresh.skippedWaiting, false);
  await fresh.dispatchLifecycle("message", "update");
  assert.equal(fresh.skippedWaiting, true);
  await fresh.dispatchLifecycle("activate");
  assert.ok(!old.store.has("thermal-studio-one"));
  assert.equal(await (await fresh.dispatchFetch(page)).text(), fileOf("two", `${scope}index.html`));
});

test("an old sw.js or script from a proxy is never stored with a newer page", async () => {
  const web = server("two");
  const install = (version) => {
    const sw = makeSwHarness({ scope, fetchImpl: web.fetchImpl, source: swVersion(version) });
    return { sw, done: sw.dispatchLifecycle("install") };
  };
  // sw.js is still the old one, but the site has moved on.
  const late = install("one");
  await assert.rejects(late.done, /not version one/);
  assert.equal(late.sw.store.size, 0);
  assert.equal(web.asked.length, 1, "it stops at the page");

  // Everything is new except one script.
  web.stale = { "design.js": "one" };
  const mixed = install("two");
  await assert.rejects(mixed.done, /Failed to fetch/);
  assert.equal(mixed.sw.store.size, 0);

  web.stale = {};
  const good = install("two");
  await good.done;
  assert.ok(good.sw.store.has("thermal-studio-two"));

  // A page of another version gets its own scripts, not the stored ones.
  web.body = "three";
  const other = { ...script, url: `${scope}app.js?v=three` };
  assert.equal(await (await good.sw.dispatchFetch(other)).text(), `three:${scope}app.js`);
});

test("an unpublished copy always shows the latest files, and still works offline", async () => {
  const web = server("one");
  const sw = makeSwHarness({ scope, fetchImpl: web.fetchImpl });
  await sw.dispatchLifecycle("install");
  web.body = "two";
  assert.equal(await (await sw.dispatchFetch(script)).text(), `two:${scope}app.js`);
  web.online = false;
  assert.equal(await (await sw.dispatchFetch(script)).text(), `two:${scope}app.js`);
});


test("the offline script asks for the page's own files only, and never for an address with something in it", async () => {
  const asked = [];
  const sw = makeSwHarness({ fetchImpl: async (request) => { asked.push(typeof request === "string" ? request : request.url); return new Response("ok"); } });
  const get = (path, mode = "no-cors") => sw.dispatchFetch({ url: `https://gnzlt.com/WebThermalPrint/${path}`, method: "GET", mode });
  for (const path of ["leak.png?d=secret", "app.js?d=secret", "app.js?v=1&d=secret", "share-target"]) assert.equal((await get(path)).status, 404, path);
  assert.deepEqual(asked, []);
  assert.equal((await sw.dispatchFetch({ url: "https://gnzlt.com/WebThermalPrint/share-target", method: "POST", mode: "navigate" })).status, 405);
  assert.deepEqual(asked, []);
  await get("app.js?v=abc");
  assert.equal(asked.length, 1);
  assert.ok(!/share_target/.test(readSite("manifest.webmanifest")), "the browser would send shared text to the server");
});
