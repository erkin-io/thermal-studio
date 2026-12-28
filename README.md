<p align="center"><img src="site/logo.svg" alt="" width="88"></p>
<h1 align="center">Thermal Studio</h1>
<p align="center">Design and print labels, notes, QR codes and barcodes on small thermal printers.<br>
It works offline, and nothing you type leaves the page.</p>
<p align="center"><b><a href="https://erkin-io.github.io/thermal-studio/">Open Thermal Studio</a></b></p>

This is a fork of [Web Thermal Print](https://github.com/Gnzlt/WebThermalPrint) by Gnzlt. That project does the hard part, talking to 140+ printers from a browser. This one adds a free editor, many more kinds of codes, a darker recipe for the MX10, and stricter privacy.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img src="docs/screenshot-light.png" alt="The editor: layouts on the left, a guest Wi-Fi card with a QR code on the paper in the middle, printer settings on the right">
</picture>

## Start

1. Open **[erkin-io.github.io/thermal-studio](https://erkin-io.github.io/thermal-studio/)** in Chrome or Edge.
2. There's nothing to install. After the first visit it also opens without internet.
3. Switch the printer on and close the maker's app. You don't need to pair it.
4. Choose **Connect**, then your printer in the list.
5. Pick a layout or add your own things, then choose **Print**.

| Where | Works? |
|---|---|
| Chrome and Edge on Windows | Yes. Tested with Edge |
| Chrome and Edge on macOS and ChromeOS | Should work, not tested |
| Chrome and Edge on Linux | Bluetooth is experimental there and may have to be switched on. Not tested |
| Chrome on Android | Should work, but as a web page, not from a file. Not tested |
| iPhone and iPad | No. Safari gives web pages no Bluetooth. Extensions that add it can also read what you type, so don't use them for passwords |
| Firefox | No Bluetooth |

## What it does

- **Paper editor:** put things anywhere on the paper, resize, turn, align, snap, undo. The preview is the print, dot for dot.
- **QR codes:** text, link, Wi-Fi, contact, email, phone, SMS, WhatsApp, location, event, SEPA transfer, one-time codes (2FA) and crypto payments.
- **Barcodes:** Code 128, 39 and 93, EAN, UPC, ISBN, ITF, Codabar, MSI, Pharmacode, Data Matrix, PDF417 and Aztec. It works out check digits and says when a code is too small to scan.
- **Pictures:** ten ways to turn a photo, logo or document into dots, shown side by side, with crop, contrast and sharpness.
- **Sheets and layouts:** calendars, habit trackers, rulers, sudoku, checklists, Wi-Fi cards, storage labels and more.
- **Series:** `{n}` counts up, `{date+7}` is a date next week, and a pasted list makes one label for each line.
- **Pen, icons, tables, shapes and lines.**

## Two ways to use it

| | How | Internet |
|---|---|---|
| **Web page** | Open [the link](https://erkin-io.github.io/thermal-studio/) | Loads the page once and keeps it. It never looks for a newer version, unless you press **Get the newest version** under **Nothing leaves this page** |
| **One file** | On the page, choose **Nothing leaves this page**, then **download it as one file**. Or right-click [this file](https://erkin-io.github.io/thermal-studio/thermal-studio.html) and save the link. Open that file in Chrome or Edge on a computer | Never |

The web page has one limit: when you open it, the browser itself may ask GitHub whether the page's offline script (`sw.js`) has changed. No page can turn that off. GitHub then sees your IP address and the time, but nothing you typed, and the version you have stays.

For passwords, use the one file. It contacts nobody, and it can't change unless you change it.

## Privacy

- No code in the page sends anything. A Content Security Policy also makes the browser refuse requests, forms and files from elsewhere (`default-src 'none'; connect-src 'none'; form-action 'none'`). In the one-file version, only the script and style with the right hash may run.
- No analytics, error reports, fonts, accounts or code from other servers, and no dependencies.
- Spelling checks, writing suggestions and autofill are off in every field, because some browsers send that text to a server.
- A design is gone when the page closes. Only pressing Save keeps it. Passwords for Wi-Fi and one-time codes, and text you mark as a password, are left out unless you tick the box. Opened from disk, the page never keeps those passwords in the browser, because other local pages could read them there. Other text is saved as it is, so mark a password as one.
- Parts you crop off a picture aren't saved.
- `tests/private.test.mjs` checks that nothing in the page can send anything, and `tests/studio.test.mjs` that passwords are left out of saved files.

What it can't prevent: a policy has no rule for opening another address, so the promise there rests on the code, which never does. Browser extensions can read any page, the printer keeps what it prints in its memory for a moment, and the Bluetooth link of small printers is often not encrypted.

## Tested printers

| Printer | Result |
|---|---|
| **MX10** (Fun Print) | The recipe was measured on a real one. See [PROTOCOL.md](PROTOCOL.md) |
| **anko JLR-79430** (YHK) | Tested by the original project |
| Everything else | From the original project's catalogue, checked with simulated printers only |

## Development

Plain HTML, CSS and JavaScript. To use a copy of the code, open `site/index.html`: there's nothing to build. [Node.js](https://nodejs.org) is only for the tests and for making the one file.

```bash
node --test tests/*.test.mjs                                    # no printer or paper needed
node tools/single.mjs thermal-studio.html                       # makes the one file
python3 -m http.server 8437 --bind 127.0.0.1 --directory site   # http://localhost:8437/
```

[AGENTS.md](AGENTS.md) says what each file does. To publish your own copy on GitHub Pages: fork this project, choose **GitHub Actions** under Settings, Pages, then run **Test and deploy** in the Actions tab. For another HTTPS host, run `node tools/single.mjs <copy of site>/thermal-studio.html` and `node tools/stamp.mjs <copy of site> <version>` on a copy of `site/` first.

## Credits and licence

[MIT License](LICENSE), like the original. It builds on:

- [Web Thermal Print](https://github.com/Gnzlt/WebThermalPrint) (MIT): connections, drivers, printer catalogue, QR code encoder
- [TiMini-Print](https://github.com/Dejniel/TiMini-Print) (Apache 2.0): most of the printer catalogue and drivers
- [ESCPOS-ThermalPrinter-Android](https://github.com/DantSu/ESCPOS-ThermalPrinter-Android) (MIT): receipt printer commands
- [niimbot-web-bluetooth](https://github.com/iscarelli/niimbot-web-bluetooth) (MIT): newer NIIMBOT printers
- [Cat-Printer](https://github.com/NaitLee/Cat-Printer) (CC0 files only): extra model names
- [bwip-js](https://github.com/metafloor/bwip-js) (MIT): the table of PDF417 bar patterns

Their licences are in [`licences/`](licences/). Not connected with any printer maker. Product names belong to their owners.
