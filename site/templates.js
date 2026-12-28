// Layouts to start from. make() returns plain items, 48 mm wide, placed from the top down. No DOM access.
// All names, numbers and passwords are made up, and addresses end in example.com, which belongs to nobody.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});

  const WIDTH = 48; // mm
  const LINE = 1.25; // the height of a line of text, compared with its size

  // Puts items under each other. `y` is where the next one goes.
  function column() {
    const items = [];
    let y = 0;
    const page = {
      items,
      get y() { return y; },
      // Items next to each other: everything given starts at the same height, plus its own y.
      row(high, ...parts) {
        for (const part of parts) items.push({ id: `t${items.length + 1}`, x: 0, w: WIDTH, turn: 0, ...part, y: y + (part.y ?? 0) });
        y += high;
        return page;
      },
      gap(mm) { y += mm; return page; },
      text(text, size, more = {}) { return page.row(text.split("\n").length * size * LINE + (more.invert ? 1 : 0), { type: "text", text, size, align: "center", ...more }); },
      line(style = "solid", thick = 0.25) { return page.row(style === "cut" ? 3 : 1, { type: "line", style, thick }); },
      list(text, more = {}) {
        const { size = 4, gap = 1.5 } = more;
        return page.row(text.split("\n").length * (size * LINE + gap), { type: "checklist", text, size, gap, ...more });
      },
      table(text, more = {}) {
        const { size = 3.5, borders = "none" } = more, extra = { none: 0, rows: 1.6, grid: 2.4 }[borders];
        return page.row(text.split("\n").length * (size * LINE + extra) + (borders === "none" ? 0 : 0.6), { type: "table", text, size, borders, ...more });
      },
      icon(icon, w) { return page.row(w, { type: "icon", icon, w, x: (WIDTH - w) / 2 }); },
      qr(kind, data, w, level = "M") { return page.row(w, { type: "qr", kind, data, level, w, x: (WIDTH - w) / 2 }); },
      sheet(sheet, options = {}, more = {}) { return page.row(0, { type: "sheet", sheet, options, ...more }); }, // always last: its height isn't known here
    };
    return page;
  }
  const at = (type, x, w, more) => ({ type, x, w, ...more });
  const text = (x, y, w, size, words, more = {}) => at("text", x, w, { y, size, text: words, ...more });

  const pad = (number) => String(number).padStart(2, "0");
  const monthOf = (day) => `${day.getFullYear()}-${pad(day.getMonth() + 1)}`;
  const dayOf = (day) => `${monthOf(day)}-${pad(day.getDate())}`;

  const list = [];
  const add = (group, key, name, icon, about, make) => list.push({ key, name, about, group, icon, make });

  // ---- Home

  add("Home", "wifi", "Wi-Fi card for guests", "wifi", "A QR code that connects a phone, with the name and password to read.", () => {
    const network = "Guest network", password = "change-me-1234";
    return column()
      .row(10, at("icon", 0, 10, { icon: "wifi" }), text(12, 1.2, 36, 6, "Guest Wi-Fi", { bold: true })).gap(1)
      .qr("wifi", { ssid: network, security: "wpa", password }, 36).gap(1)
      .text("Network", 3).text(network, 4.5, { bold: true }).gap(1)
      .text("Password", 3).text(password, 4.5, { bold: true, font: "mono", secret: true });
  });
  add("Home", "password", "Password card", "key", "A name, user name and password in clear letters.", () => column()
    .row(9, at("icon", 0, 8, { icon: "key" }), text(10, 1, 38, 5, "Account name", { bold: true })).line("solid", 0.4).gap(1)
    .text("User name", 3, { align: "left" }).text("me@example.com", 4, { align: "left", font: "mono" }).gap(1.5)
    .text("Password", 3, { align: "left" }).text("change-me-1234", 5, { align: "left", font: "mono", bold: true, secret: true }).gap(1.5)
    .text("Changed on {date}", 3, { align: "left" }));
  add("Home", "chores", "Chores", "home", "Who does what, with a box for each weekday.", () => column()
    .text("CHORES", 6, { bold: true }).gap(1.5)
    .table(["Job | M | T | W | T | F | S | S", ...["Dishes", "Bins", "Hoover", "Laundry", "Plants", "Cooking"].map((job) => job + " | ".repeat(7).trimEnd())].join("\n"), { size: 3.2, borders: "grid", header: true }));
  add("Home", "plant", "Plant label", "plant", "Name, water and light, to stick on a pot.", () => column()
    .row(13, at("icon", 0, 12, { icon: "plant" }), text(14, 0.5, 34, 5.5, "Monstera", { bold: true }), text(14, 7.7, 34, 3.2, "Monstera deliciosa", { italic: true })).gap(0.5)
    .line().gap(1)
    .row(6, at("icon", 0, 5.5, { icon: "drop" }), text(7.5, 0.4, 40, 3.8, "Once a week"))
    .row(6, at("icon", 0, 5.5, { icon: "sun" }), text(7.5, 0.4, 40, 3.8, "Bright, no direct sun")));
  add("Home", "wash", "Washing instructions", "wash", "Care symbols for something handmade.", () => column()
    .text("Handmade by Anna", 4.5, { bold: true }).gap(1.5)
    .row(9, ...["wash30", "bleach", "nodryer", "iron"].map((icon, i) => at("icon", 1.5 + i * 12, 9, { icon }))).gap(1.5)
    .text("100% wool. Wash at 30, dry flat.", 2.9));

  // ---- Lists

  add("Lists", "todo", "To-do list", "check", "Boxes to tick, with the date.", () => column()
    .text("TO DO", 6, { bold: true, invert: true }).gap(0.5).text("{date}", 3.2, { align: "right" }).gap(1)
    .list("Call the dentist\nPay the bills\nPost the parcel\nWater the plants\nBook the train", { size: 4.2, gap: 2 }));
  add("Lists", "shopping", "Shopping list", "cart", "A line for everything to buy.", () => column()
    .row(9, at("icon", 0, 9, { icon: "cart" }), text(11, 1, 37, 5.5, "Shopping", { bold: true })).gap(1)
    .list("Milk\nBread\nEggs\nTomatoes\nCheese\nCoffee\nApples", { rule: true, size: 4.2 }));
  add("Lists", "medicine", "Medicine times", "medicine", "What to take in the morning, at noon and in the evening.", () => column()
    .row(9, at("icon", 0, 8, { icon: "medicine" }), text(10, 1, 38, 5, "Medicine", { bold: true })).gap(1)
    .table("Name | Mor | Noon | Eve\nVitamin D | 1 | | \nTablet A | 1 | | 1\nTablet B | | 1 | \nDrops | 5 | 5 | 5", { size: 3.2, borders: "grid", header: true }).gap(1.5)
    .text("Example only. Fill in what your\ndoctor or pharmacist told you.", 2.8, { align: "left" }));
  add("Lists", "meeting", "Meeting notes", "pencil", "Subject, people, and lines to write on.", () => column()
    .text("Meeting notes", 5, { bold: true, align: "left" }).line("solid", 0.5).gap(1)
    .text("Date: {date}\nSubject:\nPeople:", 3.8, { align: "left" }).gap(1).line()
    .sheet("paper", { pattern: "lined", spacing: 7, length: 70 }));
  add("Lists", "receipt", "Receipt", "money", "Items with prices. The total is added up for you.", () => column()
    .text("THE CORNER SHOP", 4.8, { bold: true }).text("1 High Street, Sampletown", 3).text("{date}  {time}", 3).gap(1).line("dashed").gap(0.5)
    .sheet("total", { text: "Coffee | 2 x 3.50\nTea | 2.80\nCarrot cake | 4.20", label: "Total" }));

  // ---- Kitchen

  add("Kitchen", "leftovers", "Freezer label", "snowflake", "What it is, when it was made and when to use it by.", () => column()
    .row(11, at("icon", 0, 10, { icon: "snowflake" }), text(12, 1.2, 36, 6, "Soup", { bold: true })).gap(0.5)
    .table("Frozen | {date}\nPortions | 2", { size: 3.8 }).gap(1)
    .text("Use by {date+90}", 4, { bold: true, invert: true }));
  add("Kitchen", "opened", "Opened on", "fridge", "For jars and bottles in the fridge.", () => column()
    .row(12, at("icon", 0, 11, { icon: "fridge" }), text(13, 0, 35, 3.2, "Opened"), text(13, 4.4, 35, 5, "{date}", { bold: true })).gap(0.5)
    .text("Good until {date+5}", 3.8));
  add("Kitchen", "spice", "Spice jar", "chilli", "The name in a round frame.", () => column()
    .row(17, at("shape", 0, 48, { shape: "round", thick: 0.5, h: 17 }), text(2, 2.2, 44, 7, "Paprika", { bold: true, align: "center" }), text(2, 11.4, 44, 3, "Filled {date}", { align: "center" })));
  add("Kitchen", "allergens", "Food label", "gluten", "What’s in it, and what people may be allergic to.", () => column()
    .text("Walnut cake", 6, { bold: true }).gap(1)
    .text("Flour, eggs, butter, walnuts,\nsugar, baking powder", 3.1).gap(1.5).line("solid", 0.4).gap(0.5)
    .text("Contains", 3.2, { bold: true }).gap(0.5)
    .row(8, ...["gluten", "egg", "milk", "nut"].map((icon, i) => at("icon", 2 + i * 12, 8, { icon })))
    .row(4, ...["gluten", "egg", "milk", "nuts"].map((name, i) => text(i * 12, 0, 12, 2.8, name, { align: "center" }))));

  // ---- Boxes and post

  add("Boxes and post", "storage", "Storage box", "box", "What’s inside, with a number that counts up.", () => column()
    .row(13, at("icon", 0, 12, { icon: "box" }), text(14, 1, 34, 8, "Box {n}", { bold: true })).line("solid", 0.5).gap(1)
    .text("Winter clothes", 5, { bold: true, align: "left" }).gap(1)
    .list("Scarves and gloves\nWool jumpers\nSki trousers", { box: "dot", size: 3.8, gap: 1 }));
  add("Boxes and post", "moving", "Moving box", "truck", "The room and a big number, to read from across the hall.", () => column()
    .text("KITCHEN", 8, { bold: true, invert: true }).gap(1)
    .text("{n}", 26, { bold: true })
    .row(12, ...["fragile", "thisway", "keepdry"].map((icon, i) => at("icon", 3 + i * 15, 12, { icon }))).gap(1)
    .text("Plates and glasses", 4));
  add("Boxes and post", "parcel", "Parcel address", "truck", "Sender and receiver, for a parcel or a large envelope.", () => column()
    .text("From: Anna Sample, 1 High Street,\nSampletown AB1 2CD", 2.8, { align: "left" }).gap(1).line("solid", 0.5).gap(0.5)
    .text("To", 3.2, { align: "left" })
    .text("Ben Example\n22 Station Road\nExampleville\nEX4 5PL", 5, { align: "left", bold: true }));
  add("Boxes and post", "sender", "Return address", "home", "A small label for the back of an envelope.", () => column()
    .row(13, at("icon", 0, 9, { icon: "home", y: 1.5 }), text(11, 0, 37, 3.2, "Anna Sample\n1 High Street\nSampletown AB1 2CD")));
  add("Boxes and post", "fragile", "Fragile", "fragile", "A warning for a parcel.", () => column()
    .icon("fragile", 22).gap(1).text("FRAGILE", 10, { bold: true }).text("Please handle with care", 3.8));

  // ---- Work and shop

  add("Work and shop", "price", "Price tag", "tag", "Name, price and a shop barcode.", () => column()
    .text("Ceramic mug", 4.5, { bold: true }).text("£12.50", 11, { bold: true }).gap(0.5)
    .row(15, at("barcode", 4, 40, { kind: "ean13", text: "5901234123457", label: true, h: 15 })));
  add("Work and shop", "asset", "Asset tag", "computer", "A small code and a number that counts up.", () => column()
    .row(18, at("barcode", 0, 18, { kind: "datamatrix", text: "ASSET-{n}" }), text(20, 0.5, 28, 3, "Property of\nSample Ltd"), text(20, 10, 28, 5, "#{n}", { bold: true })));
  add("Work and shop", "cable", "Cable flag", "cable", "Wraps around a cable and reads on both sides.", () => ({ items: [
    { id: "t1", type: "sheet", x: 11.5, y: 0, w: 25, turn: 0, sheet: "cable", options: { text: "Router\nPort 1", cable: 5, flag: 25 } },
  ] }));
  add("Work and shop", "badge", "Name badge", "person", "Hello, my name is…", () => column()
    .row(33, at("shape", 0, 48, { shape: "round", thick: 0.6, h: 33 }), text(2, 2, 44, 5, "HELLO", { bold: true, align: "center" }), text(2, 8.6, 44, 3.2, "my name is", { align: "center" }),
      text(3, 14.5, 42, 10, "Anna", { bold: true, align: "center" }), text(2, 27.3, 44, 3, "Sample Ltd", { align: "center" })));
  add("Work and shop", "contact", "Contact card", "person", "A QR code that adds you to a phone’s contacts.", () => column()
    .text("Anna Sample", 5.5, { bold: true }).text("Designer", 3.5).gap(1)
    .qr("contact", { first: "Anna", last: "Sample", title: "Designer", mobile: "+44 7700 900123", email: "anna@example.com" }, 38).gap(1)
    .text("+44 7700 900123\nanna@example.com", 3.5));
  add("Work and shop", "coupon", "Coupon", "scissors", "To cut out, with a code to scan.", () => column()
    .line("cut").gap(1).text("20% OFF", 9, { bold: true }).text("your next coffee", 4).gap(1.5)
    .row(12, at("barcode", 2, 44, { kind: "code128", text: "SAVE20", label: true, h: 12 })).gap(1)
    .text("Until {date+30}", 3.2).gap(0.5).line("cut"));

  // ---- Signs and events

  add("Signs and events", "banner", "Banner", "star", "One big word along the paper.", () => ({ items: [
    // Turned, so its width runs along the paper. The box is a little longer than the word.
    { id: "t1", type: "text", text: "WELCOME", x: 1.5, y: 0, w: 200, size: 36, bold: true, align: "center", turn: 90 },
  ] }));
  add("Signs and events", "ticket", "Event ticket", "ticket", "Numbered, with a part to tear off.", () => column()
    .text("ADMIT ONE", 4, { bold: true, invert: true }).gap(1)
    .text("Summer Party", 6.5, { bold: true }).text("Saturday, 7 pm\nThe Old Barn", 3.8).gap(1)
    .row(12, at("barcode", 2, 44, { kind: "code128", text: "PARTY{n}", label: false, h: 12 })).gap(0.5)
    .text("No. {n}", 5, { bold: true }).gap(0.5).line("cut").gap(0.5)
    .row(6, text(0, 0, 24, 3.6, "Summer Party"), text(24, 0, 24, 3.6, "No. {n}", { bold: true, align: "right" })));
  add("Signs and events", "quiet", "Do not disturb", "quiet", "For the door.", () => column()
    .icon("quiet", 28).gap(2).text("Please do\nnot disturb", 8, { bold: true }).gap(1).text("Back at 3 pm", 4.5));
  add("Signs and events", "bookmark", "Bookmark", "book", "A long strip for a book, with room for page numbers.", () => column()
    .row(120, at("shape", 4, 40, { shape: "round", thick: 0.5, h: 120 }), at("icon", 17, 14, { icon: "book", y: 6 }),
      text(6, 23, 36, 5, "This book\nbelongs to", { align: "center" }), text(6, 37, 36, 6, "Anna", { bold: true, align: "center" }),
      at("line", 10, 28, { y: 48, style: "dotted", thick: 0.4 }), text(8, 52, 32, 3.8, "I stopped at page", { align: "center" }),
      ...[64, 73, 82, 91, 100].map((y) => at("line", 10, 28, { y, style: "solid", thick: 0.25 })), at("icon", 20, 8, { icon: "heart", y: 107 })));
  add("Signs and events", "lostkey", "Lost key tag", "key", "A phone number for whoever finds it, but no address.", () => column()
    .row(21, at("qr", 0, 21, { kind: "phone", data: { number: "+44 7700 900123" }, level: "M" }), at("icon", 23, 6, { icon: "key", y: 0.5 }), text(30, 1, 18, 4, "Found?", { bold: true }),
      text(23, 8, 25, 3, "Please call\n+44 7700\n900123")));
  add("Signs and events", "pet", "Pet tag", "paw", "A name and the number to call.", () => column()
    .row(13, at("icon", 0, 12, { icon: "paw" }), text(14, 1.5, 34, 7.5, "Rex", { bold: true })).gap(1)
    .text("I’m lost! Please call", 3.6).text("+44 7700 900123", 5, { bold: true }));

  // ---- Calendars and games

  add("Calendars and games", "calendar", "Month calendar", "calendar", "This month on one page.", ({ today }) => column().sheet("calendar", { month: monthOf(today) }));
  add("Calendars and games", "week", "Week planner", "calendar", "This week, with lines to write on.", ({ today }) => column().sheet("week", { date: dayOf(today) }));
  add("Calendars and games", "habits", "Habit tracker", "check", "A box for every habit on every day of this month.", ({ today }) => column().sheet("habits", { month: monthOf(today) }));
  add("Calendars and games", "ruler", "Paper ruler", "tools", "10 cm and 4 inches at real size.", () => column().sheet("ruler", { length: 11, right: "inch" }));
  add("Calendars and games", "sudoku", "Sudoku", "pencil", "A new one every day.", ({ today }) => column()
    .text("Sudoku", 5, { bold: true }).gap(1).sheet("sudoku", { level: "medium", seed: today.getFullYear() % 100 * 1e4 + (today.getMonth() + 1) * 100 + today.getDate() }));

  // Fits a layout to other paper: smaller on narrow paper, in the middle on wide.
  function fit(items, width) {
    const scale = Math.min(1, width / WIDTH), aside = Math.max(0, (width - WIDTH) / 2);
    if (scale === 1 && !aside) return items;
    return items.map((item) => ({
      ...item, ...Object.fromEntries(["x", "y", "w", "h", "size", "gap"].filter((key) => key in item).map((key) => [key, item[key] * scale + (key === "x" ? aside : 0)])),
    }));
  }
  const make = (start) => ({ today = new Date(), width = WIDTH } = {}) => ({ items: fit(start({ today }).items, width), page: { height: null } });

  TP.templates = { groups: [...new Set(list.map(({ group }) => group))], list: list.map((entry) => ({ ...entry, make: make(entry.make) })) };
})();
