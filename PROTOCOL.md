# Thermal printer protocols

## Protocol families in `site/drivers/`

| File | Families | Reference |
|---|---|---|
| `site/drivers/cat.js` | `tiny`, `tiny_prefixed`, `v5g`, `v5x`, `v5c` (Cat / Tiny Print / Fun Print / iBleem) | Ported from [TiMini-Print](https://github.com/Dejniel/TiMini-Print) (Apache 2.0) |
| `site/drivers/escpos.js` | `receipt` (58 mm / 80 mm ESC/POS), `toprint_hprt_esc`, `instaprint_core` | [ESCPOS-ThermalPrinter-Android](https://github.com/DantSu/ESCPOS-ThermalPrinter-Android) (MIT) & TiMini-Print |
| `site/drivers/luck.js` | `luck_normal`, `luck_normal_a4` (Luck Jingle, LuJiang, QiRui) | Ported from TiMini-Print (Apache 2.0) |
| `site/drivers/labels.js` | `toprint_tspl`, `eleph_tspl`, `yk_astra_p1` (TSPL & Astra label printers) | Ported from TiMini-Print (Apache 2.0) |
| `site/drivers/pocket.js` | `phomemo_esc`, `niimbot`, `funny_lx` (Phomemo, Print Master, NIIMBOT, LX-D) | Ported from TiMini-Print (Apache 2.0). Newer NIIMBOT models follow [niimbot-web-bluetooth](https://github.com/iscarelli/niimbot-web-bluetooth) (MIT) |
| `site/drivers/yhk.js` | `yhk` (YHK mini printers) | Documented below |

---

## MX10 recipe (V5G)

Measured on a real MX10 (Olaf Mini Printer, services `ae30` and `ae3a`). The catalogue's values come from the maker's app and print pale here. `site/catalog.js` (`TUNED`) replaces them for this model only.

| | Catalogue, Normal | Recipe, Dark | What it does |
|---|---|---|---|
| Density `F2` | 130 | 200 | **This makes it dark.** By itself it took a square from half white spots to about 2% |
| Energy `AF` | 15000 | 32768 | Little by itself. With the density, fewer white spots |
| Quality `A4` | `33` | `35` | The same |
| Rows before the picture | 0 | 40 blank | Not darker. Hides a thin white line that can come about 36 rows after the start |
| Motor delay `BD` | 10 | 32 | Hardly any difference by itself |
| Feeding | `A1` | 100 blank rows to the cutter, 16 between copies | Others report that `A1` isn't always obeyed |
| Bluetooth writes | 180 bytes, cut anywhere | whole packets, at most 168 bytes | The way it was tested |
| Next job | same connection | new connection, made once the last job is on paper | Others report crashes on a second job |

`A3` answers with flags: 1 paper, 2 cover, 4 hot, 8 battery, `80` busy. `D3` gives the head's temperature: 28 to 35 °C in a 7 cm print.
It takes rows faster than it prints them and seems to hold about 16 KB of them (290 rows). Dropping the connection seems to make it forget those. Both are worked out from 6.9 cm prints that all ended at the same place, with a new connection made straight after the last answer. So the page asks again while the answer says busy, and never reconnects before 25 ms for each row have passed.
Connecting again on Windows: a connection made within about 3 seconds is often the old one. It looks fine, then drops after 1.5 to 2.5 seconds, and the next attempt works. All in all it takes 6 to 9 seconds.
There were 13 test strips on one roll. Thin white lines across came in 4 of them, with either motor delay, so their cause isn't known. The recipe had none with 40 blank rows, and one with 8.
**Print darkness test strips** on the page prints six strips: the catalogue's values, then density, energy and quality changed one at a time, all three together, and the full recipe.

---

## YHK protocol (Jieli chipset)

YHK "mini printers" (built on a Jieli chip and sold under several brands, such as the anko JLR-79430) share a simple ESC/POS-like command set with no framing or encryption, but have a critical flow-control quirk.

Unless marked otherwise, everything below was observed directly on a real unit (hardware `V1.0A`, firmware `V1.01`).

### Connections

| Transport | Details |
|---|---|
| Bluetooth LE | Advertises as `YHK-xxxx` with service `0xAF30`; prints through service `49535343-fe7d-4ae5-8fa9-9fafd205e455` |
| BLE write | `49535343-8841-43f4-a8d4-ecbe34729bb3`, up to 182 bytes per write (MTU 185) |
| BLE notify | `49535343-1e4d-4bd9-ba61-23c647249616` |
| USB | `4c4a:4155`, printer class (7), bulk OUT endpoint 2, bulk IN endpoint `0x82` |
| Bluetooth Classic | Serial Port Profile (SPP); not tested on hardware here |

All transports carry the exact same raw bytes — there is no packet framing, checksum, encryption or unlock handshake.

### Print job

| Bytes | Meaning |
|---|---|
| `1B 40` | Initialise |
| `1D 49 F0 nn` | Darkness, usually `0A`, `14` or `1E`; see below |
| `1D 49 F1 nn` | Believed to be speed. `14` and `32` changed neither the time nor the look, so it isn't sent |
| `1D 76 30 00 30 00 hL hH` + `48 × h` bytes | Raster image (`GS v 0`): 384 dots wide, leftmost dot in MSB, `1` = black |
| `0A 0A 0A 0A` | Feed past the tear bar |

Resolution is 8 dots/mm (203 dpi). Print speed is roughly 47 rows (~6 mm) per second. Consecutive `GS v 0` bands join seamlessly without visible gaps.

Darkness doesn't change the speed. On one strip printed on a nearly full battery:

| `nn` | Solid black | Battery reading just after |
|---|---|---|
| `0A` (10) | Patchy | 4.15 V |
| `0F` (15) | Slightly patchy | 4.10 V |
| `14` (20) | Even | 3.94 V |
| `1E` (30) | Even; text is boldest and dark shading starts to fill in | 3.67 V |

A QR code with 3 dots (0.375 mm) per module scanned at all four. The page uses 10, 15, 20, 25 and 30 for its five levels, with 20 as Normal.

### Status & info queries

| Bytes | Reply | Timing |
|---|---|---|
| `1E 47 03` | `HV=V1.0A,SV=V1.01,VOLT=4122mv,DPI=384,` | In order, after all previously queued bytes |
| `1D 67 53` | `err:` + 1 byte + `.` | Immediate, even while printing |
| `1D 67 69` | `public id:2506.` | In order |
| `1D 67 39` | `sn:…` | In order |
| `10 04 01` to `10 04 04` | 1 byte: `16`, `12`, `12`, `10` when idle with paper in | Not checked while printing |
| `1D 72 01` | `00` with paper in | Not checked while printing |

Error byte flags: `00` OK, `02` out of paper, `04` low battery, `10` overheated (only `00` has been observed directly; the other meanings are unconfirmed). Queries sent milliseconds apart can be coalesced into a single reply.

### Battery

The printer reports only a voltage (`VOLT=`), not a percentage. The page turns it into a rough level: 4.0 V and up is nearly full, 3.85 V three quarters, 3.74 V half, 3.6 V low. These are typical figures for a lithium cell, not measured on this printer. Above 5 V it assumes two cells and halves the reading.

- Printing pulls the voltage down (to 3.67 V on a nearly full battery at darkness 30), so readings taken during a print are ignored.
- Charging normally raises a battery's voltage, so the page shows no level over USB. On a nearly full battery the cable made only about 6 mV of difference; a low one hasn't been tried.
- **There's no known way to tell whether it's charging.** With a nearly full battery, `1E 47 03`, `1D 67 53`, `1D 67 69`, `10 04 01` to `10 04 04` and `1D 72 01` gave the same answers over Bluetooth with the USB cable in and out, apart from those few millivolts.

### Flow control

**The printer provides no back-pressure.** Over USB it accepts data as fast as the host sends it. Sending 38 KB in a single burst silently drops image data; afterwards the next USB job loses its header, Bluetooth stalls, and status replies arrive late or stop until power-cycled.

An 11 KB burst is safe. `site/drivers/yhk.js` therefore splits images into 100-row bands (4.8 KB each), appends `1E 47 03` to every band, and keeps at most two bands in flight. An 800-row USB print sent this way completes with zero dropped rows.

Over Bluetooth LE, acknowledging every write caps throughput at ~1.7 KB/s (slower than the print head). Acknowledging every 8th packet reaches ~5.5 KB/s without losing packets.

### Firmware

This project only prints: it never reads or changes the printer's firmware.

**Don't send `1B 23 23 55 50 50 47` (`ESC ##UPPG`).** It's believed to start a firmware update. It hasn't been tried and could leave the printer stuck.
