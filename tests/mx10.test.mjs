// The recipe for the MX10, which was measured on a real one: these bytes printed dark and even, while the
// catalogue's own printed pale. Changing any of them needs a new test on paper.
import test from "node:test";
import assert from "node:assert/strict";
import "./load.mjs";

const { catalog, core: { Printer, join }, cat, transports } = globalThis.WebThermalPrint;
const model = catalog.getModel("mx10");
const pack = (command, data) => join([0x51, 0x78, command, 1, data.length, 0], data, cat.crc8(data), 0xff);
const page = (rows = 30) => ({ dots: new Uint8Array(384 * rows).fill(1), width: 384, height: rows });

function simulator({ temperature = 28, status = () => 0, hold = null } = {}) {
  const reader = new cat.PacketReader([0x51, 0x78]), log = [], writes = [];
  const sim = {
    kind: "Bluetooth", name: "MX10", log, writes, reopened: 0,
    async send(bytes) {
      await this.gate(bytes.length);
      writes.push(bytes.length);
      for (const { command, data } of reader.push(bytes)) {
        log.push([command, ...data]);
        const answer = command === 0xa3 ? pack(0xa3, [status()]) : command === 0xd3 ? pack(0xd3, [temperature]) : null;
        if (answer && command === 0xa3 && hold && rows(log).length) { hold.push(answer); continue; }
        if (answer) setTimeout(() => this.onData?.(answer), 1);
      }
    },
    again: null,
    reopen() {
      if (!this.again) {
        this.reopened++;
        this.again = new Promise((resolve) => setTimeout(resolve, 30)).then(() => { this.again = null; });
      }
      return this.again;
    },
    async close() { this.onClose?.(); },
  };
  return sim;
}
const rows = (log) => log.filter(([command]) => command === 0xa2);
const blank = ([, ...data]) => data.every((b) => !b);
const options = { paper: model.defaultPaper, text: true, level: 3 };

test("a page has blank rows around it, a slow motor and more heat, in whole packets", async () => {
  const sim = simulator(), printer = new Printer(sim, model.setup, model.papers);
  await printer.start();
  sim.log.length = 0;
  assert.equal(await printer.print(page(), options), true, "it says when it's done");
  const printed = rows(sim.log);
  assert.deepEqual([printed.length, printed.findIndex((row) => !blank(row)), printed.slice(70).every(blank)], [170, 40, true]);
  const sent = (command) => sim.log.filter(([c]) => c === command).map(([, ...data]) => data);
  assert.deepEqual(sent(0xf2), [[1, 180]]);
  assert.deepEqual(sent(0xaf), [[0x00, 0x60]]);
  assert.deepEqual(sent(0xa4), [[0x34]]);
  assert.deepEqual(sent(0xbd), [[32]]);
  assert.deepEqual(sent(0xa1), [], "it doesn't always obey the feed command");
  assert.ok(Math.max(...sim.writes) <= 168);
  assert.equal(model.setup.tune.usual, 4);
  assert.deepEqual(transports.packetPlan(model.setup.ble), { size: 168, delay: 20, ackEvery: 0 });
});

test("copies are one run, and the next run gets a new connection", async () => {
  const sim = simulator(), printer = new Printer(sim, model.setup, model.papers);
  await printer.start();
  sim.log.length = 0;
  await printer.printAll(3, () => page(), options);
  assert.equal(rows(sim.log).length, 40 + 3 * 30 + 2 * 16 + 100, "only the last copy goes to the cutter");
  assert.equal(sim.reopened, 1, "right after the run, so the next one needn't wait");
  await printer.printAll(1, () => page(), options);
  assert.equal(sim.reopened, 2, "once for each run");
});

test("every copy goes to the cutter when asked", async () => {
  const sim = simulator(), printer = new Printer(sim, model.setup, model.papers);
  await printer.printAll(3, () => page(), { ...options, apart: true });
  assert.equal(rows(sim.log).length, 40 + 3 * 130);
});

test("a hot head gets less heat, or none", async () => {
  for (const [temperature, density] of [[49, 180], [50, 160], [55, 120]]) {
    const sim = simulator({ temperature }), printer = new Printer(sim, model.setup, model.papers);
    await printer.print(page(), options);
    assert.equal(sim.log.find(([c]) => c === 0xf2)[2], density);
  }
  await assert.rejects(new Printer(simulator({ temperature: 65 }), model.setup, model.papers).print(page(), options), { code: "hot" });
});

test("faults stop it, 0x80 only means busy, and it works again afterwards", async () => {
  let status = 0x80;
  const sim = simulator({ status: () => status }), printer = new Printer(sim, model.setup, model.papers);
  assert.equal(await printer.print(page(), options), true);
  for (const [flags, code] of [[1, "paper"], [0x82, "cover"], [8, "battery"]]) {
    status = flags;
    sim.log.length = 0;
    await assert.rejects(printer.print(page(), options), { code });
    assert.equal(rows(sim.log).length, 0);
  }
  status = 0;
  assert.equal(await printer.print(page(), options), true);
});

test("Stop works while the printer asks to wait, and the next print isn't stuck", async () => {
  const sim = simulator(), printer = new Printer(sim, model.setup, model.papers), stopper = new AbortController();
  const usual = sim.send;
  sim.send = async function (bytes) { await usual.call(this, bytes); if (rows(sim.log).length > 45) this.onData(pack(0xae, [0x10])); };
  setTimeout(() => stopper.abort(), 100);
  const began = Date.now();
  await assert.rejects(printer.print(page(200), { ...options, signal: stopper.signal }), { code: "cancelled" });
  assert.ok(Date.now() - began < 4000);
  sim.send = usual;
  sim.log.length = 0;
  assert.equal(await printer.print(page(), options), true);
  assert.equal(sim.reopened, 2, "before it, because the last run was cut off, and after it");
});

test("a run stops when the head gets too hot on the way", async () => {
  const sim = simulator(), printer = new Printer(sim, model.setup, model.papers), usual = sim.send;
  sim.send = async function (bytes) { await usual.call(this, bytes); await new Promise((r) => setTimeout(r, 1)); };
  const run = printer.printAll(6, (i) => { if (i === 3) sim.onData(pack(0xd3, [70])); return page(); }, options);
  await assert.rejects(run, (error) => error.code === "hot" && error.printed >= 3 && error.printed < 6);
  assert.ok(sim.log.filter(([c]) => c === 0xd3).length >= 3, "it asks as it goes");
});

test("it's only done when the last status question is answered, not an older one", async () => {
  // Like a real MX10: it takes everything quickly and answers when the paper gets there.
  const queue = [], sim = simulator({ hold: queue }), printer = new Printer(sim, model.setup, model.papers);
  let done = false;
  const run = printer.printAll(3, () => page(), options).then((answer) => { done = answer; });
  for (let i = 0; i < 400 && rows(sim.log).length < 262; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  await new Promise((resolve) => setTimeout(resolve, 50));
  while (queue.length > 1) sim.onData(queue.shift());
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(done, false, "one answer is still missing");
  sim.onData(queue.shift());
  await run;
  assert.equal(done, true);
});

test("a test strip changes only what it says", async () => {
  const strip = async (recipe) => {
    const sim = simulator(), printer = new Printer(sim, model.setup, model.papers);
    await printer.print(page(), { ...options, recipe });
    return { first: rows(sim.log).findIndex((row) => !blank(row)), speed: sim.log.find(([c]) => c === 0xbd)[1], density: sim.log.find(([c]) => c === 0xf2)[2] };
  };
  const heat = async (recipe) => {
    const sim = simulator(), printer = new Printer(sim, model.setup, model.papers), of = (command) => sim.log.find(([c]) => c === command).slice(1);
    await printer.print(page(), { ...options, recipe });
    return [of(0xf2)[1], of(0xaf)[0] | (of(0xaf)[1] << 8), of(0xa4)[0]];
  };
  assert.deepEqual(await heat({}), [130, 15000, 0x33]);
  assert.deepEqual(await heat({ density: 200 }), [200, 15000, 0x33]);
  assert.deepEqual(await heat({ energy: 32768 }), [130, 32768, 0x33]);
  assert.deepEqual(await heat({ quality: 5 }), [130, 15000, 0x35]);
  assert.deepEqual(await strip({}), { first: 0, speed: 10, density: 130 });
  assert.deepEqual(await strip({ lead: 40 }), { first: 40, speed: 10, density: 130 });
  assert.deepEqual(await strip({ slow: 32 }), { first: 0, speed: 32, density: 130 });
});
