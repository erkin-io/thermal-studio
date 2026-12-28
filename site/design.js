// A design: items placed freely on the paper, with undo, snapping, and one page of dots as the result.
// It's only kept in memory. store.js keeps a copy when the user asks for it, and nothing else does.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});

  const MARGIN = 1.5; // mm of white under the last item, so the tear edge doesn't touch it
  const EMPTY = 6; // mm an item takes while there's nothing in it to draw

  // ---- Paper

  const PAPER_WIDTHS = [15, 57, 80, 112, 148, 210, 216]; // mm, for papers that don't say

  // What the paper allows, in dots. On sideways labels the design is drawn along the tape and turned
  // later, so width runs along the tape and height across it. width is null when the tape can be any length.
  // edge is what the printer can't reach on each side, in mm: { side, end } the way the design is read.
  function geometry(setup, paper) {
    const dpi = setup.dpi || 203;
    // Heads sold as 200 or 203 dpi have 8 dots in every millimetre, and 300 dpi ones nearly 12.
    const dotsPerMm = dpi === 200 || dpi === 203 ? 8 : dpi / 25.4;
    const across = paper.render ?? paper.width;
    const along = paper.height ?? null;
    const sideways = paper.rotate === 90 || paper.rotate === 270;
    const isSheet = paper.mode === "a4_sheet" || paper.mode === "folder";
    const [paperAcross, paperAlong] = paper.mm ?? [];
    const printed = across / dotsPerMm;
    const beside = Math.max(0, (paperAcross ?? PAPER_WIDTHS.find((mm) => mm >= printed + 2) ?? printed) - printed) / 2;
    const beyond = !along ? 0 : paperAlong ? Math.max(0, paperAlong - along / dotsPerMm) / 2 : beside;
    const longest = paper.maxHeight ?? (paper.mode === "a4_sheet" ? (dpi >= 280 ? 3800 : 2400) : Math.round(500 * dotsPerMm));
    return {
      dpi, dotsPerMm, sideways, isSheet,
      width: sideways ? along : across,
      height: sideways ? across : along,
      longest: sideways ? Math.round(300 * dotsPerMm) : Math.max(longest, along ?? 0),
      edge: sideways ? { side: beyond, end: beside } : { side: beside, end: beyond },
    };
  }

  // ---- Text that changes with every print

  const WORD = /\{(n|item|[1-9]|date|time)([+-]\d{1,4})?\}/g;
  const cells = (line) => (line.includes("\t") ? line.split("\t") : line.includes(";") ? line.split(";") : line.split(",")).map((cell) => cell.trim());

  // Goes through every text of an item. secret says whether it's a password, whose characters are kept as
  // they are unless there's a list to take it from.
  function eachText(value, change, secretKeys, key = "") {
    if (typeof value === "string") return change(value, secretKeys.has(key));
    if (Array.isArray(value)) return typeof value[0] === "object" ? value : value.map((part) => eachText(part, change, secretKeys, key));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, part]) => [name, eachText(part, change, secretKeys, name)]));
    return value;
  }
  const secretsOf = (item) => {
    const fields = item.type === "qr" ? TP.payloads.kinds.find(({ kind }) => kind === item.kind)?.fields ?? [] : [];
    if (item.secret) return new Set(item.type === "qr" ? fields.map(({ key }) => key) : item.type === "sheet" ? Object.keys(item.options) : ["text"]);
    return new Set(fields.filter(({ secret }) => secret).map(({ key }) => key));
  };

  // Works out how many prints a design makes. {n} is first, first + 1 and so on, keeping zeros in front.
  // {item} goes through the lines of list, and {1}, {2}… through the columns of that line.
  function series(items, { copies = 1, first = "1", list = "", now = new Date(), locale } = {}) {
    const used = new Set();
    const lines = list.split("\n").map((line) => line.trim()).filter(Boolean);
    for (const item of items) {
      eachText(item, (text, secret) => {
        for (const [, word] of text.matchAll(WORD)) if (!secret || (lines.length && /item|\d/.test(word))) used.add(word);
        return text;
      }, secretsOf(item));
    }
    const needsList = [...used].some((word) => word === "item" || /\d/.test(word));
    const entries = needsList && lines.length ? lines : [null];
    const digits = first.replace(/\D/g, "") || "1", count = entries.length * copies;
    const dateText = (days) => {
      const day = new Date(now);
      day.setDate(day.getDate() + days);
      return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(day);
    };
    return {
      count,
      varies: count > 1 && (used.has("n") || entries.length > 1),
      uses: { number: used.has("n"), item: needsList },
      noList: needsList && !lines.length,
      fill: (i) => {
        const line = entries[Math.floor(i / copies)];
        const word = (secret) => (whole, name, days) => {
          if (/^(item|\d)$/.test(name)) return line === null || days ? whole : name === "item" ? line : cells(line)[name - 1] ?? "";
          if (secret) return whole;
          if (name === "n") return days ? whole : String(BigInt(digits) + BigInt(i)).padStart(digits.length, "0");
          if (name === "date") return dateText(+(days ?? 0));
          return days ? whole : new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(now);
        };
        return (item, secrets) => eachText(item, (text, secret) => (text.includes("{") ? text.replace(WORD, word(secret)) : text), secrets);
      },
    };
  }

  // ---- One page

  // Resolves to { page: { dots, width, height } or null, notes, places, cut, hasPicture }. notes maps items to
  // { error } or { warning }, and places maps them to { x, y, w, h } in mm.
  function render(items, g, { fill = null, length = null } = {}) {
    const mm = g.dotsPerMm, notes = new Map(), places = new Map(), drawn = [];
    for (const item of items) {
      const { image, error, warning, solid } = TP.items.draw(item, g, fill ? (options) => fill(options, secretsOf(item)) : undefined);
      const quarter = (item.turn ?? 0) % 180 !== 0;
      if (error) notes.set(item, { error });
      else if (warning) notes.set(item, { warning });
      const x = Math.round(item.x * mm), y = Math.round(item.y * mm);
      const box = image ?? (quarter ? { width: Math.round((item.h ?? EMPTY) * mm), height: Math.round(item.w * mm) } : { width: Math.round(item.w * mm), height: Math.round((item.h ?? EMPTY) * mm) });
      places.set(item, { x: item.x, y: item.y, w: box.width / mm, h: box.height / mm, empty: !image });
      if (image) drawn.push({ item, image, x, y, solid });
    }
    const fixed = length && !g.sideways ? Math.round(length * mm) : null;
    const reach = (side, size) => Math.min(g.longest, Math.max(0, ...drawn.map((d) => d[side] + d.image[size])) + Math.round(MARGIN * mm));
    const width = g.width ?? Math.max(reach("x", "width"), 40), height = g.height ?? fixed ?? reach("y", "height");
    if (!drawn.length) return { page: null, notes, places, cut: false, hasPicture: false };
    const dots = new Uint8Array(width * height), codes = [];
    let cut = false;
    const flag = (item, warning) => { if (!notes.has(item)) notes.set(item, { warning }); };
    for (const { item, image, x, y, solid } of drawn) {
      const isCode = item.type === "qr" || item.type === "barcode";
      let hides = false;
      const damaged = codes.filter((code) => x < code.right && x + image.width > code.x && y < code.bottom && y + image.height > code.y).map((code) => ({ ...code, hit: false }));
      if (x < 0 || y < 0 || x + image.width > width + 1 || y + image.height > height + 1) {
        cut = true;
        if (!notes.has(item)) notes.set(item, { warning: "Part of this is outside the paper and won’t be printed." });
      }
      const left = Math.max(0, -x), right = Math.min(image.width, width - x);
      for (let row = Math.max(0, -y); row < Math.min(image.height, height - y); row++) {
        const from = row * image.width, to = (y + row) * width + x;
        for (let col = left; col < right; col++) {
          const dot = image.dots[from + col], before = dots[to + col];
          if (dot === before || (!dot && !solid)) continue;
          dots[to + col] = dot;
          if (isCode && before) hides = true;
          for (const code of damaged) if (!code.hit && x + col >= code.x && x + col < code.right && y + row >= code.y && y + row < code.bottom) code.hit = true;
        }
      }
      for (const { item: code, hit } of damaged) if (hit) flag(code, "Something lies on this code, so it may not scan. Move one of them.");
      if (hides) flag(item, "This code covers something under it. Move one of them.");
      if (isCode) codes.push({ item, x, y, right: x + image.width, bottom: y + image.height });
    }
    if (!dots.includes(1)) return { page: null, notes, places, cut, hasPicture: false };
    return { page: { dots, width, height }, notes, places, cut, hasPicture: drawn.some(({ item }) => item.type === "image") };
  }

  // ---- Snapping. Finds the nearest line that an edge or the middle of the moving box can sit on.

  // moving: { x, y, w, h }. others: the same for what stays. page: { w, h }. Resolves to { dx, dy, lines }.
  function snap(moving, others, page, near = 1) {
    const find = (at, size, edges) => {
      let best = null;
      for (const edge of edges) {
        for (const own of [at, at + size / 2, at + size]) {
          const by = edge - own;
          if (Math.abs(by) <= near && (!best || Math.abs(by) < Math.abs(best.by) - 1e-6)) best = { by, edge };
        }
      }
      return best;
    };
    const sides = (at, size) => others.flatMap((other) => [other[at], other[at] + other[size] / 2, other[at] + other[size]]);
    const x = find(moving.x, moving.w, [0, ...(page.w ? [page.w / 2, page.w] : []), ...sides("x", "w")]);
    const y = find(moving.y, moving.h, [0, ...(page.h ? [page.h / 2, page.h] : []), ...sides("y", "h")]);
    return { dx: x?.by ?? 0, dy: y?.by ?? 0, lines: [...(x ? [{ x: x.edge }] : []), ...(y ? [{ y: y.edge }] : [])] };
  }

  // ---- The design being edited

  const round = (mm) => Math.round(mm * 1000) / 1000;

  function createDesign({ onChange }) {
    let items = [], length = null, first = "1", list = "", count = 0;
    let past = [], future = [], lastKey = null, lastAt = 0;
    const selected = new Set(); // ids

    const copy = (item) => {
      const { bitmap, blob, ...rest } = item;
      return Object.assign(structuredClone(rest), blob !== undefined && { bitmap, blob });
    };
    const state = () => ({ items: items.map(copy), length, first, list });
    const nextId = () => `i${++count}`;

    // Remembers how things were before a change. Changes with the same key in quick succession, such as
    // typing or dragging a slider, are undone together.
    function remember(key = null) {
      const now = Date.now();
      if (!(key && key === lastKey && now - lastAt < 1200)) {
        past.push(state());
        if (past.length > 100) past.shift();
      }
      future = [];
      lastKey = key;
      lastAt = now;
    }
    function go(from, to) {
      if (!from.length) return;
      to.push(state());
      ({ items, length, first, list } = from.pop());
      for (const id of [...selected]) if (!items.some((item) => item.id === id)) selected.delete(id);
      lastKey = null;
      onChange({ structure: true });
    }

    const get = (id) => items.find((item) => item.id === id);
    const chosen = () => items.filter((item) => selected.has(item.id));
    const make = ({ id, ...options }) => ({ id: nextId(), x: 0, y: 0, w: 48, turn: 0, ...structuredCloneSafe(TP.items.DEFAULTS[options.type]), ...options });
    const structuredCloneSafe = (value) => structuredClone(value);

    function select(ids, { add = false } = {}) {
      if (!add) selected.clear();
      for (const id of [ids].flat()) { if (add && selected.has(id)) selected.delete(id); else if (id) selected.add(id); }
      onChange({ structure: true, selection: true });
    }

    return {
      get items() { return items; },
      get length() { return length; },
      get first() { return first; }, // where {n} starts
      get list() { return list; }, // the lines for {item}
      get canUndo() { return past.length > 0; },
      get canRedo() { return future.length > 0; },
      get selected() { return chosen(); },
      isSelected: (id) => selected.has(id),
      get, select, remember, copy,

      add(options, { quiet = false, select: choose = true } = {}) {
        if (!quiet) remember();
        const item = make(options);
        items.push(item);
        selected.clear();
        if (choose) selected.add(item.id);
        if (!quiet) onChange({ structure: true });
        return item;
      },
      // Changes options of an item. Calls with the same options in a row count as one step to undo.
      set(item, changes, key = `${item.id}:${Object.keys(changes).join()}`) {
        remember(key);
        Object.assign(item, changes);
        onChange({});
      },
      // Moves things without a step to undo of its own; call remember() first.
      place(item, changes) {
        for (const [name, value] of Object.entries(changes)) item[name] = typeof value === "number" ? round(value) : value;
      },
      remove() {
        if (!selected.size) return;
        remember();
        items = items.filter((item) => !selected.has(item.id));
        selected.clear();
        onChange({ structure: true });
      },
      // Puts copies of items in the design, a little lower than the originals.
      paste(copies, { dx = 2, dy = 2 } = {}) {
        if (!copies.length) return;
        remember();
        selected.clear();
        for (const original of copies) {
          const { wide, ...rest } = original, item = { ...copy(rest), id: nextId() };
          item.x = round(item.x + dx);
          item.y = round(item.y + dy);
          items.push(item);
          selected.add(item.id);
        }
        onChange({ structure: true });
      },
      order(to) {
        remember();
        const rest = items.filter((item) => !selected.has(item.id));
        items = to === "front" ? [...rest, ...chosen()] : [...chosen(), ...rest];
        onChange({ structure: true });
      },
      setSeries(changes) {
        remember(`series:${Object.keys(changes)}`);
        ({ first, list } = { first, list, ...changes });
        onChange({});
      },
      setLength(mm) { remember("length"); length = mm; onChange({}); },
      load({ items: found, length: long = null, first: from = "1", list: lines = "" }, { fresh = false } = {}) {
        if (fresh) { past = []; future = []; } else remember();
        items = found.map(make);
        length = long;
        first = from;
        list = lines;
        selected.clear();
        onChange({ structure: true, loaded: true });
      },
      undo() { go(past, future); },
      redo() { go(future, past); },
      changed: (what = {}) => onChange(what),
    };
  }

  TP.design = { MARGIN, EMPTY, geometry, series, render, snap, createDesign, secretsOf };
})();
