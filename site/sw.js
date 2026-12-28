// Offline cache. It only ever asks the server for the files in the list below, by name. There's no way to share
// text to the page from another app, because the browser would send that to the server if this script were gone.
"use strict";

// Publishing puts the commit here (tools/stamp.mjs). A copy that still says "dev" always asks the network first.
const VERSION = "dev";
// And the fingerprints of the scripts and styles of that version. A proxy may hand out an old copy of this
// file, or of a script, for hours, and the server ignores ?v=. So nothing is stored unless it all matches.
const HASHES = {};
const CACHE_NAME = `thermal-studio-${VERSION}`;
// The page makes this one when the user presses "Get the newest version". Without it, nothing is downloaded again.
const WANTED = "thermal-studio-wanted";

const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./manifest.webmanifest",
  "./raster.js",
  "./codes.js",
  "./codes2d.js",
  "./picture.js",
  "./payloads.js",
  "./icons.js",
  "./sheets.js",
  "./templates.js",
  "./items.js",
  "./design.js",
  "./store.js",
  "./studio.js",
  "./panels.js",
  "./connect.js",
  "./feed.js",
  "./core.js",
  "./zlib.js",
  "./models.js",
  "./catalog.js",
  "./transports.js",
  "./app.js",
  "./drivers/yhk.js",
  "./drivers/escpos.js",
  "./drivers/cat.js",
  "./drivers/luck.js",
  "./drivers/labels.js",
  "./drivers/pocket.js",
];

function scopeUrl(path) {
  return new URL(path, self.registration.scope).href;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    // Browsers ask by themselves whether this file has changed. The version in use stays unless a newer one is wanted.
    const names = await caches.keys();
    const kept = self.registration.active && names.some((name) => name.startsWith("thermal-studio-") && name !== WANTED);
    if (VERSION !== "dev" && kept && !names.includes(WANTED)) throw new Error("Nobody asked for a newer version.");
    await caches.delete(WANTED);
    // All or nothing. A page that has moved on, or a script that doesn't match, ends it here, and the
    // browser tries again on a later visit.
    const download = async (asset) => {
      const options = { cache: "reload", ...(HASHES[asset] && { integrity: HASHES[asset] }) };
      const response = await fetch(new Request(`${scopeUrl(asset)}?v=${VERSION}`, options));
      if (!response.ok) throw new Error(`${asset}: ${response.status}`);
      const isPage = asset === "./" || asset.endsWith(".html");
      if (VERSION !== "dev" && isPage && !(await response.clone().text()).includes(`app.js?v=${VERSION}"`)) {
        throw new Error(`${asset}: not version ${VERSION}`);
      }
      return response;
    };
    await download("./"); // the quick way to find out it's the wrong version
    const responses = await Promise.all(ASSETS.map(download));
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(ASSETS.map((asset, i) => cache.put(scopeUrl(asset), responses[i])));
  })());
});

// A new version waits, so it never swaps files under an open page, until the page says the user agreed.
self.addEventListener("message", (event) => {
  if (event.data === "update") event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith("thermal-studio-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.method !== "GET") { // the page never sends anything
    event.respondWith(new Response("Not allowed", { status: 405 }));
    return;
  }
  if (!url.href.startsWith(self.registration.scope)) return;
  // The offline file is only there to be downloaded, and only when somebody chooses its link.
  if (["./sw.js", "./thermal-studio.html"].some((path) => url.pathname === new URL(path, self.registration.scope).pathname)) return;

  const isNavigate = request.mode === "navigate";
  const cacheKey = isNavigate ? scopeUrl("./index.html") : new URL(url.pathname, url.origin).href;
  // An address that isn't one of the page's files could only be there to carry something away.
  if (!ASSETS.some((asset) => scopeUrl(asset) === cacheKey) || !/^(\?v=[\w.-]{1,64})?$/.test(isNavigate ? "" : url.search)) {
    event.respondWith(new Response("Not found", { status: 404 }));
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const wanted = url.searchParams.get("v");
    if (VERSION !== "dev" && (isNavigate || !wanted || wanted === VERSION)) {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    }
    try {
      const response = await fetch(isNavigate ? scopeUrl("./index.html") : request, VERSION === "dev" ? { cache: "no-cache" } : undefined);
      if (VERSION === "dev" && response.ok) await cache.put(cacheKey, response.clone());
      return response;
    } catch {
      return (await cache.match(cacheKey)) ?? new Response("Offline", { status: 503, statusText: "Offline" });
    }
  })());
});
