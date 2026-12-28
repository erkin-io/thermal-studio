// QR codes, barcodes, dots and the moving paper. The editor is in studio.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import "./load.mjs";

const { codes, raster } = globalThis.WebThermalPrint;
const digest = (values) => createHash("sha256").update(Uint8Array.from(values)).digest("hex").slice(0, 16);
const bin = (n, width) => n.toString(2).padStart(width, "0");

test("QR check bytes, format and version marks match published examples", () => {
  // "HELLO WORLD" as version 1-M, from the worked example at thonky.com
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual([...codes.checkBytes(Uint8Array.from(data), 10)], [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  // ISO/IEC 18004, tables C.1 and D.1
  assert.equal(bin(codes.formatBits("L", 0), 15), "111011111000100");
  assert.equal(bin(codes.formatBits("M", 0), 15), "101010000010010");
  assert.equal(bin(codes.formatBits("M", 5), 15), "100000011001110");
  assert.equal(bin(codes.versionBits(7), 18), "000111110010010100");
  assert.equal(bin(codes.versionBits(40), 18), "101000110001101001");
  // Table 1: bytes held by versions 1, 2, 7, 14, 21, 32 and 40
  assert.deepEqual([1, 2, 7, 14, 21, 32, 40].map(codes.capacity), [26, 44, 196, 581, 1156, 2465, 3706]);
});

test("QR codes grow with the text and stay as they were when a scanner read them", () => {
  const code = codes.qr("https://gnzlt.com/WebThermalPrint/");
  assert.deepEqual([code.version, code.width, code.height], [3, 29, 29]);
  assert.equal(digest(code.dots), "2bfbe8da1e2742be");
  assert.equal(digest(codes.qr("¡Hola! Ñandú ☕").dots), "1e22f7370c3ce02e");
  // The most a version holds, and one byte more.
  assert.equal(codes.qr("x".repeat(14)).version, 1);
  assert.equal(codes.qr("x".repeat(15)).version, 2);
  assert.equal(codes.qr("x".repeat(2331)).version, 40);
  assert.throws(() => codes.qr("x".repeat(2332)), /too long/);
  assert.throws(() => codes.qr(""), /Type the text/);
});

test("every Code 128 symbol is different and 11 modules wide", () => {
  assert.equal(new Set(codes.CODE128).size, 107);
  codes.CODE128.forEach((widths, i) => assert.equal([...widths].reduce((n, w) => n + +w, 0), i === 106 ? 13 : 11));
});

test("barcodes work out or check their last digit", () => {
  const label = (kind, text) => codes.barcode(kind, text).label.replaceAll(" ", "");
  assert.equal(label("ean13", "400638133393"), "4006381333931");
  assert.equal(label("ean13", "978-0-201-37962-4"), "9780201379624");
  assert.equal(label("ean8", "7351353"), "73513537");
  assert.equal(label("upca", "03600029145"), "036000291452");
  assert.equal(label("upce", "123456"), "01234565"); // short for 0 12345 00006 5
  assert.deepEqual(["ean13", "upca", "ean8", "upce"].map((kind, i) => codes.barcode(kind, ["400638133393", "03600029145", "7351353", "123456"][i]).bars.length), [95, 95, 67, 51]);
  assert.throws(() => codes.barcode("ean13", "4006381333932"), /last digit should be 1/);
  assert.throws(() => codes.barcode("ean13", "12345"), /13 digits, or 12/);
  assert.throws(() => codes.barcode("upce", "2234565"), /starts with 0 or 1/);
  assert.throws(() => codes.barcode("code128", "café"), /without accents/);
  // As read by a scanner. Pairs of digits share a symbol, so numbers are shorter than letters.
  assert.equal(digest(codes.barcode("code128", "ABC-123").bars), "ded59ee91856f62b");
  assert.equal(digest(codes.barcode("ean13", "4006381333931").bars), "08bae0cce725409c");
  assert.ok(codes.barcode("code128", "12345678").bars.length < codes.barcode("code128", "ABCDEFGH").bars.length);
});

test("enlarge and compose keep dots whole and cut what falls outside", () => {
  const image = { dots: Uint8Array.from([1, 0, 0, 1]), width: 2, height: 2 };
  const big = raster.enlarge(image, 2, 3);
  assert.deepEqual([big.width, big.height, [...big.dots].join("")], [4, 6, "110011001100001100110011"]);
  assert.deepEqual([...raster.compose(3, 2, [{ image, x: 2, y: -1 }, { image, x: -1, y: 1 }]).dots], [0, 0, 0, 0, 0, 0]);
  assert.deepEqual([...raster.compose(3, 2, [{ image, x: 1, y: 0 }]).dots], [0, 1, 0, 0, 0, 1]);
});

test("the crisp and even dot styles match TiMini-Print's dots", () => {
  const width = 61, height = 47;
  const gray = Float32Array.from({ length: width * height }, (_, i) => {
    const x = i % width, y = (i - x) / width;
    return (x * 4 + y * 3 + ((x * y) % 29)) % 256;
  });
  // From Ditherer(ATKINSON) and Ditherer(BAYER_8) at commit 361af97
  assert.equal(digest(raster.atkinson(gray, width, height)), "1a764d5dff0574e3");
  assert.equal(digest(raster.ordered(gray, width, height)), "2afdbe3237039026");
  for (const style of [raster.dither, raster.atkinson, raster.ordered]) {
    assert.ok(style(new Float32Array(64).fill(255), 8, 8).every((dot) => dot === 0), "white stays clean");
    assert.ok(style(new Float32Array(64), 8, 8).every((dot) => dot === 1), "black stays solid");
  }
});

test("trimming finds the part of a picture that isn't white", () => {
  const gray = new Float32Array(10 * 8).fill(250);
  assert.equal(raster.contentBox(gray, 10, 8), null);
  gray[2 * 10 + 3] = 0;
  gray[5 * 10 + 7] = 200;
  assert.deepEqual(raster.contentBox(gray, 10, 8), { x: 3, y: 2, width: 5, height: 4 });
});

test("the paper in the preview comes out at the printer's speed, and never gets ahead of it", () => {
  const { advance } = globalThis.WebThermalPrint.feed;
  const run = (options, seconds) => { let at = 0; for (let t = 0; t < seconds; t += 1 / 60) { const next = advance(at, options, 1 / 60); assert.ok(next >= at); at = next; } return at; };
  const about = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} should be about ${b}`);
  about(run({ limit: 1, speed: 0.1, height: 400 }, 5), 0.5);
  about(run({ limit: 0.3, speed: 0.1, height: 400 }, 20), 0.3); // the printer has stopped taking data
  assert.ok(run({ limit: 0.3, speed: 5, height: 400 }, 20) <= 0.3);
  assert.equal(run({ limit: 1, speed: 2, height: 4000 }, 5), 1, "it gets all the way out");
  assert.equal(advance(0.6, { limit: 0.4, speed: 1, height: 400 }, 0.1), 0.6, "paper doesn't go back in");
});
