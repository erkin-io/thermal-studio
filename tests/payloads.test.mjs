// What the QR codes say, against published examples and small readers written from the formats' own rules.
import test from "node:test";
import assert from "node:assert/strict";
await import(new URL("../site/payloads.js", import.meta.url));

const { payloads } = globalThis.WebThermalPrint;
const { build, summary } = payloads;
const throws = (kind, data, message) => assert.throws(() => build(kind, data), (error) => error instanceof Error && message.test(error.message), JSON.stringify(data));
const crlf = (...list) => list.join("\r\n");

// Splits WIFI: the way ZXing and Android do: at every ; without a backslash, then the backslashes go.
function readWifi(text) {
  assert.match(text, /^WIFI:.*;;$/s);
  const parts = text.slice(5).match(/(?:\\.|[^;\\])+/gs);
  return Object.fromEntries(parts.map((p) => [p.slice(0, p.indexOf(":")), p.slice(p.indexOf(":") + 1).replace(/\\(.)/gs, "$1")]));
}

// One value out of a vCard or calendar, unescaped into its parts.
function readCard(text, name) {
  const line = text.split("\r\n").find((l) => l.startsWith(`${name}:`) || l.startsWith(`${name};`));
  return line?.slice(line.indexOf(":") + 1).match(/(?:\\.|[^;\\])*(?:;|$)/g).slice(0, -1).map((p) => p.replace(/;$/, "").replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c)));
}

test("every kind describes a form the page can make by itself", () => {
  const types = ["text", "textarea", "password", "select", "checkbox", "date", "datetime", "number", "email", "tel", "url"];
  assert.deepEqual(payloads.kinds.map((k) => k.kind), ["text", "link", "wifi", "contact", "email", "phone", "sms", "whatsapp", "location", "event", "sepa", "otp", "crypto"]);
  for (const kind of payloads.kinds) {
    const keys = kind.fields.map((f) => f.key);
    assert.equal(new Set(keys).size, keys.length, kind.kind);
    for (const f of kind.fields) {
      assert.ok(types.includes(f.type) && f.label, `${kind.kind}.${f.key}`);
      assert.equal(f.type === "select", Boolean(f.options));
      assert.equal(f.type === "password", Boolean(f.secret));
      if (f.options) assert.ok(f.options.some(([v]) => v === f.default));
      if (f.showIf) assert.ok(keys.includes(f.showIf.key) && f.showIf.values.length);
    }
    // An empty form is never an error and never makes a code.
    for (const data of [undefined, {}, payloads.defaults(kind.kind)]) {
      assert.equal(build(kind.kind, data), "", kind.kind);
      assert.equal(typeof summary(kind.kind, data), "string");
    }
  }
  assert.doesNotThrow(() => structuredClone(payloads.kinds), "plain data");
  assert.throws(() => build("nope", {}), /doesn’t know/);
});

test("text is kept exactly as typed", () => {
  assert.equal(build("text", { text: "  Árvíztűrő tükörfúrógép 🔑\n line 2 " }), "  Árvíztűrő tükörfúrógép 🔑\n line 2 ");
  assert.equal(build("text", { text: " \n " }), "");
  assert.equal(build("text", { text: "a\ud800b" }), "a\ufffdb");
});

test("a link gets https:// only when it has no scheme", () => {
  const cases = {
    "example.com": "https://example.com", " example.com/a?b=c#d ": "https://example.com/a?b=c#d", "http://nas/": "http://nas/",
    "HTTPS://Example.com": "HTTPS://Example.com", "nas:5000": "https://nas:5000", "192.168.1.1:8080/x": "https://192.168.1.1:8080/x",
    "//example.com": "https://example.com", localhost: "https://localhost", "tel:112": "tel:112", "mailto:a@b.co": "mailto:a@b.co",
    "https://en.wikipedia.org/wiki/Á b": "https://en.wikipedia.org/wiki/%C3%81%20b", "münchen.de": "https://xn--mnchen-3ya.de/",
  };
  for (const [url, expected] of Object.entries(cases)) assert.equal(build("link", { url }), expected, url);
  throws("link", { url: "hello" }, /web address/);
  throws("link", { url: "me@example.com" }, /Choose Email/);
  throws("link", { url: "javascript:alert(1)" }, /Phones don’t open/);
  throws("link", { url: "https://exa mple.com" }, /mistake/);
});

test("Wi-Fi matches ZXing's examples", () => {
  assert.equal(build("wifi", { ssid: "mynetwork", password: "mypassword" }), "WIFI:T:WPA;S:mynetwork;P:mypassword;;");
  assert.equal(build("wifi", { ssid: String.raw`"foo;bar\baz"`, security: "nopass" }), String.raw`WIFI:T:nopass;S:\"foo\;bar\\baz\";;`);
  assert.equal(build("wifi", { ssid: "x", security: "sae", password: "12345678", hidden: true }), "WIFI:T:WPA;R:1;S:x;P:12345678;H:true;;");
  assert.equal(build("wifi", { ssid: "x", security: "wep", password: "abcde" }), "WIFI:T:WEP;S:x;P:abcde;;");
});

test("Wi-Fi names and passwords come back whole", () => {
  const nasty = [String.raw`\;,":`, String.raw`ends in \\`, ";;P:x;;", "100%3B+&=#", "  spaces  ", "naïve 密码 🔑", "'`$<>|", '"quoted!"'];
  for (const ssid of nasty) for (const password of nasty.map((p) => `${p}12345678`)) {
    const read = readWifi(build("wifi", { ssid, password }));
    assert.equal(read.S, ssid);
    assert.equal(read.P, password);
  }
  assert.equal(readWifi(build("wifi", { ssid: "CAFE", password: "0123456789" })).S, "CAFE", "names that look hexadecimal aren't quoted");
});

test("Wi-Fi checks lengths, and never repeats the password", () => {
  const ok = (password, security = "wpa") => assert.ok(build("wifi", { ssid: "n", security, password }));
  ok("a".repeat(63)); ok("a".repeat(64)); ok("0123456789", "wep");
  throws("wifi", { ssid: "n", password: "seven77" }, /^(?!.*seven77).*at least 8/);
  throws("wifi", { ssid: "n", password: "z".repeat(64) }, /at most 63/);
  throws("wifi", { ssid: "n", password: "abc", security: "wep" }, /WEP/);
  throws("wifi", { ssid: "é".repeat(17), password: "12345678" }, /too long/);
  throws("wifi", { ssid: "n", password: "1234\n5678" }, /line breaks/);
  throws("wifi", { ssid: "n", password: "12345678", security: "wpa9" }, /Security/);
  assert.equal(build("wifi", { ssid: "n" }), "", "still waiting for the password");
  assert.equal(build("wifi", { ssid: "n", security: "nopass", password: "left over" }), "WIFI:T:nopass;S:n;;");
});

test("a contact is a vCard 3.0", () => {
  // ZXing's example, without the parts of it that aren't in the form.
  assert.equal(build("contact", { first: "Sean", last: "Owen", title: "Software Engineer", email: "srowen@google.com", web: "https://example.com" }), crlf(
    "BEGIN:VCARD", "VERSION:3.0", "N:Owen;Sean;;;", "FN:Sean Owen", "TITLE:Software Engineer", "EMAIL:srowen@google.com", "URL:https://example.com", "END:VCARD"));
  const text = build("contact", {
    prefix: "Dr", first: "Zoë", middle: "Q", last: "Smith; Jones", suffix: "Jr", org: String.raw`A, B; C\D`, mobile: "+44 (0)7700 900-123", work: "020 7946 0018", home: "112",
    street: "1, High St", city: "Köln", postcode: "50667", country: "Germany", birthday: "1980-02-29", note: "One\r\nTwo: \\n", web: "example.com",
  });
  assert.deepEqual(readCard(text, "N"), ["Smith; Jones", "Zoë", "Q", "Dr", "Jr"]);
  assert.deepEqual(readCard(text, "FN"), ["Dr Zoë Q Smith; Jones Jr"]);
  assert.deepEqual(readCard(text, "ORG"), [String.raw`A, B; C\D`]);
  assert.deepEqual(readCard(text, "ADR"), ["", "", "1, High St", "Köln", "", "50667", "Germany"]);
  assert.deepEqual(readCard(text, "NOTE"), ["One\nTwo: \\n"]);
  for (const line of ["TEL;TYPE=CELL:+447700900123", "TEL;TYPE=WORK:02079460018", "TEL;TYPE=HOME:112", "BDAY:1980-02-29", "URL:https://example.com"]) assert.ok(text.split("\r\n").includes(line), line);
  assert.match(build("contact", { org: "Only Ltd" }), /\r\nN:;;;;\r\nFN:Only Ltd\r\nORG:Only Ltd\r\n/);
  assert.equal(build("contact", { mobile: "112" }), "", "no name yet");
  throws("contact", { first: "A", birthday: "1981-02-29" }, /birthday isn’t a real date/);
  throws("contact", { first: "A", work: "call me" }, /work number/);
  throws("contact", { first: "A", email: "a@b" }, /email/);
  assert.doesNotMatch(build("contact", { first: "A\r\nTEL:1" }), /\r\nTEL/, "a pasted line break can't add a line");
});

test("email follows RFC 6068", () => {
  assert.equal(build("email", { to: "someone@yoursite.com", subject: "Mail from Our Site" }), "mailto:someone@yoursite.com?subject=Mail%20from%20Our%20Site");
  assert.equal(build("email", { to: "infobot@example.com", body: "send current-issue\nsend index" }), "mailto:infobot@example.com?body=send%20current-issue%0D%0Asend%20index");
  assert.equal(build("email", { to: "gorby%kremvax@example.com" }), "mailto:gorby%25kremvax@example.com");
  assert.equal(build("email", { to: "Mike&family@example.org" }), "mailto:Mike%26family@example.org");
  assert.equal(build("email", { to: "user@example.org", subject: "café" }), "mailto:user@example.org?subject=caf%C3%A9");
  assert.equal(build("email", { to: "a+b@example.org", subject: "1+1=2 & more?" }), "mailto:a%2Bb@example.org?subject=1%2B1%3D2%20%26%20more%3F");
  throws("email", { to: "someone" }, /name@example\.com/);
});

test("calls, messages and WhatsApp", () => {
  assert.equal(build("phone", { number: "+1 (212) 555-1212" }), "tel:+12125551212");
  assert.equal(build("phone", { number: "+44 (0)20 7946 0018" }), "tel:+442079460018");
  assert.equal(build("phone", { number: "*100#" }), "tel:*100%23");
  assert.equal(build("sms", { number: "+18005551212" }), "sms:+18005551212");
  assert.equal(build("sms", { number: "+1 800 555 1212", message: "See you: 5+5 % é\nBye" }), "SMSTO:+18005551212:See you: 5+5 % é\nBye");
  assert.equal(build("whatsapp", { number: "+1 (555) 123-4567" }), "https://wa.me/15551234567");
  assert.equal(build("whatsapp", { number: "0044 7700 900123", message: "Olá! 1+1 & mais" }), "https://wa.me/447700900123?text=Ol%C3%A1!%201%2B1%20%26%20mais");
  throws("whatsapp", { number: "07700 900123" }, /country code/);
  throws("phone", { number: "12a4" }, /digits/);
  throws("phone", { number: "12+34" }, /digits/);
});

test("a location can be typed or pasted", () => {
  const at = (lat, lon) => build("location", { lat, lon });
  assert.equal(at("48.2010", "16.3695"), "geo:48.201,16.3695");
  for (const text of ["48.21, 16.36", "48.21,16.36", "48.21 , 16.36", "48.21 16.36", "48,21 16,36", "48,21; 16,36", "48,21, 16,36", "48.21° N, 16.36° E", "48.21 N 16.36 E", "geo:48.21,16.36,183", "geo:48.21,16.36;u=35", "https://www.google.com/maps/@48.21,16.36,17z", "https://maps.google.com/?q=48.21,16.36"]) {
    assert.equal(at(text), "geo:48.21,16.36", text);
  }
  assert.equal(at("33.86 S, 151.21 E"), "geo:-33.86,151.21");
  assert.equal(at("geo:0,-0"), "geo:0,0");
  assert.equal(at("90", "-22.43"), "geo:90,0", "RFC 5870: the poles have longitude 0");
  assert.equal(at("0.00000001", "-180"), "geo:0,-180");
  for (const half of ["48", "48.21", "48,21", "48.21,"]) assert.equal(at(half), "", half);
  throws("location", { lat: "94", lon: "0" }, /latitude must be between/);
  throws("location", { lat: "0, 180.5" }, /longitude must be between/);
  throws("location", { lat: "16 E, 48 N" }, /latitude should be/);
  throws("location", { lat: "here", lon: "there" }, /number/);
  throws("location", { lat: "https://maps.app.goo.gl/abc" }, /no coordinates/);
});

test("an event keeps its clock time, and all-day events end on the next day", () => {
  assert.equal(build("event", { title: "Dinner, 7; late", start: "2027-02-28T23:30", location: "Café", notes: "a\nb" }), crlf(
    "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", String.raw`SUMMARY:Dinner\, 7\; late`, "DTSTART:20270228T233000", "DTEND:20270301T003000",
    "LOCATION:Café", String.raw`DESCRIPTION:a\nb`, "END:VEVENT", "END:VCALENDAR"));
  // RFC 5545's example: 28 June to 8 July 2007.
  const festival = build("event", { title: "Festival", allDay: true, startDay: "2007-06-28", endDay: "2007-07-08", start: "left over" });
  assert.match(festival, /\r\nDTSTART;VALUE=DATE:20070628\r\nDTEND;VALUE=DATE:20070709\r\n/);
  assert.match(build("event", { title: "New Year's Eve", allDay: "true", startDay: "2027-12-31" }), /DTEND;VALUE=DATE:20280101/);
  assert.equal(build("event", { title: "x" }), "");
  assert.equal(build("event", { title: "x", allDay: true, start: "2027-01-01T10:00" }), "");
  throws("event", { title: "x", start: "2027-02-30T10:00" }, /start isn’t a real date/);
  throws("event", { title: "x", start: "2027-02-20T10:00", end: "2027-02-20T09:59" }, /end is before/);
  throws("event", { title: "x", allDay: true, startDay: "2027-02-20", endDay: "2027-02-19" }, /last day is before/);
});

test("an online event is converted to UTC, summer time included", () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = "Europe/Berlin";
    const at = (start, end) => build("event", { title: "x", online: true, start, end });
    assert.match(at("2027-01-15T18:00"), /DTSTART:20270115T170000Z\r\nDTEND:20270115T180000Z/);
    assert.match(at("2027-07-15T18:00", "2027-07-15T19:30"), /DTSTART:20270715T160000Z\r\nDTEND:20270715T173000Z/);
    assert.match(build("event", { title: "x", start: "2027-07-15T18:00" }), /DTSTART:20270715T180000\r\n/);
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  }
});

test("a SEPA payment matches the examples in EPC069-12, with two decimals", () => {
  const first = build("sepa", { version: "001", bic: "BHBLDEHHXXX", name: "Franz Mustermänn", iban: "DE71 1102 2033 0123 4567 89", amount: "12.3", purpose: "gdds", reference: "RF18 5390 0754 7034" });
  assert.equal(first, "BCD\n001\n1\nSCT\nBHBLDEHHXXX\nFranz Mustermänn\nDE71110220330123456789\nEUR12.30\nGDDS\nRF18539007547034");
  // The document counts 96 bytes for EUR12.3.
  assert.equal(new TextEncoder().encode(first.replace("12.30", "12.3")).length, 96);
  // It uses ISO 8859-1 (2) here, and this is UTF-8 (1).
  assert.equal(build("sepa", { name: "François D'Alsace S.A.", iban: "FR1420041010050500013M02606", amount: "12,30", message: "Client:Marie Louise La Lune" }),
    "BCD\n002\n1\nSCT\n\nFrançois D'Alsace S.A.\nFR1420041010050500013M02606\nEUR12.30\n\n\nClient:Marie Louise La Lune");
  assert.equal(build("sepa", { name: "Red Cross", iban: "BE72000000001616" }), "BCD\n002\n1\nSCT\n\nRed Cross\nBE72000000001616");
  assert.equal(payloads.kinds.find((k) => k.kind === "sepa").level, "M");
});

test("SEPA mistakes are caught", () => {
  const pay = { name: "A", iban: "DE89370400440532013000" };
  throws("sepa", { ...pay, iban: "DE89370400440532013001" }, /typing mistake/);
  throws("sepa", { ...pay, iban: "DE98370400440532013000" }, /typing mistake/);
  throws("sepa", { ...pay, iban: "DE8937040044053201300" }, /22 characters, but this one has 21/);
  throws("sepa", { ...pay, iban: "hello" }, /two letters/);
  throws("sepa", { ...pay, version: "001" }, /BIC/);
  throws("sepa", { ...pay, iban: "GB82 WEST 1234 5698 7654 32" }, /BIC/);
  assert.ok(build("sepa", { ...pay, iban: "GB82 WEST 1234 5698 7654 32", bic: "westgb2l" }));
  throws("sepa", { ...pay, bic: "ABC" }, /BIC/);
  for (const amount of ["1.234", "1,234.56", "-5", "abc", "1e3"]) throws("sepa", { ...pay, amount }, /amount/);
  throws("sepa", { ...pay, amount: "0.00" }, /more than zero/);
  throws("sepa", { ...pay, amount: "1000000000" }, /at most/);
  for (const [amount, text] of [["€ 999999999,99", "EUR999999999.99"], ["0.01", "EUR0.01"], ["007", "EUR7.00"], ["1 234,5", "EUR1234.50"]]) assert.equal(build("sepa", { ...pay, amount }).split("\n")[7], text);
  throws("sepa", { ...pay, reference: "RF19539007547034" }, /RF reference/);
  throws("sepa", { ...pay, reference: "123", message: "hi" }, /either/);
  throws("sepa", { ...pay, message: "x".repeat(141) }, /at most 140/);
  throws("sepa", { ...pay, message: "é".repeat(140), info: "x".repeat(70) }, /too long/);
});

test("one-time codes match the examples in the Key URI wiki", () => {
  assert.equal(build("otp", { issuer: "Example", account: "alice@google.com", secret: "JBSWY3DPEHPK3PXP" }), "otpauth://totp/Example:alice@google.com?secret=JBSWY3DPEHPK3PXP&issuer=Example");
  // The wiki's second example also spells out the usual settings, which apps assume anyway.
  assert.equal(`${build("otp", { issuer: "ACME Co", account: "john.doe@email.com", secret: "hxdm vjec jjws rb3h wizr 4ifu gftm xboz" })}&algorithm=SHA1&digits=6&period=30`,
    "otpauth://totp/ACME%20Co:john.doe@email.com?secret=HXDMVJECJJWSRB3HWIZR4IFUGFTMXBOZ&issuer=ACME%20Co&algorithm=SHA1&digits=6&period=30");
  assert.equal(build("otp", { account: "me & you", secret: "MZXW6===", digits: 8, period: 60, algorithm: "SHA256" }), "otpauth://totp/me%20%26%20you?secret=MZXW6&algorithm=SHA256&digits=8&period=60");
  for (const secret of ["JBSWY3DP1", "JBSWY3DPE", "not base32!"]) throws("otp", { account: "a", secret }, new RegExp(`^(?!.*${secret}).*secret key`));
  throws("otp", { account: "a:b", secret: "MZXW6" }, /colon/);
  throws("otp", { account: "a", secret: "MZXW6", period: "0" }, /5 to 300/);
  assert.equal(build("otp", { account: "a" }), "");
});

test("crypto payments follow BIP 21 and EIP-681", () => {
  const address = "175tWpb8K1S7NmH4Zx6rewF9WQrcZv245W";
  assert.equal(build("crypto", { address }), `bitcoin:${address}`);
  assert.equal(build("crypto", { address, amount: "20.3", label: "Luke-Jr" }), `bitcoin:${address}?amount=20.3&label=Luke-Jr`);
  assert.equal(build("crypto", { address: `bitcoin:${address}`, amount: "50.00", label: "Luke-Jr", message: "Donation for project xyz" }), `bitcoin:${address}?amount=50&label=Luke-Jr&message=Donation%20for%20project%20xyz`);
  const eth = "0xfb6916095ca1df60bb79Ce92ce3ea74c37c5d359";
  assert.equal(build("crypto", { coin: "ethereum", address: eth, amount: "2.014", label: "ignored" }), `ethereum:${eth}?value=2.014e18`);
  assert.equal(build("crypto", { coin: "other", scheme: "Litecoin", address: "LcHKx4Xz8vQ3mXyJ2QpWv5fY9d3kQeZbXx", amount: "0,5" }), "litecoin:LcHKx4Xz8vQ3mXyJ2QpWv5fY9d3kQeZbXx?amount=0.5");
  assert.equal(build("crypto", { coin: "other", address: "LcHKx4Xz8vQ3mXyJ2QpWv5fY9d3kQeZbXx" }), "LcHKx4Xz8vQ3mXyJ2QpWv5fY9d3kQeZbXx");
  throws("crypto", { coin: "ethereum", address: eth.slice(0, -1) }, /0x/);
  throws("crypto", { address: address.replace("5", "0") }, /mistake/);
  throws("crypto", { address, amount: "0.123456789" }, /8 decimals/);
  throws("crypto", { address, amount: "21000001" }, /21 million/);
});

test("bc1 addresses are checked with BIP 350's own examples", () => {
  for (const address of ["BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4", "bc1pw508d6qejxtdg4y5r3zarvary0c5xw7kw508d6qejxtdg4y5r3zarvary0c5xw7kt5nd6y", "BC1SW50QGDZ25J", "bc1zw508d6qejxtdg4y5r3zarvaryvaxxpcs", "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0"]) {
    assert.equal(build("crypto", { address }), `bitcoin:${address}`);
  }
  for (const address of ["bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqh2y7hd", "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kemeawh", "bc1p38j9r5y49hruaue7wxjce0updqjuyyx0kh56v8s25huc6995vvpql3jow4", "BC130XLXVLHEMJA6C4DQV22UAPCTQUPFHLXM9H8Z3K2E72Q4K9HCZ7VQ7ZWS8R", "bc1pw5dgrnzv", "BC1QR508D6QEJXTDG4Y5R3ZARVARYV98GJ9P", "bc1gmk9yu", "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3T4"]) {
    throws("crypto", { address }, /mistake/);
  }
});

test("captions never hold a secret", () => {
  const secret = "S3cretS3cret";
  const cases = [
    ["text", { text: secret }, "Text, 12 characters"],
    ["link", { url: `https://me:${secret}@example.com/${secret}?k=${secret}` }, "example.com"],
    ["wifi", { ssid: "Home", password: secret }, "Home"],
    ["contact", { first: "Ann", last: "Lee" }, "Ann Lee"],
    ["email", { to: "a@b.co", body: secret }, "a@b.co"],
    ["sms", { number: "+44 7700 900", message: secret }, "+44 7700 900"],
    ["location", { lat: "48.21,16.36" }, "48.21, 16.36"],
    ["event", { title: "Dinner", notes: secret }, "Dinner"],
    ["sepa", { name: "Red Cross", iban: "BE72000000001616", amount: "12.50" }, "Red Cross, €12.50"],
    ["otp", { issuer: "Example", account: "alice", secret }, "Example, alice"],
    ["crypto", { address: "175tWpb8K1S7NmH4Zx6rewF9WQrcZv245W" }, "Bitcoin 175tWp…245W"],
  ];
  for (const [kind, data, expected] of cases) {
    assert.equal(summary(kind, data), expected);
    assert.ok(!summary(kind, data).includes(secret));
  }
  assert.equal(summary("wifi", { ssid: "x".repeat(60) }).length, 40);
  assert.equal(summary("location", { lat: "999, 999" }), "Location", "a mistake gives the name of the kind");
});

test("only the fields that matter are shown", () => {
  const keys = (kind, data) => payloads.visible(kind, data).map((f) => f.key);
  assert.deepEqual(keys("wifi", { security: "nopass" }), ["ssid", "security", "hidden"]);
  assert.deepEqual(keys("wifi", {}), ["ssid", "security", "password", "hidden"]);
  assert.ok(keys("event", { allDay: true }).includes("startDay") && !keys("event", { allDay: true }).includes("start"));
});
