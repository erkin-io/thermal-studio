// Makes the 2D barcodes: Data Matrix, PDF417 and Aztec. Each gives { dots, width, height, rowHeight }, with one
// value per module, 1 = black, and no margin. No DOM access. codes.js calls these and explains wrong input.
// Written for this project from the published standards (ISO/IEC 16022, 15438 and 24778). Only the table of
// PDF417 bar patterns comes from elsewhere: bwip-js 4.11.4 (https://github.com/metafloor/bwip-js), Copyright
// 2011-2026 Mark Warren, and its source BWIPP 2026-05-28, Copyright 2004-2024 Terry Burton, MIT License (see
// licences/). Changed: packed as text, three characters for each pattern.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});

  const tooLong = (name) => new Error(`That’s too long for ${name}. Shorten it.`);
  const area = (width, height) => {
    const dots = new Uint8Array(width * height);
    return { dots, width, height, set: (x, y, on) => { dots[y * width + x] = on ? 1 : 0; } };
  };

  // Plain ASCII needs no announcement. Anything else goes as UTF-8, and the code says so (ECI 26), because
  // the standards otherwise expect Latin-1 and scanners would have to guess.
  const read = (text) => ({ bytes: new TextEncoder().encode(text), unicode: /[^\0-\x7f]/.test(text) });

  // ---- Shared by the three kinds

  // Reed-Solomon check values over a field of 2^bits, whose roots start at the first power.
  function binaryField(bits, polynomial) {
    const size = 1 << bits, exp = new Uint16Array(size * 2), log = new Uint16Array(size);
    for (let i = 0, v = 1; i < size - 1; i++) {
      exp[i] = exp[i + size - 1] = v;
      log[v] = i;
      v = (v << 1) ^ (v & (size >> 1) ? polynomial : 0);
    }
    const times = (a, b) => (a && b ? exp[log[a] + log[b]] : 0);
    return (data, count) => {
      const divisor = new Array(count).fill(0); // highest power first, its leading 1 left out
      divisor[count - 1] = 1;
      for (let i = 1; i <= count; i++) {
        for (let j = 0; j < count; j++) divisor[j] = times(divisor[j], exp[i]) ^ (j + 1 < count ? divisor[j + 1] : 0);
      }
      const rest = new Array(count).fill(0);
      for (const value of data) {
        const factor = value ^ rest.shift();
        rest.push(0);
        divisor.forEach((d, j) => { rest[j] ^= times(d, factor); });
      }
      return rest;
    };
  }

  // Finds the cheapest way to write a text when several alphabets can be mixed. States are alphabets.
  // step(at, state, go) offers moves: go(steps, state, price, write), all forwards. write() gives what the
  // move adds, and is only called for the moves that win. last(state) is the price of stopping there.
  function cheapest(length, states, step, last = () => 0) {
    const price = new Float64Array((length + 1) * states).fill(Infinity), from = new Array(price.length);
    price[0] = 0;
    for (let here = 0; here < length * states; here++) {
      if (price[here] === Infinity) continue;
      const at = Math.floor(here / states);
      step(at, here % states, (steps, state, cost, write) => {
        const next = (at + steps) * states + state;
        if (price[here] + cost < price[next]) { price[next] = price[here] + cost; from[next] = { here, write }; }
      });
    }
    let end = length * states;
    for (let state = 1; state < states; state++) {
      const other = length * states + state;
      if (price[other] + last(state) < price[end] + last(end % states)) end = other;
    }
    const moves = [];
    for (let i = end; i > 0; i = from[i].here) moves.unshift(from[i].write());
    return { written: moves.flat(), state: end % states };
  }

  // For alphabets that switch by a sign: latch stays in the new one, shift is for one character only.
  // An alphabet is { bits, chars, latch: { to: sign }, shift: { to: sign } }. Gives a list of [value, bits],
  // starting in the first alphabet.
  // more(at, alphabet, offer, alphabet before it) can offer other ways to write what comes next.
  function spell(chars, alphabets, more = () => {}) {
    const routes = alphabets.map((_, start) => { // the shortest chain of latches to every alphabet
      const best = { [start]: { cost: 0, signs: [] } };
      for (const _round of alphabets) for (const via in best) for (const to in alphabets[via].latch) {
        const { bits, latch } = alphabets[via], cost = best[via].cost + bits;
        if (cost < (best[to]?.cost ?? Infinity)) best[to] = { cost, signs: [...best[via].signs, [latch[to], bits]] };
      }
      return Object.entries(best);
    });
    return cheapest(chars.length, alphabets.length, (at, state, go) => {
      for (const [to, { cost, signs }] of routes[state]) {
        const { bits, chars: known, shift } = alphabets[to];
        const offer = (steps, price, write) => go(steps, +to, cost + price, () => [...signs, ...write()]);
        if (known.has(chars[at])) offer(1, bits, () => [[known.get(chars[at]), bits]]);
        for (const other in shift) {
          const a = alphabets[other];
          if (a.chars.has(chars[at])) offer(1, bits + a.bits, () => [[shift[other], bits], [a.chars.get(chars[at]), a.bits]]);
        }
        more(at, +to, offer, state);
      }
    }).written;
  }
  // The characters of an alphabet and their values, counting up from first.
  const alphabet = (first, text) => new Map(Array.from(text, (char, i) => [char, first + i]));
  const CAPITALS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", SMALL = CAPITALS.toLowerCase(), NUMBERS = "0123456789";

  // ---- Data Matrix (ECC 200)

  // Rows, columns, regions down, regions across, data bytes, check bytes, blocks.
  const DM_SQUARE = [
    [10, 10, 1, 1, 3, 5, 1], [12, 12, 1, 1, 5, 7, 1], [14, 14, 1, 1, 8, 10, 1], [16, 16, 1, 1, 12, 12, 1], [18, 18, 1, 1, 18, 14, 1],
    [20, 20, 1, 1, 22, 18, 1], [22, 22, 1, 1, 30, 20, 1], [24, 24, 1, 1, 36, 24, 1], [26, 26, 1, 1, 44, 28, 1], [32, 32, 2, 2, 62, 36, 1],
    [36, 36, 2, 2, 86, 42, 1], [40, 40, 2, 2, 114, 48, 1], [44, 44, 2, 2, 144, 56, 1], [48, 48, 2, 2, 174, 68, 1], [52, 52, 2, 2, 204, 84, 2],
    [64, 64, 4, 4, 280, 112, 2], [72, 72, 4, 4, 368, 144, 4], [80, 80, 4, 4, 456, 192, 4], [88, 88, 4, 4, 576, 224, 4], [96, 96, 4, 4, 696, 272, 4],
    [104, 104, 4, 4, 816, 336, 6], [120, 120, 6, 6, 1050, 408, 6], [132, 132, 6, 6, 1304, 496, 8], [144, 144, 6, 6, 1558, 620, 10],
  ];
  const DM_WIDE = [
    [8, 18, 1, 1, 5, 7, 1], [8, 32, 1, 2, 10, 11, 1], [12, 26, 1, 1, 16, 14, 1], [12, 36, 1, 2, 22, 18, 1], [16, 36, 1, 2, 32, 24, 1], [16, 48, 1, 2, 49, 28, 1],
  ];
  const dmCheck = binaryField(8, 0x12d);

  // The values that letters take in the C40 (capitals) and Text (small letters) alphabets, three to two bytes.
  function dmLetters(byte, small) {
    if (small && byte >= 65 && byte <= 90) return [2, byte - 64];
    if (small && byte >= 97 && byte <= 122) byte -= 32;
    else if (small && byte === 96) return [2, 0];
    if (byte === 32) return [3];
    if (byte >= 48 && byte <= 57) return [byte - 44];
    if (byte >= 65 && byte <= 90) return [byte - 51];
    if (byte < 32) return [0, byte];
    if (byte <= 47) return [1, byte - 33];
    if (byte <= 64) return [1, byte - 43];
    if (byte <= 95) return [1, byte - 69];
    return [2, byte - 96];
  }

  // Picks between ASCII, C40, Text and plain bytes. States: 0 ASCII, 1 to 3 C40 and 4 to 6 Text, by how many
  // values of a group of three are waiting. Only a full group may switch back.
  function dmBytes({ bytes, unicode }) {
    const digit = (i) => bytes[i] >= 48 && bytes[i] <= 57;
    const { written, state } = cheapest(bytes.length, 7, (at, state, go) => {
      const letters = (set, waiting, cost, signs) => {
        if (bytes[at] > 127) return;
        const values = dmLetters(bytes[at], set === 4), total = waiting + values.length;
        const pairs = Math.ceil(total / 3) - Math.ceil(waiting / 3);
        go(1, set + (total % 3), cost + pairs * 2, () => [...signs, ...values.map((value) => ({ value }))]);
      };
      const plain = (cost, signs) => {
        if (digit(at) && digit(at + 1)) go(2, 0, cost + 1, () => [...signs, 130 + (bytes[at] - 48) * 10 + bytes[at + 1] - 48]);
        if (bytes[at] < 128) go(1, 0, cost + 1, () => [...signs, bytes[at] + 1]);
        else go(1, 0, cost + 2, () => [...signs, 235, bytes[at] - 127]);
        letters(1, 0, cost + 1, [...signs, 230]);
        letters(4, 0, cost + 1, [...signs, 239]);
        // ASCII is as short as plain bytes, so those only make sense from one accented byte to another.
        if (bytes[at] > 127) for (let run = 1; at + run <= bytes.length && run <= 1555; run++) {
          if (bytes[at + run - 1] > 127) go(run, 0, cost + run + (run < 250 ? 2 : 3), () => [
            ...signs, 231, ...[...(run < 250 ? [run] : [249 + Math.floor(run / 250), run % 250]), ...bytes.subarray(at, at + run)].map((scramble) => ({ scramble })),
          ]);
        }
      };
      if (state === 0) plain(0, []);
      else {
        const set = state < 4 ? 1 : 4;
        letters(set, state - set, 0, []);
        if (state === set) plain(1, [254]);
      }
    }, (state) => (state === 0 ? 0 : state === 1 || state === 4 ? 1 : Infinity));
    if (state) written.push(254);

    const out = unicode ? [241, 27] : [];
    let group = [];
    for (const item of written) {
      if (typeof item === "number") out.push(item);
      else if ("scramble" in item) out.push((item.scramble + ((149 * (out.length + 1)) % 255) + 1) % 256);
      else if (group.push(item.value) === 3) {
        const value = group[0] * 1600 + group[1] * 40 + group[2] + 1;
        out.push(value >> 8, value & 255);
        group = [];
      }
    }
    return out;
  }

  // Which bit goes where: each byte is a small L shape, and they run up and down the diagonals.
  // Gives byte * 8 + bit for every module, or -1 for the two pairs of spare modules in the corner.
  function dmPlaces(rows, cols) {
    const places = new Int32Array(rows * cols).fill(-1);
    const put = (row, col, byte, bit) => {
      if (row < 0) { row += rows; col += 4 - ((rows + 4) % 8); }
      if (col < 0) { col += cols; row += 4 - ((cols + 4) % 8); }
      places[row * cols + col] = byte * 8 + bit;
    };
    const shape = (byte, spots) => spots.forEach(([row, col], bit) => put(row, col, byte, bit));
    const usual = (r, c, byte) => shape(byte, [[r - 2, c - 2], [r - 2, c - 1], [r - 1, c - 2], [r - 1, c - 1], [r - 1, c], [r, c - 2], [r, c - 1], [r, c]]);
    const R = rows, C = cols;
    let byte = 0, row = 4, col = 0;
    do {
      if (row === R && col === 0) shape(byte++, [[R - 1, 0], [R - 1, 1], [R - 1, 2], [0, C - 2], [0, C - 1], [1, C - 1], [2, C - 1], [3, C - 1]]);
      if (row === R - 2 && col === 0 && C % 4) shape(byte++, [[R - 3, 0], [R - 2, 0], [R - 1, 0], [0, C - 4], [0, C - 3], [0, C - 2], [0, C - 1], [1, C - 1]]);
      if (row === R - 2 && col === 0 && C % 8 === 4) shape(byte++, [[R - 3, 0], [R - 2, 0], [R - 1, 0], [0, C - 2], [0, C - 1], [1, C - 1], [2, C - 1], [3, C - 1]]);
      if (row === R + 4 && col === 2 && C % 8 === 0) shape(byte++, [[R - 1, 0], [R - 1, C - 1], [0, C - 3], [0, C - 2], [0, C - 1], [1, C - 3], [1, C - 2], [1, C - 1]]);
      do {
        if (row < R && col >= 0 && places[row * C + col] < 0) usual(row, col, byte++);
        row -= 2; col += 2;
      } while (row >= 0 && col < C);
      row += 1; col += 3;
      do {
        if (row >= 0 && col < C && places[row * C + col] < 0) usual(row, col, byte++);
        row += 2; col -= 2;
      } while (row < R && col >= 0);
      row += 3; col += 1;
    } while (row < R || col < C);
    return places;
  }

  function dataMatrix(text, sizes) {
    const data = dmBytes(read(text));
    const size = sizes.find((s) => s[4] >= data.length);
    if (!size) throw sizes === DM_WIDE ? new Error("That’s too long for a wide Data Matrix. Shorten it, or use the square one.") : tooLong("a Data Matrix");
    const [rows, cols, down, across, room, checks, blocks] = size;
    if (data.length < room) data.push(129);
    while (data.length < room) {
      const filler = 130 + ((149 * (data.length + 1)) % 253);
      data.push(filler > 254 ? filler - 254 : filler);
    }
    const stream = [...data];
    for (let b = 0; b < blocks; b++) {
      const check = dmCheck(data.filter((_, i) => i % blocks === b), checks / blocks);
      // The biggest size has uneven blocks, so the check bytes go on where the data stopped.
      for (let i = room; i < room + checks; i++) if (i % blocks === b) stream[i] = check[Math.floor((i - room) / blocks)];
    }

    // Every region has a solid left and bottom edge, and a dotted top and right one.
    const page = area(cols, rows), high = rows / down, wide = cols / across;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const ry = y % high, rx = x % wide;
      if (rx === 0 || ry === high - 1) page.set(x, y, 1);
      else if (ry === 0) page.set(x, y, rx % 2 === 0);
      else if (rx === wide - 1) page.set(x, y, ry % 2);
    }
    const innerRows = rows - down * 2, innerCols = cols - across * 2;
    dmPlaces(innerRows, innerCols).forEach((place, i) => {
      const r = Math.floor(i / innerCols), c = i % innerCols;
      const on = place >= 0 ? (stream[place >> 3] >> (7 - (place & 7))) & 1 : (innerRows - r) % 2 === (innerCols - c) % 2;
      page.set(c + 1 + 2 * Math.floor(c / (wide - 2)), r + 1 + 2 * Math.floor(r / (high - 2)), on);
    });
    return { dots: page.dots, width: cols, height: rows, rowHeight: 1 };
  }

  // ---- PDF417

  // The bars of the 929 values, a set for each row in turn: 17 modules, of which the first is always black
  // and the last always white. The 15 between are three digits in base 32.
  const PDF_BARS = [
    "qn0tbouluqjgt9sukvl30qhol1ga10l0oa0gln0qrotduljgqpstcvb30lhob1gbn0lroqtubjglpsqsvbholoubroltubpslsvbtuuntqbgt5suivkj0q9ot4ukhgq8s910" +
    "kgoq8e90gkgc908krgqdst6v9j0kpoqcu9hgkosqcf9gokoe9rgktsqev9poksu9osksf9tskuv9su9sfkb0q5ot2uk9gq4st2f8h0k8oq4e8ggk8c8g88g48r0kdoq6u8pg" +
    "kcsq6f8ookce8oc8o68tokeu8sskef8se8uuk5gq2st1f890k4oq2e88gk4cq27888k46884k438dgk6sq3f8cok6e8cck678c68c3k7f8e7850k2oq1e84gk2cq17848k26" +
    "844k2384286o86c86682gq0nk16k13821pbgslsuavij0p9oskuihgp8sskf510igo50girgpdssmv5j0ipopcu5hgios5go5gc5rgitspev5poisu5os5oe5tsiuv5su5uv" +
    "rb0tlouqur9gtksuqfmh0r8otkemggr8ctk7mg8r86ib0p5osiumr0i9gp4ssifmpgrcstmfdh04ggi8cp47dggmocdg84r0idop6udr04pgicsp6fdpgmssrefdoo4ocdoc" +
    "4toieudto4ssiefdssmufdse4uuduu4ufdufr5gtisupfm90r4otiem8gr4cti7m88r46m84m82i5gp2sshfmdgi4op2ecp048gr6ep27cog488i46co8mc6i434824dgi6s" +
    "p3fctg4coi6ecsomeei67csc4c64c34esi7fcus4eecue4e7cu7cvfm50r2othem4gr2cth7m48r26m44r23m42m41450i2op1ecd044gi2cp17ccgm6cr37cc8444i23cc4" +
    "m63cc246oi3eceo46ci37cecm77ce6463ce3cfecf7m2gr1ctgnm28r16m24r13m22m2142gi1cp0nc6g428i16c68m36i13c64422c6242143cc7cc76c73r0mr0jm11i0m" +
    "414c34c32c31hb0olosauh9goks2h0h8ooke2ggh8c2g82g42r0hdoomu2pghcsomf2oohce2oc2o62toheu2sshef2se2uu2ufplgsqsudfj90pkosqej8gpkcsq7j88pk6" +
    "j84pk3h5goiss9fjdgh4ooie6p028gpmeoi76ogjcch466o82846o42dgh6sojf6tg2copnf6sojeeh676sc2c66s62esh7f6us2ee6ue2e72ff6vfrl0tqouterkgtqcut7" +
    "rk8tq6rk4tq3rk2j50piospend0j4gtresp7ncgrmctr7nc8j44pi3nc4rm3j41250h2oohe6d024gh2coh7et06cgj6cpj7esgnecrn7h23es86c4j63es424126oh3e6eo" +
    "26ch37euo6ecj77eucnf72636e327e6fe277eve6f7rigtpcusnri8tp6ri4tp3ri2ri1j2gphcsonn6gj28tpnn68rj6ph3n64j22n62j21n6122gh1cogn66g228h16eeg" +
    "668j36h13ee8n76222ee466222166123ch1n67c236efc676233ef667323nefnrh8tomrh4tojrh2rh1j18pgmn38j14pgjn34rhjn32j11n31218h0m638214h0je78634" +
    "j1je74n3j211e72631e7163me7me7jtobrghpgbj0ij0h20k61ke3k20h61hglg190gko18ggkcoa7188gk6184gk31dggmsobf1cogme1ccgm71c61c31esgnf1ee1e71ff" +
    "hl0oqosdehkgoqchk8oq6hk4oq3hk2150gioo9e3d014goreo973cghmcor73c8144gi33c4hm314116ogje3eo16cgj73echn73e616317e3fe1773f7pqgstcuenpq8st6" +
    "pq4st3pq2pq1higopcjmghi8op6jm8pr6op3jm4hi2jm2hi1jm112gghc36g128opn7eg368hj6gh37e8jn61227e436212136113cghn37c1367fc3761337f637313n37n" +
    "7fntt8uumtt4uujtt2tt1pp8ssmrr8ttmssjrr4ttjrr2pp1rr1hh8oomjj8hh4oojnn8jj4ppjnn4rrjhh1nn2jj1nn1118ggm338114ggj778334hhjff8774jjj111ff4" +
    "nnj331ff211m33m11j77m33jffm77jffjtskuubtsitshpokssbrpktsrrpipohrphhgkoobjhkhginjkjhihghnjijhhnjh10kggb31khgr73k31i10hf7k73i31hf7i73h" +
    "f7h31rf7rts9roqropjgqnhqnhp30q71qf3qf3p0l00kggac0k80k40k20mo0mc0m60m30ne0n7gqggq8od6gq4od3gq2gq10igg9c1mggrcg961m8gr61m4gr31m20i11m1" +
    "0jcg9n1ncgrn1n60j31n30jn1nnot8ot4ot2ot1gp8hr8otmocjhr4otjhr2gp1hr10h81j80h4g8j3n81j40h23n41j20h13n21j10hm1jm0hj3nm1jj3njsuksuisuhosk" +
    "ptksurptioshpthgokocbhpkosrjrkhpigohjrihphjrh0gkg8b1hkgor3jk1hi0gh7nk3ji1hh7ni3jh0gr1hr3jr7nruvauv9suatuqsu9tuposapsqos9rtqpsprtpgoa" +
    "hoqgo9jpqhopnrq",
    "ulgvast90ukovaet8gukcva7t88uk6t84uk3t82tdgumsvbfqp0tcoumeqogtccum7qo8tc6qo4tc3qo2qtgtesunflp0qsoteelogqscte7lo8qs6lo4qs3lo2ltgqustff" +
    "bp0lsoqueboglscqu7bo8ls6bo4ls3btglusqvfbsoluebsclu7bs6buslvfbuebu7t50uiov9et4guicv97t48ui6t44ui3t42t41qd0t6oujeqcgt6cuj7qc8t66qc4t63" +
    "qc2qc1kt0qeot7eksgqect77ks8qe6ks4qe3ks2ks19t0kuoqfe9sgkucqf79s8ku69s4ku39s29uokve9uckv79u69u39ve9v7t2guhcv8nt28uh6t24uh3t22t21q6gt3c" +
    "uhnq68t36q64t33q62q61kegq7ct3nke8q76ke4q73ke2ke18ugkfcq7n8u8kf68u4kf38u28u18vckfn8v68v38vnt18ugmt14ugjt12t11q38t1mq34t1jq32q31k78q3m" +
    "k74q3jk72k718f8k7m8f4k7j8f28f18fm8fjt0kugbt0it0hq1kt0rq1iq1hk3kq1rk3ik3h87kk3r87i87ht0at09q0qq0pk1qk1psl0uaov5eskguacv57sk8ua6sk4ua3" +
    "sk2sk1pd0smoubepcgsmcub7pc8sm6pc4sm3pc2pc1it0peosneisgpecsn7is8pe6is4pe3is2is15t0iuopfe5sgiucpf75s8iu65s4iu35s25uoive5uciv75u65u35ve" +
    "5v7uqgvdcdfouq8vd6d7suq4vd3d3uuq2uq1sigu9cv4ntmgsi8vdntm8ur6u93tm4si2tm2si1tm1p6gsjcu9nregp68sj6re8tn6sj3re4p62re2p61re1iegp7csjnmug" +
    "ie8p76mu8rf6p73mu4ie2mu2ie1mu14ugifcp7ndug4u8if6du8mv6if3du44u2du24u14vcifndvc4v6dv64v3dv34vnup8vcmcnsup4vcjcjuup2chvup1sh8u8mtj8sh4" +
    "u8jtj4upjtj2sh1tj1p38shmr78p34shjr74tjjr72p31r71i78p3mmf8i74p3jmf4r7jmf2i71mf14f8i7mcv84f4i7jcv4mfjcv24f1cv14fmcvm4fjcvjuokvcbcbuuoi" +
    "c9vuohsgku8bthkuorthisghthhp1ksgrr3kp1ir3ip1hr3hi3kp1rm7kr3rm7ii3hm7h47ki3rcfk47icfi47hcfh47rcfruoac5vuo9sgatgqsg9tgpp0qr1qp0pr1pi1q" +
    "m3qi1pm3p43qc7q43pc7puo5sg5tgdp0dr0ti0tm1tsagu5cv2nsa8u56sa4u53sa2sa1omgsbcu5nom8sb6om4sb3om2om1hegoncsbnhe8on6he4on3he2he12ughfconn" +
    "2u8hf62u4hf32u22u12vchfn2v62v32vnud8v6m6nsud4v6j6juud26hvud1s98u4msr8s94u4jsr4udjsr2s91sr1oj8s9mpn8oj4s9jpn4srjpn2oj1pn1h78ojmjf8h74" +
    "ojjjf4pnjjf2h71jf12f8h7m6v82f4h7j6v4jfj6v22f16v12fm6vm2fj6vjvekenonbuveiejsn9vvehehuegvuckv6b6buutkvereru69vutiuchepvuths8ku4bspks8i" +
    "trkutrs8htrisphtrhohks8rpjkohirnkpjiohhrnipjhrnhh3kohrj7kh3infkj7ih3hnfij7hnfh27kh3r6fk27ievk6fi27hevi6fhevh27r6frveaebsn5vve9e9ue8v" +
    "uca65vusquc9edvusps8asoqs89tpqsoptppogqphqogprjqphprjph1qj3qh1pn7qj3pn7p23q67q23pefq67pefpve5e5ue4vuc5usds85sodtotogdpgtrhth0tj1tn3t" +
    "21t63te7te2vs58u2ms54u2js52s51ob8s5mob4s5job2ob1gn8obmgn4objgn2gn11f8gnm1f4gnj1f21f11fm1fju6kv3b3buu6i39vu6hs4ku2bsdks4isdis4hsdho9k" +
    "s4rorko9iorio9horhgjko9rhnkgjihnigjhhnh17kgjr3fk17i3fi17h3fh17r3frv7a7bsjlvv7979u78vu6a35vuequ697dvueps4ascqs49stqscpstpo8qopqo8pprq" +
    "oppprpghqhjqghpjnqhjpjnp13q37q13p7fq37p7fpfbonluf9snkvf8uf8fv7575uvfdfdu74vfcvu65ueduuts45scdsstttto8dootpptrrtggthhtjjtnnt11t33t77t" +
    "f5snivf4uf4f72vf6vf2uf2ff1fs2ks2is2ho5ks2ro5io5hgbko5rgbigbh0nkgbr0ni0nh0nru3a1lvu39s2as6qs29s6po4qodqo4podpg9qgrqg9pgrp0jq1nq0jp1np" +
    "v3l3lu3kvu35u7ds25s6dseto4doctottg8tgpthrt0ht1jt3nt7lsjqv7ku7kf3iv7mvflonqufksnqffkefk77iufmu7iffmffisnpffiefi77hffjffhefh7fgno2qo2p" +
    "g5qg5p0bq0bps3do2do6tg4tgdt09t0rt1qv3qu3qf7qsjtf7qe7q73pf7rffqontefqcnt7fq6fq37pefre7p7fr7fpcnsnfp6fp37onfpnfomfoj1tf3te3t77tcjun7t6" +
    "7t33sn7tn7sm7sj",
    "lfgqnsaf0l7oqjua7gl3sqhva3ol1ua1svb8bfglnsvb4b7oljuvb2b3slhvvb1b1uun8vbmbnsun4vbjbjuun2bhvun1tf8unmtf4unjtf2tf1qv8tfmqv4tfjqv2qv1lv8" +
    "qvmlv4qvjlv29f0knoqbu97gkjsq9v93okhu91skgv90uv9k9nokruv9i9jskpvv9h9hu9gvujkv9r9ruuji9pvujht7kujrt7it7hqfkt7rqfiqfhkvkqfrkvikvh8ngkbs" +
    "q5v8jok9u8hsk8v8gu8gfv8q8rskdvv8p8pu8ovuhq8tvuhpt3qt3pq7qq7pkfqkfp8bok5u89sk4v88u88fv8d8du8cvugtt1tq3t85sk2v84u84f86v82u82f5f0inopbu" +
    "57gijsp9v53oihu51sigv50uv5k5noiruv5i5jsipvv5h5hu5gvubkv5r5ruubi5pvubhsnkubrsnisnhpfksnrpfipfhivkpfriviivhmngrbstlvd70mjor9ud3gmhsr8v" +
    "d1omgud0smgfd0e4ngibsp5vdng4joi9udjompui8vdhs4gudgu4gfdgfv4q4rsidvvdqv4pdrs4puvdpdpu4ovdovu9q4tvurqu9pdtvurpsjqtnqsjptnpp7qrfqp7prfp" +
    "ifqifpcn0mbor5ucjgm9sr4vchom8ucgsm8fcgecg74boi5ucro49si4vcpsmcvcou48fcofv4d4duvctctu4cvcsvu8tuptshttjtp3tr7ti7tcbgm5sr2vc9om4uc8sm4f" +
    "c8ec8745si2vcds44uccu44fccf46vcevc5om2uc4sm2fc4ec4742uc6u42fc6fc2sm1fc2ec2741fc3fc1ec172nghbsolv2joh9u2hsh8v2gu2gfv2q2rshdvv2p2pu2ov" +
    "u5q2tvu5psbqsbponqonphfqhfp6n0jboplu6jgj9spkv6hoj8u6gsj8f6ge6g72boh5u6ro29sh4v6psjcv6ou28f6ofv2d2duv6t6tu2cv6svu4tudts9tsrtojtpnth7t" +
    "nbgrlstqvej0n9orkuehgn8srkfegon8eegcn87eg66bgj5spiverg69oj4ueponcuj4feos68eeoe687eo725sh2v6ds24uets6cu24fesu6cfesf26v6eveuveb0n5oriu" +
    "e9gn4srife8on4ee8cn47e86e8365oj2uedo64sj2fecsn6fece647ec722u66u22feeu66feefe5gn2srhfe4on2ee4cn27e46e4362sj1fe6s62ee6e627e6721f63fe7f" +
    "e2on1ee2cn17e26e2361ee3e617e37e1cn0ne16e1360ne1ne0me0j1boglu19sgkv18u18f1du1cvu2ts5tobtgnt3bghlsoqv39ohku38shkf38e38715sgiv3ds14u3cu" +
    "14f3cf16v3ev7b0jlopqu79gjkspqf78ojke78cjk778678335ohiu7do34shif7cs34e7ce3477c712u36u12f7eu36f7efnlgrqsttff90nkorqef8gnkcrq7f88nk6f84" +
    "nk3f8275gjisppffdg74ojiefconmeji7fcc746fc6743fc332shhf76s32efes76e327fee767fe711f33f77fffff50niorpef4gnicrp7f48ni6f44ni3f42f4172ojhe" +
    "f6o72cjh7f6cnj7f66723f6331e73e317f7e737f77f2gnhcronf28nh6f24nh3f22f2171cjgnf3c716f36713f3330n71nf3nf18ngmf14ngjf12f1170mf1m70jf1jf0k" +
    "ngbf0if0h70bf0r0lsgav0ku0kf0mv1logqu1ksgqf1ke1k70iu1mu0if1mf3lghqsotf3kohqe3kchq73k63k31isgpf3ms1ie3me1i73m70hf1jf3nf7l0jqopte7kgjqc" +
    "pt77k8jq67k4jq37k27k13iohpe7mo3ichp77mcjr77m63i37m31he3je1h77ne3j77n7nqgrtctunnq8rt6nq4rt3nq2nq17igjpcpsnfmg7i8jp6fm8nr6jp3fm47i2fm2" +
    "7i1fm13hchon7jc3h6fnc7j63h3fn67j3fn31gn3hn7jnfnnnp8rsmnp4rsjnp2np17h8jomfj87h4jojfj4npjfj27h1fj13gm7hm3gjfjm7hjfjjnokrsbnoinoh7gkjob" +
    "fhk7gifhi7ghfhh3gb7grfhrnoano97gafgq7g9fgp0au0af0qsgdf0qe0q709f0rf1qogte1qcgt71q61q30pe1re0p71r73qghtcoun3q8ht63q4ht33q23q11pcgsn3rc" +
    "htn3r61p33r30on1pn3rnjt8pumjt4pujjt2jt13p8hsm7r8jtmhsj7r43p27r23p17r11om3pm1oj7rm3pj7rjruktvbruiruhjskpubntkjsintijshnth3okhsb7pk3oi" +
    "frk7pi3ohfri7phfrh1ob3or7prfrrruaru9jsansqjs9nsp3oa7oq3o9fpq7opfppru5js5nsd3o57odfot0de0d70tcgen0t60t30cn0tn1t8gum1t4guj1t21t10sm1tm" +
    "0sj1tjhukovbhuihuh1skgub3tkhur3ti1sh3th0sb1sr3trpvapv9huajuqhu9jup1sa3sq1s97tq3sp7tppv5hu5jud1s53sd7st0em0ej0ukgfb0ui0uh0eb0urgvagv9" +
    "0ua1uq0u91upovl",
  ];
  const PDF_TEXT = [
    { bits: 1, chars: alphabet(0, `${CAPITALS} `), latch: { 1: 27, 2: 28 }, shift: { 3: 29 } },
    { bits: 1, chars: alphabet(0, `${SMALL} `), latch: { 2: 28 }, shift: { 0: 27, 3: 29 } },
    { bits: 1, chars: alphabet(0, `${NUMBERS}&\r\t,:#-.$/+%*=^`).set(" ", 26), latch: { 3: 25, 1: 27, 0: 28 }, shift: { 3: 29 } },
    { bits: 1, chars: alphabet(0, ";<>@[\\]_`~!\r\t,:\n-.$/\"|*()?{}'"), latch: { 0: 29 }, shift: {} },
  ];
  const PDF_READABLE = /^[\t\n\r -~]+$/;

  function pdfWords({ bytes, unicode }, text) {
    const plain = [];
    for (let i = 0; i < bytes.length; i += 6) {
      if (i + 6 > bytes.length) plain.push(...bytes.subarray(i));
      else plain.push(...base900(bytes.subarray(i, i + 6).reduce((n, b) => n * 256n + BigInt(b), 0n), 5));
    }
    plain.unshift(...(unicode ? [927, 26] : []), bytes.length % 6 ? 901 : 924);
    if (!PDF_READABLE.test(text)) return plain;

    const words = [];
    text.split(/(\d{13,})/).forEach((part, i) => {
      if (!part) return;
      if (i % 2) {
        words.push(902);
        for (const digits of part.match(/\d{1,44}/g)) words.push(...base900(BigInt(`1${digits}`), Math.floor(digits.length / 3) + 1));
      } else {
        if (words.length) words.push(900);
        const values = spell([...part], PDF_TEXT).map(([value]) => value);
        if (values.length % 2) values.push(29);
        for (let j = 0; j < values.length; j += 2) words.push(values[j] * 30 + values[j + 1]);
      }
    });
    return words.length <= plain.length ? words : plain;
  }
  function base900(value, count) {
    const words = new Array(count);
    for (let i = count - 1; i >= 0; i--) { words[i] = Number(value % 900n); value /= 900n; }
    return words;
  }

  // Reed-Solomon again, but this one counts in ordinary numbers up to 929.
  function pdfCheck(data, count) {
    const divisor = [1]; // highest power first
    for (let i = 0, root = 3; i < count; i++, root = (root * 3) % 929) {
      divisor.push(0);
      for (let j = divisor.length - 1; j > 0; j--) divisor[j] = (divisor[j] + (929 - root) * divisor[j - 1]) % 929;
    }
    const rest = new Array(count).fill(0);
    for (const value of data) {
      const factor = (value + rest.shift()) % 929;
      rest.push(0);
      for (let j = 0; j < count; j++) rest[j] = (rest[j] + (929 - factor) * divisor[j + 1]) % 929;
    }
    return rest.map((value) => (929 - value) % 929);
  }

  // columns: 1 to 30 columns of data. Left out, it's 2 to 7, as few as give a low and wide shape. Seven are
  // 188 modules, which is still 2 dots each on 48 mm paper.
  function pdf417(text, { columns } = {}) {
    const data = pdfWords(read(text), text);
    const level = data.length <= 40 ? 2 : data.length <= 160 ? 3 : data.length <= 320 ? 4 : 5;
    const checks = 2 << level, need = data.length + 1 + checks;
    const rowsFor = (cols) => Math.max(6, Math.ceil(need / cols)); // 3 are allowed, but some scanners miss those
    let cols = columns ?? 2;
    if (!columns) while (cols < 7 && rowsFor(cols) * 3 > (cols * 17 + 69) * 0.7) cols++;
    const rows = rowsFor(cols);
    if (rows > 90 || rows * cols > 928) throw tooLong("this PDF417 code");
    while (data.length < rows * cols - checks - 1) data.push(900);
    data.unshift(data.length + 1);
    data.push(...pdfCheck(data, checks));

    const page = area(cols * 17 + 69, rows);
    for (let row = 0; row < rows; row++) {
      const set = row % 3, about = [Math.floor((rows - 1) / 3), level * 3 + ((rows - 1) % 3), cols - 1];
      const bars = (value) => (0x10000 | (parseInt(PDF_BARS[set].substr(value * 3, 3), 32) << 1)).toString(2);
      const side = (what) => bars(30 * Math.floor(row / 3) + about[what % 3]);
      const line = `11111111010101000${side(set)}${data.slice(row * cols, (row + 1) * cols).map(bars).join("")}${side(set + 2)}111111101000101001`;
      for (let x = 0; x < line.length; x++) page.set(x, row, line[x] === "1");
    }
    return { dots: page.dots, width: page.width, height: rows, rowHeight: 3 };
  }

  // ---- Aztec

  // Capitals, small letters, mixed, punctuation, digits. The binary sign is 31 in the first three.
  const AZTEC_TEXT = [
    { bits: 5, chars: alphabet(1, ` ${CAPITALS}`), latch: { 1: 28, 2: 29, 4: 30 }, shift: { 3: 0 } },
    { bits: 5, chars: alphabet(1, ` ${SMALL}`), latch: { 2: 29, 4: 30 }, shift: { 0: 28, 3: 0 } },
    {
      bits: 5, latch: { 1: 28, 0: 29, 3: 30 }, shift: { 3: 0 },
      chars: alphabet(1, " \x01\x02\x03\x04\x05\x06\x07\b\t\n\v\f\r\x1b\x1c\x1d\x1e\x1f@\\^_`|~\x7f"),
    },
    { bits: 5, chars: alphabet(6, "!\"#$%&'()*+,-./:;<=>?[]{}").set("\r", 1), latch: { 0: 31 }, shift: {} },
    { bits: 4, chars: alphabet(1, ` ${NUMBERS},.`), latch: { 0: 14 }, shift: { 0: 15, 3: 0 } },
  ];
  const AZTEC_PAIRS = { "\r\n": 2, ". ": 3, ", ": 4, ": ": 5 };
  const AZTEC_FIELDS = { 4: 0x13, 6: 0x43, 8: 0x12d, 10: 0x409, 12: 0x1069 };
  const aztecCheck = {}; // made when first needed
  const checkWords = (words, count, bits) => (aztecCheck[bits] ??= binaryField(bits, AZTEC_FIELDS[bits]))(words, count);

  function aztecBits({ bytes, unicode }) {
    const chars = Array.from(bytes, (b) => String.fromCharCode(b));
    // Plain bytes never pay off for 20 characters in a row from one alphabet, so don't try longer
    // ones. Nor more than 256 at once: that's hardly shorter, and a long text would take seconds.
    const until = new Array(bytes.length + 1).fill(bytes.length), row = AZTEC_TEXT.map(() => 0);
    for (let i = bytes.length - 1; i >= 0; i--) {
      AZTEC_TEXT.forEach((a, j) => { row[j] = a.chars.has(chars[i]) ? row[j] + 1 : 0; });
      until[i] = Math.max(...row) >= 20 ? i + 20 : until[i + 1];
    }
    const items = spell(chars, AZTEC_TEXT, (at, state, offer, before) => {
      const pair = AZTEC_PAIRS[chars[at] + chars[at + 1]];
      if (pair && state === 3) offer(2, 5, () => [[pair, 5]]);
      if (pair && state !== 3) offer(2, AZTEC_TEXT[state].bits + 5, () => [[0, AZTEC_TEXT[state].bits], [pair, 5]]);
      // The first three have the sign for plain bytes. From the others, going to capitals first is the shortest.
      if (state === (before < 3 ? before : 0)) for (let run = 1; run <= Math.min(until[at] - at, 256); run++) {
        offer(run, (run < 32 ? 10 : 21) + run * 8, () => [[31, 5], ...(run < 32 ? [[run, 5]] : [[0, 5], [run - 31, 11]]), ...Array.from(bytes.subarray(at, at + run), (b) => [b, 8])]);
      }
    });
    if (unicode) items.unshift([0, 5], [0, 5], [2, 3], [4, 4], [8, 4]); // the sign for "26", which means UTF-8
    return items.map(([value, bits]) => value.toString(2).padStart(bits, "0")).join("");
  }

  // Words of all black or all white would confuse a scanner, so those get an opposite last bit.
  function aztecWords(message, bits) {
    const words = [], ones = (1 << bits) - 1;
    for (let at = 0; at < message.length;) {
      const word = parseInt(message.slice(at, at + bits).padEnd(bits, "1"), 2), start = word | 1;
      if (start === ones || start === 1) { words.push(start === 1 ? 1 : ones - 1); at += bits - 1; } else { words.push(word); at += bits; }
    }
    return words;
  }

  function aztec(text) {
    const source = read(text);
    if (source.bytes.length > 3832) throw tooLong("an Aztec code"); // the most digits it can hold
    const message = aztecBits(source);
    // Small ones have up to 4 layers around a small centre, the others up to 32.
    let fit = null;
    for (let i = 1; i <= 36 && !fit; i++) {
      const compact = i <= 4, layers = compact ? i : i - 4;
      if (!compact && layers < 4) continue; // no bigger than a small one, and holds less
      const total = ((compact ? 88 : 112) + 16 * layers) * layers, bits = layers <= 2 ? 6 : layers <= 8 ? 8 : layers <= 22 ? 10 : 12;
      const words = aztecWords(message, bits), room = Math.floor(total / bits);
      if (words.length + Math.ceil(words.length * 0.25) + 3 <= room && words.length <= (compact ? 64 : 2048)) fit = { compact, layers, total, bits, words, room };
    }
    if (!fit) throw tooLong("an Aztec code");
    const { compact, layers, total, bits, words, room } = fit;
    const binary = (list, width) => list.map((w) => w.toString(2).padStart(width, "0")).join("");
    const stream = "0".repeat(total % bits) + binary([...words, ...checkWords(words, room - words.length, bits)], bits);

    // Big ones have a grid of dotted lines every 16 modules from the centre, which the message steps over.
    const core = compact ? 5 : 7, plain = core * 2 + 1 + (compact ? 0 : -1) + layers * 4; // width without the grid
    const steps = compact ? 0 : Math.floor((plain / 2 - 1) / 15), size = plain + (compact ? 0 : 1 + 2 * steps), centre = (size - 1) / 2;
    const page = area(size, size);
    // From a place counted without the grid to one with it.
    const over = (i) => {
      if (compact) return i;
      const far = i < plain / 2 ? plain / 2 - 1 - i : i - plain / 2; // 0 is next to the centre line
      const out = far + 1 + Math.floor(far / 15);
      return i < plain / 2 ? centre - out : centre + out;
    };
    // Calls draw for the same spot on all four sides, turning clockwise.
    const around = (x, y, width, draw) => { for (let side = 0; side < 4; side++) { draw(x, y, side); [x, y] = [width - 1 - y, x]; } };

    if (!compact) for (let k = 0; k < size; k++) for (let line = centre % 16; line < size; line += 16) {
      if ((k - centre) % 2 === 0) { page.set(line, k, 1); page.set(k, line, 1); }
    }
    // Each layer is two modules thick. Its bits run along the four sides in turn, a pair at a time.
    let from = 0;
    for (let layer = 0; layer < layers; layer++) {
      const long = plain - 4 * layer - 2; // pairs on a side
      for (let j = 0; j < long; j++) for (let k = 0; k < 2; k++) {
        around(layer * 2 + k, layer * 2 + j, plain, (x, y, side) => {
          // Turned the other way round: left, bottom, right, top.
          const at = from + ((4 - side) % 4) * long * 2 + j * 2 + k;
          page.set(over(x), over(y), stream[at] === "1");
        });
      }
      from += long * 8;
    }
    // The bull's eye, and marks at its corners that tell which way is up.
    for (let y = -core; y <= core; y++) for (let x = -core; x <= core; x++) {
      page.set(centre + x, centre + y, Math.max(Math.abs(x), Math.abs(y)) < core && Math.max(Math.abs(x), Math.abs(y)) % 2 === 0);
    }
    for (const [x, y] of [[-core, -core], [1 - core, -core], [-core, 1 - core], [core, -core], [core, 1 - core], [core, core - 1]]) page.set(centre + x, centre + y, 1);
    // Around it, how many layers and words there are, with check words.
    const about = compact ? ((layers - 1) << 6) | (words.length - 1) : ((layers - 1) << 11) | (words.length - 1);
    const heads = binary([about], compact ? 8 : 16).match(/.{4}/g).map((b) => parseInt(b, 2));
    const head = binary([...heads, ...checkWords(heads, compact ? 5 : 6, 4)], 4);
    const long = head.length / 4;
    for (let i = 0; i < long; i++) {
      const along = i - (long - 1) / 2, off = compact ? along : along + (along > 0 ? 0.5 : -0.5);
      around(centre + off, centre - core, size, (x, y, side) => page.set(x, y, head[side * long + i] === "1"));
    }
    return { dots: page.dots, width: size, height: size, rowHeight: 1 };
  }

  TP.codes2d = {
    datamatrix: (text) => dataMatrix(text, DM_SQUARE),
    datamatrixrect: (text) => dataMatrix(text, DM_WIDE),
    pdf417,
    azteccode: aztec,
  };
})();
