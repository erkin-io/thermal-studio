// Keeps designs in this browser, only when the user presses Save, and turns them into files and back.
// Passwords are left out unless the user chooses to keep them.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});
  const NAME = "thermal-studio", STORE = "designs", FORMAT = "thermal-studio-design";

  let opening = null;
  const open = () => (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "key" });
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); opening = null; }; // another tab wants to erase it
      resolve(db);
    };
    request.onerror = () => { opening = null; reject(new Error("This browser doesn’t let the page keep anything. Save a file instead.")); };
  }));
  async function run(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const deal = db.transaction(STORE, mode), request = work(deal.objectStore(STORE));
      deal.oncomplete = () => resolve(request?.result);
      deal.onerror = deal.onabort = () => reject(new Error("There’s no room left to save this. Delete a saved design or save a file."));
    });
  }

  // Pages opened from disk share one store in some browsers, so any other local page could read it.
  const shared = () => globalThis.location?.protocol === "file:";

  const part = (item) => (item.type === "qr" ? "data" : item.type === "sheet" ? "options" : null); // where its texts are
  const LISTED = /\{(item|[1-9])\}/;
  const secretTexts = (item) => {
    const texts = part(item) ? item[part(item)] : item;
    return [...TP.design.secretsOf(item)].map((key) => texts[key]).filter((text) => typeof text === "number" || (typeof text === "string" && text)); // files can hold numbers
  };
  // The list is a password too when a password is filled in from it.
  const listIsSecret = ({ items, list }) => Boolean(list) && items.some((item) => secretTexts(item).some((text) => LISTED.test(text)));
  const hasSecrets = (design) => design.items.some((item) => secretTexts(item).length > 0);
  function withoutSecrets(item) {
    const keys = TP.design.secretsOf(item), inside = part(item);
    const clear = (texts) => Object.fromEntries(Object.entries(texts).filter(([key]) => !keys.has(key)));
    if (!keys.size) return item;
    return inside ? { ...item, [inside]: clear(item[inside]) } : { ...item, text: "" };
  }

  // Pictures are drawn again, so nothing hidden is kept: not the parts that were cropped away, and not the
  // place and time that phones write into photos. They're also no larger than a print can use.
  const LARGEST = 1600;
  async function redrawn(item) {
    if (item.type !== "image" || !item.bitmap) return item;
    const { bitmap, crop, blob } = item, part = crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const from = [part.x * bitmap.width, part.y * bitmap.height, part.w * bitmap.width, part.h * bitmap.height];
    const scale = Math.min(1, LARGEST / Math.max(from[2], from[3])), w = Math.max(1, Math.round(from[2] * scale)), h = Math.max(1, Math.round(from[3] * scale));
    const canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, ...from, 0, 0, w, h);
    const type = blob?.type === "image/jpeg" ? "image/jpeg" : "image/png";
    return { ...item, blob: await canvas.convertToBlob({ type, quality: 0.92 }), crop: null };
  }
  // What's kept of a design: everything but the decoded pictures.
  async function plain({ items, length, first = "1", list = "" }, secrets) {
    const kept = [];
    for (const item of items) {
      const { bitmap, id, ...rest } = await redrawn(secrets ? item : withoutSecrets(item));
      kept.push(structuredClone(rest));
    }
    // A list nobody uses any more may still hold passwords, so it isn't kept either.
    const used = TP.design.series(items, { list }).uses.item;
    return { length, first, list: used && (secrets || !listIsSecret({ items, list })) ? list : "", items: kept };
  }

  const toText = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  function toBlob(text) {
    const [, type, data] = /^data:(image\/(?:png|jpeg|webp|gif|bmp|avif));base64,([A-Za-z0-9+/=]+)$/.exec(text) ?? [];
    if (!data) throw new Error("A picture in this file is damaged.");
    return new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type });
  }

  // Files come from anywhere, so only options the page knows, of the kind and size it expects, are taken over.
  const LIMITS = { size: [1.5, 200], thick: [0.1, 10], gap: [0, 20], h: [0.5, 1000], brightness: [-100, 100], contrast: [-100, 100], gamma: [0.4, 2.5], sharpen: [0, 100], threshold: [0, 255], cell: [3, 20] };
  const CHOICES = {
    font: () => Object.keys(TP.items.FONTS), align: () => ["left", "center", "right"], level: () => ["L", "M", "Q", "H"],
    shape: () => ["rect", "round", "ellipse"], fill: () => ["none", "black", "grey"], borders: () => ["none", "rows", "grid"], box: () => ["square", "round", "number", "dot"],
  };
  const most = 100_000; // letters in one text
  const number = (value, least, highest, other) => (Number.isFinite(value) ? Math.min(highest, Math.max(least, value)) : other);
  const texts = (value) => Object.fromEntries(Object.entries(value).filter(([key, part]) => key.length < 40 && key !== "__proto__" && (["boolean", "number"].includes(typeof part) || (typeof part === "string" && part.length < most))));
  function clean(raw) {
    if (typeof raw?.type !== "string" || !Object.hasOwn(TP.items.DEFAULTS, raw.type)) return null;
    const { type } = raw, defaults = TP.items.DEFAULTS[type];
    const item = { type, x: number(raw.x, -200, 1000, 0), y: number(raw.y, 0, 2000, 0), w: number(raw.w, 0.5, 1000, 48), turn: [90, 180, 270].includes(raw.turn) ? raw.turn : 0 };
    if (Number.isFinite(raw.h)) item.h = number(raw.h, ...LIMITS.h);
    for (const [key, usual] of Object.entries(defaults)) {
      const value = raw[key];
      if (value === undefined || ["h", "bitmap", "blob", "crop", "strokes"].includes(key)) continue;
      if (key in LIMITS) { if (Number.isFinite(value)) item[key] = number(value, ...LIMITS[key]); }
      else if (key in CHOICES) { if (CHOICES[key]().includes(value)) item[key] = value; }
      else if (typeof usual === "boolean") item[key] = value === true;
      else if (typeof usual === "string") { if (typeof value === "string" && value.length < most) item[key] = value; }
      else if (value && typeof value === "object" && !Array.isArray(value)) item[key] = texts(value);
    }
    if (type === "qr") item.data ??= {};
    if (type === "sheet") item.options ??= {};
    const known = (list, key) => list.some((entry) => entry[key] === (item[key] ?? defaults[key]));
    if ((type === "qr" && !known(TP.payloads.kinds, "kind")) || (type === "barcode" && !known(TP.codes.kinds, "kind")) || (type === "sheet" && !known(TP.sheets.kinds, "sheet"))) return null;
    if (type === "icon" && !known(TP.icons.list, "name") && !TP.icons.list.some(({ name }) => name === item.icon)) item.icon = "star";
    if (type === "line" && !["solid", "dashed", "dotted", "double", "cut"].includes(item.style)) item.style = "solid";
    if (type === "image") {
      if (!known(TP.picture.styles, "style")) item.style = "photo";
      const { x, y, w, h } = raw.crop ?? {};
      if ([x, y, w, h].every((n) => n >= 0 && n <= 1) && w > 0 && h > 0 && x + w <= 1.001 && y + h <= 1.001) item.crop = { x, y, w, h };
    }
    if (type === "drawing") {
      const strokes = Array.isArray(raw.strokes) ? raw.strokes.slice(0, 2000) : [];
      item.strokes = strokes.filter((s) => Array.isArray(s?.points) && s.points.length < 20_000 && s.points.length % 2 === 0 && s.points.every(Number.isFinite)).map(({ thick, points }) => ({ thick: number(thick, ...LIMITS.thick, 0.5), points: [...points] }));
    }
    return item;
  }

  // Decodes the pictures of a design that was kept or read from a file.
  async function ready({ items, length, first, list: lines }) {
    const list = [];
    for (const raw of items.slice(0, 500)) {
      const item = clean(raw);
      if (!item) continue;
      if (item.type === "image") {
        if (!raw.blob) continue;
        item.blob = typeof raw.blob === "string" ? toBlob(raw.blob) : raw.blob;
        item.bitmap = await createImageBitmap(item.blob);
      }
      list.push(item);
    }
    return {
      items: list, length: Number.isFinite(length) && length > 0 ? Math.min(1000, length) : null,
      first: typeof first === "string" ? first.replace(/\D/g, "").slice(0, 18) || "1" : "1",
      list: typeof lines === "string" ? lines.slice(0, most) : "",
    };
  }

  async function toFile(designs, secrets) {
    const out = [];
    for (const { name, design } of designs) {
      const { items, ...rest } = await plain(design, secrets);
      for (const item of items) if (item.blob) item.blob = await toText(item.blob);
      out.push({ name, ...rest, items });
    }
    return JSON.stringify({ format: FORMAT, version: 1, designs: out }, null, 1);
  }
  async function fromFile(text) {
    let data;
    try { data = JSON.parse(text); } catch { data = null; }
    if (data?.format !== FORMAT || !Array.isArray(data.designs)) throw new Error("This isn’t a design file from this page.");
    const found = [];
    for (const { name, items, ...rest } of data.designs.slice(0, 200).filter(Boolean)) {
      if (Array.isArray(items)) found.push({ name: typeof name === "string" ? name.slice(0, 80) : "Design", design: await ready({ items, ...rest }) });
    }
    if (!found.length) throw new Error("There’s no design in this file.");
    return found;
  }

  TP.store = {
    hasSecrets, shared, toFile, fromFile, ready,
    async list() { return (await run("readonly", (store) => store.getAll())).sort((a, b) => b.saved - a.saved); },
    async save(name, design, { secrets = false, key = crypto.randomUUID(), thumb = null } = {}) {
      const kept = await plain(design, secrets && !shared());
      await run("readwrite", (store) => store.put({ key, name, saved: Date.now(), thumb, ...kept }));
      return key;
    },
    // An earlier version could keep passwords from a page opened from disk. This takes them out again.
    async tidy() {
      if (!shared() || !(await indexedDB.databases?.())?.some(({ name }) => name === NAME)) return;
      for (const { key, name, saved, thumb, ...design } of await run("readonly", (store) => store.getAll())) {
        const opened = await ready(design);
        if (!hasSecrets(opened)) continue;
        const kept = await plain(opened, false);
        await run("readwrite", (store) => store.put({ key, name, saved, thumb: null, ...kept }));
      }
    },
    remove: (key) => run("readwrite", (store) => store.delete(key)),
    // Forgets everything this page has kept in the browser. Fails if another tab still holds on to it.
    async erase() {
      try { (await open()).close(); } catch { /* nothing to close */ }
      opening = null;
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(NAME), stuck = () => reject(new Error("Nothing is certain to be erased yet. Close the other tabs of this page and try again."));
        const timer = setTimeout(stuck, 3000); // other tabs let go by themselves, unless they're frozen
        request.onsuccess = () => { clearTimeout(timer); resolve(); };
        request.onerror = () => { clearTimeout(timer); stuck(); };
      });
      for (const key of Object.keys(localStorage)) if (key.startsWith("tp.")) localStorage.removeItem(key);
    },
  };
})();
