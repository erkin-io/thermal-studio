// Every kind of barcode. The patterns below were read back by independent scanners at 2, 3 and 4 dots a module
// before their hashes were written down (zxing-cpp 3.1.9 through zxing-wasm, ZXing.Net 0.16.11 for MSI, and
// quagga2 1.14.1 for Pharmacode, which needs 8 dots or more), so if one changes, have a scanner read it again.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

for (const file of ["codes.js", "codes2d.js"]) await import(new URL(`../site/${file}`, import.meta.url));
const { codes } = globalThis.WebThermalPrint;
const digest = (values) => createHash("sha256").update(Uint8Array.from(values)).digest("hex").slice(0, 16);

const LINK = "https://example.com/?q=1&page=22#top", ACCENTS = "Árvíztűrő tükörfúrógép 😀";
const LONG = `${LINK} ${ACCENTS} `.repeat(4);
// Kind, what was typed, the label if it differs, width and height in modules, hash, options.
const READ = [
  ["code128", "ABC-1234", null, 112, 1, "524bdf7a1ab3d1e2"],
  ["code128", "aB3$x9!~ q{Z}|\\^", null, 211, 1, "156798bb8d1b4ae4"],
  ["code39", "PART 42", null, 143, 1, "bb7cbea4690911d0"],
  ["code39", "A-1.$/+% Z", null, 191, 1, "0167541443b0aff0"],
  ["code39", "N/A", null, 79, 1, "6de433e0b138be70"],
  ["code39check", "PART 42", "PART 426", 159, 1, "8df31f7ba038ba33"],
  ["code39check", "HELLO", "HELLOB", 127, 1, "054db914ee7f1fcb"],
  ["code93", "Box 7a", null, 118, 1, "d13229369c72338f"],
  ["code93", "THE QUICK BROWN FOX 0123456789", null, 307, 1, "f4f62103384b5a54"],
  ["code93", "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~", null, 559, 1, "7b82a4d01f411d94"],
  ["ean13", "400638133393", "4 006381 333931", 95, 1, "08bae0cce725409c"],
  ["ean13", "4006381333931+12", "4 006381 333931  12", 124, 1, "a0e9021c17cd8ad6"],
  ["ean13", "5901234123457 + 00399", "5 901234 123457  00399", 151, 1, "165be78a5bf0247c"],
  ["ean8", "7351353", "7351 3537", 67, 1, "078a51e543cd60d3"],
  ["ean8", "96385074", "9638 5074", 67, 1, "8feb2f0e251b23a2"],
  ["upca", "03600029145", "0 36000 29145 2", 95, 1, "539999ba33da092d"],
  ["upca", "036000291452+34", "0 36000 29145 2  34", 124, 1, "2b5a2a1dc182e59e"],
  ["upce", "123456", "0 123456 5", 51, 1, "2a5f603a9066d5b4"],
  ["upce", "1123450", "1 123450 2", 51, 1, "d4c54459f6dc8e13"],
  ["upce", "123456+51995", "0 123456 5  51995", 107, 1, "e501e715788f047b"],
  ["isbn", "978-0-201-37962-4", "ISBN 978-0-201-37962-4", 95, 1, "98e380a217f4e922"],
  ["isbn", "0-306-40615-2", "ISBN 978-0-306-40615-7", 95, 1, "d6d20f7aaba58c5c"],
  ["isbn", "080442957X", "ISBN 9780804429573", 95, 1, "f146aac767cc01c5"],
  ["isbn", "0306406152+51995", "ISBN 9780306406157  51995", 151, 1, "7f0355a4e7886f2c"],
  ["itf", "12345678", null, 81, 1, "066d41f4b440ea6f"],
  ["itf", "0011223344", null, 99, 1, "234f33958260dad3"],
  ["itf14", "1540014128876", "1 54 00141 28876 3", 135, 1, "0ce495ce40c62d1e"],
  ["codabar", "40156", "A40156A", 87, 1, "1338bfddbfd06220"],
  ["codabar", "C12-34$5:6/7.8+9D", null, 215, 1, "aa4f6ff5616256d1"],
  ["msi", "1234567", "12345674", 103, 1, "468d74420274dbe3"],
  ["msi", "80523", "805234", 79, 1, "832881e61eed31fb"],
  ["msi", "0123456789", "01234567897", 139, 1, "93cb00e7c4adf630"],
  ["pharmacode", "7", null, 7, 1, "ecbddeeab2e0b6f4"],
  ["pharmacode", "1234", null, 38, 1, "a7ea177d08b91ab0"],
  ["pharmacode", "131070", null, 78, 1, "8c2dcb4719b71f8f"],
  ["pharmacode", "117480", null, 64, 1, "04d72cf7b68da51f"],
  ["datamatrix", "Hello, world", null, 16, 16, "3f85d1b0e4a2ac0d"],
  ["datamatrix", "1", null, 10, 10, "8349902ce4c52d74"],
  ["datamatrix", "aB3$x9!~ q{Z}|\\^", null, 18, 18, "70a0af9c16628c04"],
  ["datamatrix", "12345678901234567890", null, 16, 16, "5eec6ad6529d9761"],
  ["datamatrix", " two\r\nlines ", null, 16, 16, "e87e59f9f23cb859"],
  ["datamatrix", LINK, null, 24, 24, "d5f88d00b3dcbb87"],
  ["datamatrix", ACCENTS, null, 26, 26, "5e7384dbf8ae0ecb"],
  ["datamatrix", LONG, null, 72, 72, "352b8a4fc6178b4a"],
  ["datamatrixrect", "Hello, world", null, 26, 12, "8a7f360cfb2b1d7e"],
  ["datamatrixrect", "1", null, 18, 8, "67e0cd9b615f9665"],
  ["datamatrixrect", "aB3$x9!~ q{Z}|\\^", null, 26, 12, "95a3542d415daf30"],
  ["datamatrixrect", "12345678901234567890", null, 32, 8, "b8408fb92be511b8"],
  ["datamatrixrect", " two\r\nlines ", null, 26, 12, "fa7a3793ba702e72"],
  ["datamatrixrect", "Ő", null, 32, 8, "86e2d3e02b271791"],
  ["pdf417", "Hello, world", null, 103, 8, "9efb1ee92fa164fa"],
  ["pdf417", "1", null, 103, 6, "d5b42bc0683f4502"],
  ["pdf417", "aB3$x9!~ q{Z}|\\^", null, 103, 12, "e6fe50793e7d1925"],
  ["pdf417", "12345678901234567890", null, 103, 9, "aa143fb1295253c7"],
  ["pdf417", " two\r\nlines ", null, 103, 9, "3984a441f1cdfb72"],
  ["pdf417", LINK, null, 103, 16, "8fa48d9c3910d98d"],
  ["pdf417", ACCENTS, null, 103, 21, "b0403a00ad9b7b5e"],
  ["pdf417", LONG, null, 188, 41, "28ae3e640d3dafcc"],
  ["azteccode", "Hello, world", null, 15, 15, "22da879149df074b"],
  ["azteccode", "1", null, 15, 15, "05007da3b3c47601"],
  ["azteccode", "aB3$x9!~ q{Z}|\\^", null, 19, 19, "61c3b484724f31df"],
  ["azteccode", "12345678901234567890", null, 19, 19, "6eee51951a4c7f44"],
  ["azteccode", " two\r\nlines ", null, 19, 19, "6ea456469dc25c0d"],
  ["azteccode", LINK, null, 23, 23, "dacff488eadd29a8"],
  ["azteccode", ACCENTS, null, 27, 27, "8710a2afa8a04e9b"],
  ["azteccode", LONG, null, 61, 61, "f139fbeae6b7525b"],
  ["pdf417", LINK, null, 86, 32, "48e054d092533be0", { columns: 1 }],
  ["pdf417", LINK, null, 154, 7, "7d2444c7895a73b6", { columns: 5 }],
];

test("every kind draws what a scanner read back", () => {
  for (const [kind, text, label, width, height, hash, options] of READ) {
    const code = codes.barcode(kind, text, options), m = code.matrix ?? { dots: code.bars, width: code.bars.length, height: 1 };
    const what = `${kind} ${text.slice(0, 40)}`;
    assert.deepEqual([m.width, m.height, digest(m.dots)], [width, height, hash], what);
    assert.equal(m.dots.length, width * height, what);
    assert.equal(code.label, label ?? text, what);
  }
  assert.deepEqual(new Set(READ.map(([kind]) => kind)), new Set(codes.kinds.map(({ kind }) => kind)));
});

test("the list of kinds has everything the page needs, and every example works", () => {
  assert.equal(new Set(codes.kinds.map(({ kind }) => kind)).size, 18);
  for (const { kind, name, hint, dimension, example, group } of codes.kinds) {
    assert.ok(name && hint && group, kind);
    const code = codes.barcode(kind, example);
    assert.equal(typeof code.label, "string");
    if (dimension === 1) {
      assert.ok(code.bars.every((v) => v === 0 || v === 1) && code.bars[0] && code.bars.at(-1), `${kind} starts and ends with a bar`);
      assert.ok(code.quiet >= 6 && !code.matrix, kind);
      assert.ok(code.bars.length + 2 * code.quiet <= 192, `${kind} has 2 dots a module on 48 mm paper`);
    } else {
      assert.ok(code.matrix.dots instanceof Uint8Array && !code.bars && code.quiet === 2, kind);
      assert.equal(code.rowHeight, kind === "pdf417" ? 3 : 1);
      assert.ok(code.matrix.width + 4 <= 192, kind);
    }
  }
});

test("check digits are worked out, or checked with the right one in the message", () => {
  const label = (kind, text) => codes.barcode(kind, text).label;
  assert.equal(label("itf14", "15400141288763"), label("itf14", "1540014128876"));
  assert.throws(() => codes.barcode("itf14", "15400141288760"), /last digit should be 3/);
  assert.throws(() => codes.barcode("isbn", "0-306-40615-3"), /last character should be 2/);
  assert.throws(() => codes.barcode("isbn", "0804429579"), /last character should be X/);
  assert.throws(() => codes.barcode("isbn", "9780201379625"), /last digit should be 4/);
  assert.equal(label("isbn", "ISBN 0-306-40615"), "ISBN 978-0-306-40615-7");
  assert.equal(label("isbn", "080442957x"), "ISBN 9780804429573");
  assert.equal(label("isbn", "978-0-201-37962"), "ISBN 978-0-201-37962-4");
  assert.equal(label("isbn", "978 0 201 37962 4"), "ISBN 9780201379624");
  assert.equal(label("codabar", "a40156b"), "A40156B");
});

test("wrong input gets one clear sentence or two, never a broken code", () => {
  const wrong = [
    ["code39", "Part", /no small letters/], ["code39", "A#", /Code 128/], ["code39check", "é", /Code 39 takes/], ["code93", "café", /without accents/],
    ["ean13", "4006381333931+123", /2 or 5 digits/], ["ean13", "+12", /Type the number/], ["isbn", "1234", /An ISBN has/], ["isbn", "1234567890123", /978 or 979/],
    ["itf", "123", /even number/], ["itf", "12a4", /numbers only/], ["itf14", "123", /14 digits, or 13/], ["codabar", "12E4", /Codabar takes/], ["codabar", "AB", /Codabar takes/],
    ["msi", "12x", /numbers only/], ["pharmacode", "2", /3 to 131070/], ["pharmacode", "131071", /3 to 131070/],
    ["datamatrix", "é".repeat(1000), /too long/], ["datamatrixrect", "x".repeat(99), /square one/], ["pdf417", "Ab1".repeat(700), /too long/], ["azteccode", "é".repeat(1000), /too long/],
    ["toString", "x", /isn’t available/],
  ];
  for (const [kind, text, message] of wrong) assert.throws(() => codes.barcode(kind, text), (e) => e.constructor === Error && message.test(e.message), `${kind} ${text.slice(0, 20)}`);
  for (const { kind } of codes.kinds) assert.throws(() => codes.barcode(kind, " "), /^Error: Type the /, kind);
  // Phones often take Code 39 for its extended form, where a sign and a capital are one symbol.
  assert.match(codes.barcode("code39", "N/A").note, /Code 128/);
  assert.equal(codes.barcode("code39", "A-1.$/+% Z").note, undefined);
});

test("PDF417 stays narrow enough for 2 dots a module, and takes a number of columns", () => {
  for (const length of [1, 20, 60, 200, 500]) assert.ok(codes.barcode("pdf417", "Ab1 ".repeat(length / 4 + 1)).matrix.width <= 188);
  for (const columns of [1, 3, 10]) assert.equal(codes.barcode("pdf417", LINK, { columns }).matrix.width, columns * 17 + 69);
});

test("long texts don't keep the page waiting", () => {
  const long = Array.from({ length: 1500 }, (_, i) => String.fromCharCode(32 + ((i * i * 31 + i * 17) % 95))).join("");
  const start = performance.now();
  for (const kind of ["datamatrix", "azteccode"]) assert.ok(codes.barcode(kind, long).matrix.width <= 151);
  assert.ok(performance.now() - start < 5000);
});

test("QR codes in all four levels hold what the standard says", () => {
  // Bytes in versions 1 to 3 and 40. A scanner read all 160 combinations of version and level.
  for (const [level, ...most] of [["L", 17, 32, 53, 2953], ["M", 14, 26, 42, 2331], ["Q", 11, 20, 32, 1663], ["H", 7, 14, 24, 1273]]) {
    assert.deepEqual(most.map((n) => codes.qr("x".repeat(n), { level }).version), [1, 2, 3, 40]);
    assert.throws(() => codes.qr("x".repeat(most[3] + 1), { level }), /too long/);
  }
  assert.deepEqual(["L", "M", "Q", "H"].map((level) => digest(codes.qr(LINK, { level }).dots)), ["1d08ed19a7439c0c", "b8b1f622fb05b69b", "fe18449886751e9e", "7cabf10c2deec042"]);
});

test("the code makers have no way to send anything or run text as code", () => {
  for (const file of ["codes.js", "codes2d.js"]) {
    const source = readFileSync(new URL(`../site/${file}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/\beval\b|\bFunction\b|\bimport\b|\bfetch\b|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\bnavigator\b|\bdocument\b|\bwindow\.|[sS]torage|indexedDB|innerHTML|https?:/.test(source), file);
  }
});
