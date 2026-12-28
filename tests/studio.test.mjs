// The free editor without a page: paper sizes, putting items in place, series of prints, snapping, undo,
// and what's kept of a design. Text and pictures need a browser's canvas, so they aren't here.
import test from "node:test";
import assert from "node:assert/strict";
import "./load.mjs";

const { design, codes, catalog, store, items: { DEFAULTS } } = globalThis.WebThermalPrint;
const paperOf = (key, paper) => { const model = catalog.getModel(key); return design.geometry(model.setup, paper ? model.papers.find((p) => p.key === paper) : model.defaultPaper); };
const roll = paperOf("mx10");
const make = (type, options) => ({ id: `t${Math.random()}`, x: 0, y: 0, w: 48, turn: 0, ...structuredClone(DEFAULTS[type]), type, ...options });
const qr = (text, options) => make("qr", { data: { text }, w: 20, ...options });

test("an MX10 prints 48 mm with 8 dots in every millimetre", () => {
  assert.deepEqual([roll.width, roll.dotsPerMm, roll.height], [384, 8, null]);
  for (const { setup, papers } of catalog.allModels()) for (const paper of papers) {
    const g = design.geometry(setup, paper);
    assert.ok(g.edge.side >= 0 && g.edge.side < 12 && g.edge.end >= 0 && g.edge.end < 12, `${paper.key}: ${JSON.stringify(g.edge)}`);
  }
});

test("items land where they are put, and a code's squares are all the same whole size", () => {
  const item = qr("Hello", { x: 10, y: 5 }), code = codes.qr("Hello"), scale = Math.floor(160 / (code.width + 8));
  const { page, notes, cut } = design.render([item], roll);
  assert.deepEqual([page.width, page.height, notes.size, cut], [384, (5 + 20) * 8 + design.MARGIN * 8, 0, false]);
  const edge = 4 * scale + ((160 - (code.width + 8) * scale) >> 1);
  for (let y = 0; y < code.height * scale; y++) for (let x = 0; x < code.width * scale; x++) {
    assert.equal(page.dots[(40 + edge + y) * 384 + 80 + edge + x], code.dots[Math.floor(y / scale) * code.width + Math.floor(x / scale)]);
  }
});

test("codes cover what's behind them, lines don't, and turning keeps every dot", () => {
  const under = make("line", { y: 9, thick: 2 }), code = qr("x", { x: 14, y: 0 });
  const over = design.render([under, code], roll).page, alone = design.render([code], roll).page;
  for (let y = 0; y < 160; y++) for (let x = 112; x < 272; x++) assert.equal(over.dots[y * 384 + x], alone.dots[y * 384 + x]);
  const ink = ({ dots }) => dots.reduce((a, b) => a + b, 0);
  const bars = make("barcode", { text: "12345678", w: 40, label: false });
  const [flat, turned] = [0, 90].map((turn) => design.render([{ ...bars, turn }], roll));
  assert.equal(ink(flat.page), ink(turned.page));
  const place = [...turned.places.values()][0];
  assert.deepEqual([place.w, place.h], [10, 40], "10 mm high bars take 10 mm across once turned");
});

test("what can't be printed is named, what may not scan or is cut off is flagged, and empty items are skipped", () => {
  const wrong = make("barcode", { kind: "ean13", text: "123" }), long = make("barcode", { text: "x".repeat(60), label: false });
  const outside = qr("x", { x: 40, y: 0 }), empty = qr(""), { page, notes, cut } = design.render([wrong, long, outside, empty], roll);
  assert.match(notes.get(wrong).error, /digits/);
  assert.match(notes.get(long).error, /at least \d+ mm/);
  assert.match(notes.get(outside).warning, /outside the paper/);
  assert.ok(page && cut && !notes.has(empty));
  assert.equal(design.render([empty], roll).page, null);
  assert.equal(design.render([qr("x")], roll, { length: 60 }).page.height, 480, "a fixed length");
});

test("labels of every printer draw without falling off the page", () => {
  for (const { setup, papers } of catalog.allModels()) for (const paper of papers) {
    const g = design.geometry(setup, paper), side = Math.min(...[g.width, g.height].filter(Boolean)) / g.dotsPerMm;
    const { page } = design.render([qr("x", { w: Math.min(side, 20) })], g);
    assert.ok(page && page.dots.length === page.width * page.height, paper.key);
    if (g.width) assert.equal(page.width, g.width);
    if (g.height) assert.equal(page.height, g.height);
  }
});

test("{n} counts up, {item} goes through a list, {1} takes a column, and copies repeat each line", () => {
  const texts = (text, options) => {
    const item = make("text", { text }), series = design.series([item], options);
    return Array.from({ length: series.count }, (_, i) => series.fill(i)(item, design.secretsOf(item)).text);
  };
  assert.deepEqual(texts("Box", { copies: 2 }), ["Box", "Box"]);
  assert.deepEqual(texts("No. {n} of {n}", { copies: 3, first: "8" }), ["No. 8 of 8", "No. 9 of 9", "No. 10 of 10"]);
  assert.deepEqual(texts("{n}", { copies: 3, first: "098" }), ["098", "099", "100"]);
  assert.deepEqual(texts("{n}", { copies: 2, first: "900719925474099267" }), ["900719925474099267", "900719925474099268"]);
  assert.deepEqual(texts("{item} {n}", { copies: 2, list: "Tea\n\n  Rice {n} \n" }), ["Tea 1", "Tea 2", "Rice {n} 3", "Rice {n} 4"]);
  assert.deepEqual(texts("{2}: {1}", { list: "Anna, 4\nBen;7\nCid\t9" }), ["4: Anna", "7: Ben", "9: Cid"]);
  assert.deepEqual(texts("{item}{1}", { list: " \n" }), ["{item}{1}"]);
  assert.deepEqual(texts("{date} {date+7}", { now: new Date(2027, 11, 28), locale: "en-GB" }), ["28 Dec 2027 4 Jan 2028"]);
  const flags = (text, options) => { const { count, varies, noList, uses } = design.series([make("text", { text })], options); return [count, varies, noList, uses.number, uses.item]; };
  assert.deepEqual(flags("Box", { copies: 5, list: "a\nb" }), [5, false, false, false, false], "a list nobody uses is ignored");
  assert.deepEqual(flags("{n}", { copies: 2 }), [2, true, false, true, false]);
  assert.deepEqual(flags("{1}", { copies: 2 }), [2, false, true, false, true]);
});

test("a password is printed as typed, even with {n} in it, unless a list fills it in", () => {
  const wifi = (password) => make("qr", { kind: "wifi", data: { ssid: "Net {n}", password } });
  const fill = (item, options) => design.series([item], options).fill(0)(item, design.secretsOf(item)).data;
  assert.deepEqual(fill(wifi("a{n}{date}{1}"), { first: "5" }), { ssid: "Net 5", password: "a{n}{date}{1}" });
  assert.deepEqual(fill(wifi("{2}"), { list: "x,secret{n}" }), { ssid: "Net 1", password: "secret{n}" });
  const card = make("text", { text: "pw{n}", secret: true });
  assert.equal(design.series([card], { first: "5" }).fill(0)(card, design.secretsOf(card)).text, "pw{n}");
});

test("moving snaps to the paper and to other items, by the shortest way", () => {
  const page = { w: 48, h: null };
  assert.deepEqual(design.snap({ x: 0.6, y: 30, w: 10, h: 5 }, [], page), { dx: -0.6, dy: 0, lines: [{ x: 0 }] });
  assert.equal(design.snap({ x: 18.7, y: 30, w: 10, h: 5 }, [], page).dx.toFixed(2), "0.30", "the middle of the paper");
  const { dy, lines } = design.snap({ x: 30, y: 12.4, w: 7, h: 5 }, [{ x: 2, y: 2, w: 9, h: 10 }], page);
  assert.ok(Math.abs(dy + 0.4) < 1e-9 && lines[0].y === 12, "under the other one");
});

test("undo and redo go through changes, and typing counts as one", () => {
  const plan = design.createDesign({ onChange() {} });
  const item = plan.add({ type: "text", text: "a" });
  plan.set(item, { text: "ab" });
  plan.set(item, { text: "abc" });
  plan.undo();
  assert.equal(plan.items[0].text, "a");
  plan.redo();
  assert.equal(plan.items[0].text, "abc");
  plan.undo(); plan.undo();
  assert.equal(plan.items.length, 0);
  plan.redo(); plan.select(plan.items[0].id); plan.paste(plan.selected);
  assert.equal(new Set(plan.items.map(({ id }) => id)).size, 2);
});

test("files leave passwords out unless asked, and a strange file does no harm", async () => {
  const list = [make("qr", { kind: "wifi", data: { ssid: "Home", password: "hunter2" } }), make("text", { text: "s3cret", secret: true }), make("text", { text: "shown" })];
  assert.ok(store.hasSecrets({ items: list }) && !store.hasSecrets({ items: [list[2]] }));
  const without = await store.toFile([{ name: "a", design: { items: list, length: null } }], false);
  assert.ok(!/hunter2|s3cret/.test(without) && /Home/.test(without) && /shown/.test(without));
  const [{ design: back }] = await store.fromFile(await store.toFile([{ name: "a", design: { items: list, length: 70 } }], true));
  assert.deepEqual([back.length, back.items[0].data.password, back.items[1].text], [70, "hunter2", "s3cret"]);
  const odd = { format: "thermal-studio-design", designs: [{ items: [{ type: "constructor" }, { type: "text", text: { a: 1 }, x: "9", w: 1e9, turn: 45, evil: 1 }, { type: "sheet", sheet: "nope" }, { type: "icon", icon: "__proto__" }] }] };
  const [{ design: { items } }] = await store.fromFile(JSON.stringify(odd));
  assert.deepEqual(items.map(({ type, x, w, turn, evil, text, icon }) => [type, x, w, turn, evil, text, icon]), [["text", 0, 1000, 0, undefined, undefined, undefined], ["icon", 0, 48, 0, undefined, undefined, "star"]]);
  await assert.rejects(store.fromFile("{}"), /isn’t a design file/);
});

test("anything can be marked as a password, and a list that fills one in counts too", async () => {
  const kept = async (items, rest = {}, secrets = false) => (await store.fromFile(await store.toFile([{ name: "a", design: { items, length: null, ...rest } }], secrets)))[0].design;
  const marked = [make("qr", { data: { text: "pw1" }, secret: true }), make("barcode", { text: "pw1", secret: true }), make("table", { text: "pw1", secret: true }), make("sheet", { sheet: "week", options: { a: "pw1" }, secret: true })];
  assert.ok(store.hasSecrets({ items: marked }) && !/pw1/.test(JSON.stringify(await kept(marked))));
  const wifi = make("qr", { kind: "wifi", data: { ssid: "{1}", password: "{2}" } }), list = "Home, hunter2";
  assert.equal((await kept([wifi], { list, first: "7" })).list, "");
  assert.deepEqual([(await kept([wifi], { list, first: "7" }, true)).list, (await kept([make("text", { text: "{1}" })], { list, first: "007" })).first], [list, "007"]);
  assert.equal((await kept([make("text", { text: "Hello" })], { list })).list, "", "a list nobody uses any more");
  assert.equal(store.hasSecrets(await kept([make("qr", { kind: "wifi", data: null })].map((item) => ({ ...item, data: {} })))), false);
});

test("a hostile file can't switch protection off, freeze the page or break the forms", async () => {
  const open = async (items) => (await store.fromFile(JSON.stringify({ format: "thermal-studio-design", designs: [null, { items }] })))[0].design.items;
  assert.deepEqual(await open([{ type: ["qr"], kind: "wifi" }, { type: "qr", kind: "nope" }, { type: "barcode", kind: "constructor" }]), []);
  const [line, text, code] = await open([{ type: "line", thick: 5000, w: 1e9, style: "x" }, { type: "text", size: null, font: "toString", align: "up", invert: 1 }, { type: "qr", kind: "wifi", data: null, level: "Z" }]);
  assert.deepEqual([line.thick, line.w, line.style, text.size, text.font, text.align, text.invert, code.data, code.level], [10, 1000, "solid", undefined, undefined, undefined, false, {}, undefined]);
  assert.ok(store.hasSecrets({ items: await open([{ type: "qr", kind: "wifi", data: { ssid: "Home", password: 12345678 } }]) }), "a password that is a number");
  assert.equal((await open([{ type: "text", size: 92, text: "7" }]))[0].size, 92, "as large as the handle can make it");
  assert.equal((await open(Array.from({ length: 900 }, () => ({ type: "line" })))).length, 500);
  assert.equal({}.polluted, undefined);
  const [bad] = await open([JSON.parse('{"type":"qr","kind":"text","data":{"__proto__":{"polluted":1},"text":"x"}}')]);
  assert.deepEqual([bad.data.text, bad.data.polluted, {}.polluted], ["x", undefined, undefined]);
});

test("it says when something lies on a code, or a code hides something", () => {
  const code = qr("x", { x: 10, y: 0 }), over = make("line", { y: 9, thick: 1 }), under = make("line", { y: 9, thick: 1 });
  assert.match(design.render([code, over], roll).notes.get(code).warning, /lies on this code/);
  assert.match(design.render([under, code], roll).notes.get(code).warning, /covers something/);
  assert.equal(design.render([code, make("line", { y: 21 })], roll).notes.size, 0);
});
