// Turns what people fill in (a Wi-Fi network, a contact, a payment...) into the exact text a QR code holds.
// `kinds` also describes the form for each one, so the page doesn't need to know any format.
// No DOM, storage or network, so it also runs in Node. Error messages never repeat what was typed in a secret field.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});

  const bytes = (text) => new TextEncoder().encode(text).length;
  const fail = (message) => { throw new Error(message); };

  // Percent-encoding with %20, not "+": mail and message apps show a plus as a plus.
  const percent = (text) => encodeURIComponent(text);

  // vCard and iCalendar share these rules: \ ; , and line breaks. A colon must not be escaped.
  const escapeCard = (text) => text.replace(/[\\;,]/g, "\\$&").replace(/\r\n|\r|\n/g, "\\n");

  // Both formats ask for CRLF. Long lines aren't folded: that's optional and would only make the code bigger.
  const lines = (list) => list.filter(Boolean).join("\r\n");

  // --- Checks shared by several kinds ---

  // Leaves digits, * and #, with a + only at the start. "+44 (0)20 ..." loses the 0 that isn't dialled from abroad.
  function phone(text, label = "The phone number") {
    let number = text.replace(/^(tel|sms|smsto):/i, "").trim();
    if (/^(\+|00)/.test(number)) number = number.replace(/\(0\)/, "");
    number = number.replace(/[\s().\/\-\u00a0\u2010-\u2015]/g, "");
    if (!/^\+?[0-9*#]{2,20}$/.test(number)) fail(`${label} can only have digits, spaces and a + at the start.`);
    return number;
  }

  function email(text) {
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(text)) fail("That email address isn’t complete. It should look like name@example.com.");
    return text;
  }

  function link(text) {
    let url = text.replace(/^\/\//, "");
    // "nas:5000" is a computer and a port, not a scheme, but "tel:112" is a scheme.
    const port = /^[^\s\/:?#@]+:\d{1,5}(?=[\/?#]|$)/.test(url) && !/^(tel|sms|smsto|fax):/i.test(url);
    if (port || !/^[a-z][a-z0-9+.-]*:/i.test(url)) {
      if (/^[^\s\/:?#]+@[^\s\/]+$/.test(url)) fail("That’s an email address. Choose Email instead.");
      if (!port && !/[.\/]/.test(url) && !/^localhost$/i.test(url)) fail("That isn’t a web address yet. It should look like example.com.");
      url = `https://${url}`;
    }
    if (/^(javascript|data|vbscript):/i.test(url)) fail("Phones don’t open this sort of link. Use one that starts with https://.");
    if (!/^https?:/i.test(url)) return url.replace(/\s/g, percent);
    let parsed;
    try { parsed = new URL(url); } catch { fail("That web address has a mistake in it. It should look like example.com."); }
    // Kept as typed when possible, because the tidied version may be longer. Scanners disagree about accents, so those are encoded.
    return /^[\x21-\x7e]+$/.test(url) ? url : parsed.href;
  }

  // "2027-02-03" or "2027-02-03T14:30" -> milliseconds, counting the clock time as if it were UTC.
  function clock(text, label) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(text);
    if (m) {
      const [year, month, day, hour, minute, second] = m.slice(1).map((v) => Number(v ?? 0));
      const date = new Date(0);
      date.setUTCFullYear(year, month - 1, day);
      date.setUTCHours(hour, minute, second);
      // Date rolls 30 February over to March, so check that it came back unchanged.
      if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day && hour < 24 && minute < 60 && second < 60) return date.getTime();
    }
    return fail(`${label} isn’t a real date.`);
  }
  const compact = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+Z/g, ""); // 20270203T143000

  // Accepts "12,34" as well as "12.34", but not "1.234" for money: it could mean two amounts.
  function decimal(text, places, label) {
    const m = /^(\d+)(?:[.,](\d+))?$/.exec(text.replace(/[\s\u00a0]/g, ""));
    if (!m) fail(`${label} should be a number like 12.34, without thousands separators.`);
    if ((m[2] ?? "").length > places) fail(`${label} can have at most ${places} decimals.`);
    const whole = m[1].replace(/^0+(?=\d)/, "");
    if (!/[1-9]/.test(whole + (m[2] ?? ""))) fail(`${label} must be more than zero.`);
    return { whole, fraction: m[2] ?? "" };
  }
  const plain = ({ whole, fraction }) => { const f = fraction.replace(/0+$/, ""); return f ? `${whole}.${f}` : whole; };

  // ISO 7064 mod 97-10, used by IBANs and RF references: the first four characters go last, and A is 10.
  function mod97(text) {
    let rest = 0;
    for (const c of text.slice(4) + text.slice(0, 4)) rest = Number(`${rest}${parseInt(c, 36)}`) % 97;
    return rest;
  }

  // --- Wi-Fi ---

  // The backslash is what ZXing, Android and iPhones read. The WPA3 specification asks for %3B instead, but Android
  // doesn't decode that, so a password with a % in it would also break. Hence the backslash.
  const escapeWifi = (text) => text.replace(/[\\;,":]/g, "\\$&");

  function wifi({ ssid, security, password, hidden }) {
    if (/[\x00-\x1f\x7f]/.test(ssid + password)) fail("The network name and password can’t have line breaks or tabs.");
    if (bytes(ssid) > 32) fail("The network name is too long. Wi-Fi allows 32 characters, and accents or emoji count as more than one.");
    const hex = /^[0-9a-f]+$/i.test(password);
    if (security === "wpa" || security === "sae") {
      const size = bytes(password);
      if (size < 8) fail("A Wi-Fi password has at least 8 characters.");
      if (size > 63 && !(size === 64 && hex)) fail("A Wi-Fi password has at most 63 characters.");
    }
    if (security === "wep" && !([5, 13, 16, 29].includes(bytes(password)) || (hex && [10, 26, 32, 58].includes(password.length)))) {
      fail("A WEP password has 5 or 13 characters, or 10 or 26 hexadecimal digits.");
    }
    // WPA3 is also T:WPA. T:SAE isn't in the specification and not every phone knows it; R:1 says "WPA3 only", and
    // phones that don't know R skip it.
    const type = { wpa: "T:WPA;", sae: "T:WPA;R:1;", wep: "T:WEP;", nopass: "T:nopass;" }[security];
    // ZXing's old Android app read an unquoted name like CAFE as hexadecimal, and its wiki asks for quotes. Current
    // Android takes the quotes as part of the name, so the network wouldn't be found: names are never quoted.
    return `WIFI:${type}S:${escapeWifi(ssid)};${security === "nopass" ? "" : `P:${escapeWifi(password)};`}${hidden ? "H:true;" : ""};`;
  }

  // --- Contact ---

  const fullName = (d) => [d.prefix, d.first, d.middle, d.last, d.suffix].filter(Boolean).join(" ");

  function contact(d) {
    if (!fullName(d) && !d.org) return "";
    const one = (name, value) => value && `${name}:${escapeCard(value)}`;
    const tel = (type, value, label) => value && `TEL;TYPE=${type}:${phone(value, label)}`;
    const address = [d.street, d.city, d.region, d.postcode, d.country];
    if (d.birthday) clock(d.birthday, "The birthday");
    return lines([
      "BEGIN:VCARD",
      "VERSION:3.0",
      `N:${[d.last, d.first, d.middle, d.prefix, d.suffix].map(escapeCard).join(";")}`,
      one("FN", fullName(d) || d.org),
      one("ORG", d.org),
      one("TITLE", d.title),
      tel("CELL", d.mobile, "The mobile number"),
      tel("WORK", d.work, "The work number"),
      tel("HOME", d.home, "The home number"),
      d.email && `EMAIL:${escapeCard(email(d.email))}`,
      d.email2 && `EMAIL:${escapeCard(email(d.email2))}`,
      d.web && `URL:${link(d.web)}`, // an address, not text, so nothing is escaped
      address.some(Boolean) && `ADR:;;${address.map(escapeCard).join(";")}`, // post box and flat stay empty
      d.birthday && `BDAY:${d.birthday}`,
      one("NOTE", d.note),
      "END:VCARD",
    ]);
  }

  // --- Location ---

  // One coordinate: "-48.21", "48,21", "48.21° N".
  function degrees(text, label, limit, minus) {
    const m = /^([+-]?)(\d{1,3}(?:[.,]\d+)?)\s*°?\s*([NSEW]?)$/i.exec(text.trim());
    const letter = m?.[3].toUpperCase();
    if (!m || (letter && !(limit === 90 ? "NS" : "EW").includes(letter))) fail(`The ${label} should be a number like 48.2010.`);
    const value = Number(m[2].replace(",", ".")) * (m[1] === "-" || letter === minus ? -1 : 1);
    if (Math.abs(value) > limit) fail(`The ${label} must be between -${limit} and ${limit}.`);
    return Number(value.toFixed(6)); // 6 decimals are about 10 cm
  }

  // A pair pasted into the first box: from a map app, a map link, a geo: address or typed.
  function pair(text) {
    const pasted = /[@=\/](-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)/.exec(text);
    if (/^https?:/i.test(text)) return pasted ? pasted.slice(1) : fail("There are no coordinates in that link. Copy the two numbers from the map instead.");
    if (/^geo:/i.test(text)) return text.slice(4).replace(/[;?].*$/, "").split(",").slice(0, 2); // a third number is the height
    const t = text.replace(/\s+,/g, ", ").trim();
    // "48,21" alone is one number with a decimal comma. A comma separates two when a space follows it or there are dots too.
    const parts = t.includes(";") ? t.split(";") : /,\s/.test(t) ? t.split(/,\s+/) : t.includes(".") && t.includes(",") ? t.split(",")
      : /[\d°NS]\s+[-+\d]/i.test(t) ? t.split(/\s+(?=[-+\d])/) : [t];
    return parts.map((p) => p.trim()).filter(Boolean);
  }

  function place({ lat, lon }) {
    let parts = [lat, lon];
    if (!lon) {
      parts = pair(lat);
      if (parts.length < 2) return null; // still typing
      if (parts.length > 2) fail("Give the latitude and the longitude, like 48.2010, 16.3695.");
    }
    const latitude = degrees(parts[0], "latitude", 90, "S");
    const longitude = degrees(parts[1], "longitude", 180, "W");
    // At the poles every longitude is the same place, and RFC 5870 asks for 0.
    return `${latitude},${Math.abs(latitude) === 90 ? 0 : longitude}`;
  }

  // --- Event ---

  const HOUR = 3600e3;

  function event(d) {
    let start, end;
    if (d.allDay) {
      const first = clock(d.startDay, "The first day");
      const last = d.endDay ? clock(d.endDay, "The last day") : first;
      if (last < first) fail("The last day is before the first day.");
      // DTEND is the first day that is no longer part of the event.
      [start, end] = [first, last + 24 * HOUR].map((ms) => `;VALUE=DATE:${compact(ms).slice(0, 8)}`);
    } else {
      const first = clock(d.start, "The start");
      const last = d.end ? clock(d.end, "The end") : null;
      // Normally the time is "floating" (no Z): 18:30 stays 18:30 on every phone, which is right for something that
      // happens in one place, and doesn't depend on this computer's time zone. For online events it's converted to UTC,
      // so each phone shows its own local time. A time zone name would need a whole VTIMEZONE, too big for a small code.
      const zoned = (ms) => new Date(new Date(ms).toISOString().slice(0, 19)).getTime(); // same clock time, here
      const from = d.online ? zoned(first) : first;
      const to = last === null ? from + HOUR : d.online ? zoned(last) : last;
      if (to < from) fail("The end is before the start.");
      [start, end] = [from, to].map((ms) => `:${compact(ms)}${d.online ? "Z" : ""}`);
    }
    // With the VCALENDAR wrapper: ZXing looks for BEGIN:VEVENT anywhere in the text, so it reads both, while strict
    // readers only take a whole calendar. PRODID, UID and DTSTAMP are left out although RFC 5545 wants them. Readers of
    // codes don't use them, they would make the code much denser, and a time stamp would change it on every print.
    return lines([
      "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT",
      `SUMMARY:${escapeCard(d.title)}`,
      `DTSTART${start}`,
      `DTEND${end}`,
      d.location && `LOCATION:${escapeCard(d.location)}`,
      d.notes && `DESCRIPTION:${escapeCard(d.notes)}`,
      "END:VEVENT", "END:VCALENDAR",
    ]);
  }

  // --- SEPA payment, EPC069-12 version 3.0 ---

  // Length of an IBAN per country. The first list is the EEA, where the BIC may be left out.
  const EEA = { AT: 20, BE: 16, BG: 22, HR: 21, CY: 28, CZ: 24, DK: 18, EE: 20, FI: 18, FR: 27, DE: 22, GR: 27, HU: 28, IS: 26, IE: 22, IT: 27, LV: 21, LI: 21, LT: 20, LU: 20, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SK: 24, SI: 19, ES: 24, SE: 24 };
  const OUTSIDE = { AD: 24, AL: 28, CH: 21, GB: 22, GI: 23, MC: 27, MD: 24, ME: 22, MK: 19, RS: 22, SM: 27, VA: 22 };

  function iban(text) {
    const value = text.replace(/^IBAN/i, "").replace(/[\s\u00a0.-]/g, "").toUpperCase();
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(value)) fail("The IBAN should start with two letters and two digits, like DE89 3704 0044 0532 0130 00.");
    const size = { ...EEA, ...OUTSIDE }[value.slice(0, 2)];
    if (size && value.length !== size) fail(`An IBAN from this country has ${size} characters, but this one has ${value.length}.`);
    if (mod97(value) !== 1) fail("The IBAN has a typing mistake. Check every digit.");
    return value;
  }

  function euros(text) {
    const { whole, fraction } = decimal(text.replace(/€|EUR/gi, ""), 2, "The amount");
    if (whole.length > 9) fail("The amount can be at most 999999999.99.");
    return `${whole}.${fraction.padEnd(2, "0")}`;
  }

  function sepa(d) {
    const account = iban(d.iban);
    const bic = d.bic.replace(/\s/g, "").toUpperCase();
    if (bic && !/^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic)) fail("The BIC should have 8 or 11 letters and digits.");
    if (!bic && d.version === "001") fail("The older version of this code also needs the BIC.");
    if (!bic && !EEA[account.slice(0, 2)]) fail("Payments to this country also need the BIC.");
    const amount = d.amount && `EUR${euros(d.amount)}`;
    const purpose = d.purpose.toUpperCase();
    if (purpose && !/^[A-Z0-9]{1,4}$/.test(purpose)) fail("The purpose is a code of up to 4 letters, like GDDS.");
    let reference = d.reference;
    if (/^RF\d\d/i.test(reference)) {
      reference = reference.replace(/\s/g, "").toUpperCase();
      if (!/^RF\d\d[A-Z0-9]{1,21}$/.test(reference) || mod97(reference) !== 1) fail("The RF reference has a typing mistake. Check every digit.");
    }
    if (reference && d.message) fail("Fill in either the reference or the message. A payment can’t have both.");
    const text = ["BCD", d.version, "1", "SCT", bic, d.name, account, amount, purpose, reference, d.message, d.info]
      .join("\n").replace(/\n+$/, ""); // nothing may follow the last filled-in line. 1 is UTF-8
    if (bytes(text) > 331) fail("This is too long for a payment code. Shorten the message or the note.");
    return text;
  }

  // --- One-time codes ---

  function otp(d) {
    const secret = d.secret.replace(/[\s=-]/g, "").toUpperCase();
    if (!secret) return "";
    // 1, 3 or 6 characters over a multiple of 8 can't be whole bytes, so some are missing.
    if (!/^[A-Z2-7]+$/.test(secret) || [1, 3, 6].includes(secret.length % 8)) fail("The secret key isn’t complete. It only has the letters A to Z and the digits 2 to 7.");
    if (/:/.test(d.issuer + d.account)) fail("The service and account names can’t have a colon.");
    const period = Number(d.period || 30);
    if (!Number.isInteger(period) || period < 5 || period > 300) fail("The code should change every 5 to 300 seconds. Almost every service uses 30.");
    const label = [d.issuer, d.account].filter(Boolean).map((v) => percent(v).replace(/%40/g, "@")).join(":");
    // The usual settings are what apps assume anyway, so leaving them out keeps the code small.
    return `otpauth://totp/${label}?secret=${secret}${d.issuer && `&issuer=${percent(d.issuer)}`}`
      + `${d.algorithm === "SHA1" ? "" : `&algorithm=${d.algorithm}`}${d.digits === "6" ? "" : `&digits=${d.digits}`}${period === 30 ? "" : `&period=${period}`}`;
  }

  // --- Crypto ---

  // Checksum of bc1... addresses (BIP 173 and 350). Older ones need SHA-256 and Ethereum's needs Keccak, so for those
  // only the shape is checked.
  function segwit(address) {
    const text = address.toLowerCase();
    if (address !== text && address !== address.toUpperCase()) return false;
    const split = text.lastIndexOf("1");
    const data = [...text.slice(split + 1)].map((c) => "qpzry9x8gf2tvdw0s3jn54khce6mua7l".indexOf(c));
    const version = data[0], size = ((data.length - 7) * 5) >> 3;
    if (text.length > 90 || data.includes(-1) || version > 16 || size < 2 || size > 40 || (version === 0 && size !== 20 && size !== 32)) return false;
    const prefix = [...text.slice(0, split)].map((c) => c.charCodeAt(0));
    let sum = 1;
    for (const v of [...prefix.map((c) => c >> 5), 0, ...prefix.map((c) => c & 31), ...data]) {
      const top = sum >>> 25;
      sum = ((sum & 0x1ffffff) << 5) ^ v;
      [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => { if ((top >> i) & 1) sum ^= g; });
    }
    return sum === (version === 0 ? 1 : 0x2bc830a3);
  }

  function coin(d) {
    const scheme = d.coin === "other" ? d.scheme.toLowerCase().replace(/:$/, "") : d.coin;
    if (scheme && !/^[a-z][a-z0-9+.-]*$/.test(scheme)) fail("The coin’s name should be one word, like litecoin.");
    let address = d.address;
    if (scheme && address.toLowerCase().startsWith(`${scheme}:`)) address = address.slice(scheme.length + 1);
    if (d.coin === "bitcoin") {
      const good = /^(bc|tb)1/i.test(address) ? segwit(address) : /^[13mn2][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(address);
      if (!good) fail("That Bitcoin address has a mistake in it. Copy it again from your wallet.");
    } else if (d.coin === "ethereum") {
      if (!/^0x[0-9a-f]{40}$/i.test(address)) fail("An Ethereum address starts with 0x and then has 40 letters and digits.");
    } else if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{9,}$/.test(address)) fail("That address has a mistake in it. Copy it again from your wallet.");
    if (!scheme) {
      if (d.amount) fail("To ask for an amount, also fill in the coin’s name.");
      return address;
    }
    const amount = d.amount && plain(decimal(d.amount, d.coin === "bitcoin" ? 8 : 18, "The amount"));
    if (d.coin === "bitcoin" && Number(amount) > 21e6) fail("There are only 21 million bitcoins.");
    // Ethereum counts in wei, 18 decimals down (EIP-681).
    const query = d.coin === "ethereum" ? [amount && `value=${amount}e18`]
      : [amount && `amount=${amount}`, d.label && `label=${percent(d.label)}`, d.message && `message=${percent(d.message)}`];
    return `${scheme}:${address}${query.some(Boolean) ? `?${query.filter(Boolean).join("&")}` : ""}`;
  }

  // --- The kinds ---
  // `max` counts characters. A field with `showIf` is only shown, needed and used while the other field has one of
  // `values`. `level` is the QR error correction a standard asks for; the page should use it instead of its own.

  const field = (key, label, type = "text", more = {}) => ({ key, label, type, ...more });
  const need = { required: true };
  const short = (text, size = 40) => { const c = [...text]; return c.length > size ? `${c.slice(0, size - 1).join("")}…` : text; };

  const list = [
    {
      kind: "text", name: "Text",
      fields: [field("text", "Text", "textarea", need)],
      build: (d) => d.text,
      // Not the text itself: it may be a password.
      summary: (d) => { const n = [...d.text].length; return n ? `Text, ${n} character${n === 1 ? "" : "s"}` : ""; },
    },
    {
      kind: "link", name: "Link",
      fields: [field("url", "Web address", "url", { ...need, placeholder: "example.com" })],
      build: (d) => link(d.url),
      // Only the site: the rest of a link may hold a private key.
      summary: (d) => { const url = link(d.url); return /^https?:/i.test(url) ? new URL(url).host : `${url.split(":")[0]} link`; },
    },
    {
      kind: "wifi", name: "Wi-Fi", hint: "Scan to join the network.",
      fields: [
        field("ssid", "Network name", "text", { ...need, max: 32 }),
        field("security", "Security", "select", { default: "wpa", options: [["wpa", "WPA, WPA2 or WPA3"], ["sae", "WPA3 only"], ["wep", "WEP (very old)"], ["nopass", "No password"]] }),
        field("password", "Password", "password", { ...need, secret: true, showIf: { key: "security", values: ["wpa", "sae", "wep"] } }),
        field("hidden", "Hidden network", "checkbox", { default: false }),
      ],
      build: wifi,
      summary: (d) => d.ssid,
    },
    {
      kind: "contact", name: "Contact", hint: "Fill in a name or a company. The less you add, the easier it scans.",
      fields: [
        field("first", "First name"), field("last", "Last name"),
        field("org", "Company"), field("title", "Job title"),
        field("mobile", "Mobile", "tel", { placeholder: "+44 7700 900123" }), field("work", "Work phone", "tel"), field("home", "Home phone", "tel"),
        field("email", "Email", "email"), field("email2", "Second email", "email"), field("web", "Website", "url"),
        field("street", "Street"), field("city", "Town or city"), field("region", "County or state"), field("postcode", "Postcode"), field("country", "Country"),
        field("birthday", "Birthday", "date"), field("note", "Note", "textarea"),
        field("prefix", "Before the name", "text", { placeholder: "Dr" }), field("middle", "Middle name"), field("suffix", "After the name", "text", { placeholder: "Jr" }),
      ],
      build: contact,
      summary: (d) => fullName(d) || d.org,
    },
    {
      kind: "email", name: "Email", hint: "Opens a new email, ready to send.",
      fields: [field("to", "To", "email", { ...need, placeholder: "name@example.com" }), field("subject", "Subject"), field("body", "Message", "textarea")],
      build: (d) => {
        const query = [d.subject && `subject=${percent(d.subject)}`, d.body && `body=${percent(d.body.replace(/\r\n|\r|\n/g, "\r\n"))}`].filter(Boolean);
        return `mailto:${percent(email(d.to)).replace(/%40/g, "@")}${query.length ? `?${query.join("&")}` : ""}`;
      },
      summary: (d) => d.to,
    },
    {
      kind: "phone", name: "Phone call",
      fields: [field("number", "Phone number", "tel", { ...need, placeholder: "+44 20 7946 0018" })],
      build: (d) => `tel:${phone(d.number).replace(/#/g, "%23")}`,
      summary: (d) => d.number,
    },
    {
      kind: "sms", name: "Text message",
      fields: [field("number", "Phone number", "tel", need), field("message", "Message", "textarea")],
      // SMSTO:number:message is what most scanners fill in correctly, and it takes the message as it is, without
      // encoding. Without a message the standard sms: address is enough.
      build: (d) => { const number = phone(d.number).replace(/#/g, d.message ? "#" : "%23"); return d.message ? `SMSTO:${number}:${d.message}` : `sms:${number}`; },
      summary: (d) => d.number,
    },
    {
      kind: "whatsapp", name: "WhatsApp", hint: "Opens a chat. The number needs its country code.",
      fields: [field("number", "Phone number", "tel", { ...need, placeholder: "+44 7700 900123" }), field("message", "Message", "textarea")],
      build: (d) => {
        const number = phone(d.number).replace(/^(\+|00)/, "");
        if (!/^[1-9]\d{6,14}$/.test(number)) fail("WhatsApp needs the whole number with its country code, like +44 7700 900123.");
        return `https://wa.me/${number}${d.message && `?text=${percent(d.message)}`}`;
      },
      summary: (d) => d.number,
    },
    {
      kind: "location", name: "Location", hint: "You can paste both numbers from a map app into the first box.",
      fields: [field("lat", "Latitude, or both", "text", { ...need, placeholder: "48.2010, 16.3695" }), field("lon", "Longitude")],
      build: (d) => { const at = place(d); return at ? `geo:${at}` : ""; },
      summary: (d) => place(d)?.replace(",", ", ") ?? "",
    },
    {
      kind: "event", name: "Event",
      fields: [
        field("title", "Title", "text", need),
        field("allDay", "All day", "checkbox", { default: false }),
        field("start", "Starts", "datetime", { ...need, showIf: { key: "allDay", values: [false] } }),
        field("end", "Ends (empty: after an hour)", "datetime", { showIf: { key: "allDay", values: [false] } }),
        field("online", "Online: show in each person’s own time zone", "checkbox", { default: false, showIf: { key: "allDay", values: [false] } }),
        field("startDay", "First day", "date", { ...need, showIf: { key: "allDay", values: [true] } }),
        field("endDay", "Last day", "date", { showIf: { key: "allDay", values: [true] } }),
        field("location", "Place"), field("notes", "Notes", "textarea"),
      ],
      build: event,
      summary: (d) => d.title,
    },
    {
      kind: "sepa", name: "Bank transfer (SEPA)", hint: "Banking apps in Europe fill in the transfer. Print the details next to the code too.", level: "M",
      fields: [
        field("name", "Name of the account holder", "text", { ...need, max: 70 }),
        field("iban", "IBAN", "text", need),
        field("amount", "Amount in euros", "text", { placeholder: "12.34" }),
        field("message", "Message", "text", { max: 140 }),
        field("reference", "Reference (instead of a message)", "text", { max: 35, placeholder: "RF18 5390 0754 7034" }),
        field("bic", "BIC (outside the EEA)"),
        field("purpose", "Purpose code", "text", { max: 4 }),
        field("info", "Note to the payer", "text", { max: 70 }),
        field("version", "Version", "select", { default: "002", options: [["002", "2 (usual)"], ["001", "1 (needs the BIC)"]] }),
      ],
      build: sepa,
      summary: (d) => `${d.name}${d.amount && `, €${euros(d.amount)}`}`,
    },
    {
      kind: "otp", name: "One-time codes", hint: "Adds an account to an authenticator app. Anyone who scans it can make your codes.",
      fields: [
        field("account", "Account", "text", { ...need, placeholder: "name@example.com" }),
        field("issuer", "Service", "text", { placeholder: "Example" }),
        field("secret", "Secret key", "password", { ...need, secret: true }),
        field("digits", "Digits", "select", { default: "6", options: [["6", "6"], ["8", "8"]] }),
        field("period", "New code every (seconds)", "number", { default: "30" }),
        field("algorithm", "Algorithm", "select", { default: "SHA1", options: [["SHA1", "SHA-1 (usual)"], ["SHA256", "SHA-256"], ["SHA512", "SHA-512"]] }),
      ],
      build: otp,
      summary: (d) => [d.issuer, d.account].filter(Boolean).join(", "),
    },
    {
      kind: "crypto", name: "Crypto payment", hint: "Scan it yourself and compare the address before you give it to anyone.",
      fields: [
        field("coin", "Coin", "select", { default: "bitcoin", options: [["bitcoin", "Bitcoin"], ["ethereum", "Ethereum"], ["other", "Another coin"]] }),
        field("scheme", "Coin’s name", "text", { placeholder: "litecoin", showIf: { key: "coin", values: ["other"] } }),
        field("address", "Address", "text", need),
        field("amount", "Amount in coins"),
        field("label", "Who it’s for", "text", { showIf: { key: "coin", values: ["bitcoin", "other"] } }),
        field("message", "What it’s for", "text", { showIf: { key: "coin", values: ["bitcoin", "other"] } }),
      ],
      build: coin,
      summary: (d) => {
        const address = d.address.replace(/^[a-z0-9+.-]+:/i, "");
        return `${d.coin === "other" ? d.scheme || "Crypto" : d.coin === "bitcoin" ? "Bitcoin" : "Ethereum"} ${address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address}`;
      },
    },
  ];

  function find(kind) {
    return list.find((k) => k.kind === kind) ?? fail("This version doesn’t know that kind of code.");
  }

  // A checkbox may come from a saved form as text.
  const ticked = (value) => value === true || value === "true" || value === "on" || value === 1;

  // Every field as a string (a checkbox as true or false), with defaults, and hidden fields emptied.
  function values(kind, data) {
    const raw = {};
    for (const f of kind.fields) {
      const given = data?.[f.key] ?? f.default ?? "";
      if (f.type === "checkbox") { raw[f.key] = ticked(given); continue; }
      let text = String(given).toWellFormed(); // half an emoji can't be encoded
      // Spaces around a password, a network name or free text may be meant. Elsewhere they come from pasting.
      if (!f.secret && f.key !== "ssid" && f.key !== "text") {
        text = text.trim();
        // A line break in a one-line field would start a new entry in some formats.
        if (f.type !== "textarea") text = text.replace(/[\x00-\x1f\x7f\u2028\u2029]+/g, " ");
      }
      raw[f.key] = text;
    }
    for (const f of kind.fields) {
      if (!f.showIf || f.showIf.values.includes(raw[f.showIf.key])) continue;
      raw[f.key] = f.type === "checkbox" ? false : "";
    }
    return raw;
  }

  const visible = (kind, data) => {
    const now = values(kind, data);
    return kind.fields.filter((f) => !f.showIf || f.showIf.values.includes(now[f.showIf.key]));
  };

  // The text for the code, or "" while something needed is still empty.
  function build(name, data) {
    const kind = find(name);
    const now = values(kind, data);
    const shown = visible(kind, data);
    if (shown.some((f) => f.required && !now[f.key].trim())) return "";
    for (const f of shown) {
      if (f.options && !f.options.some(([value]) => value === now[f.key])) fail(`Choose one of the options for ${f.label}.`);
      if (f.max && [...now[f.key]].length > f.max) fail(`${f.label} can have at most ${f.max} characters.`);
    }
    return kind.build(now);
  }

  // A short caption that is safe to show or print. Never throws because of what was typed.
  function summary(name, data) {
    const kind = find(name);
    try { return short(kind.summary(values(kind, data)).replace(/\s+/g, " ").trim()) || kind.name; } catch { return kind.name; }
  }

  TP.payloads = {
    kinds: list.map(({ build: _build, summary: _summary, ...kind }) => kind),
    build,
    summary,
    // The fields to show for what's filled in now, so the page doesn't have to read showIf itself.
    visible: (name, data) => visible(find(name), data),
    // A fresh form.
    defaults: (name) => Object.fromEntries(find(name).fields.map((f) => [f.key, f.default ?? (f.type === "checkbox" ? false : "")])),
  };
})();
