/* FIRST VERSION, NOT THE APP. Kept for Episode 56: it works out a carried amount, then never takes it off next month (test 14 fails). */
/* The Consignment Clerk engine (Jonathan Gatz, Episode 56). Pure functions: no page, no storage, no clock.
   Money is whole cents. A consignor's share is "the consignor gets this percent", kept in hundredths of a percent.
   Dates are real calendar dates kept as "YYYY-MM-DD"; a statement month is "YYYY-MM". */
(function (root) {
  "use strict";
  const pad = (n) => String(n).padStart(2, "0");

  // A date is real only if it survives a round trip (2026-02-30 would roll into March, so it is refused).
  function parseDate(s) {
    if (typeof s !== "string") return null;
    s = s.trim();
    let y, m, d, k;
    if ((k = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) { y = +k[1]; m = +k[2]; d = +k[3]; }
    else if ((k = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) { m = +k[1]; d = +k[2]; y = +k[3]; }
    else return null;
    const t = new Date(Date.UTC(y, m - 1, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return y + "-" + pad(m) + "-" + pad(d);
  }
  const dayNum = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
  const addDays = (iso, n) => { const t = new Date((dayNum(iso) + n) * 86400000); return t.getUTCFullYear() + "-" + pad(t.getUTCMonth() + 1) + "-" + pad(t.getUTCDate()); };
  const weekday = (iso) => ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(dayNum(iso) * 86400000).getUTCDay()];
  const monthOf = (iso) => iso.slice(0, 7);
  const nextMonth = (ym) => { let [y, m] = ym.split("-").map(Number); m++; if (m > 12) { m = 1; y++; } return y + "-" + pad(m); };
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthName = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];

  // "$1,234.50" / "95" / "72.5" -> cents. Anything finer than a cent, or not a number, is refused.
  function parseMoney(v) {
    if (typeof v === "number") v = String(v);
    if (typeof v !== "string") return null;
    const s = v.trim().replace(/^\$/, "").replace(/,/g, "");
    const k = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
    if (!k) return null;
    return Number(k[1]) * 100 + Number((k[2] || "").padEnd(2, "0"));
  }
  const money = (c) => "$" + (Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const d2 = (c) => (c / 100).toFixed(2);

  // The consignor's share: "40", "40%", "37.5" -> hundredths of a percent (4000, 3750).
  // "40/60" is refused on purpose: it doesn't say which side is the consignor's.
  function parseShare(v) {
    if (typeof v === "number") v = String(v);
    if (typeof v !== "string") return { ok: false, why: "no share" };
    const s = v.trim().replace(/%$/, "").trim();
    if (/[\/:-]/.test(s)) return { ok: false, why: `"${v.trim()}" has two numbers. Enter only the consignor's share, like 40` };
    const k = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(s);
    if (!k) return { ok: false, why: `"${v.trim()}" isn't a percent` };
    const bp = Number(k[1]) * 100 + Number((k[2] || "").padEnd(2, "0"));
    if (bp > 10000) return { ok: false, why: "a share can't be more than 100%" };
    return { ok: true, bp };
  }
  const pct = (bp) => (bp % 100 === 0 ? String(bp / 100) : (bp / 100).toFixed(bp % 10 === 0 ? 1 : 2)) + "%";
  // Consignor's cut of an amount, in whole cents, half a cent rounds up.
  const cut = (cents, bp) => Math.floor((cents * bp + 5000) / 10000);

  // Month-by-month statements for one consignor through a given month.
  // A sale counts in the month it sold. A refund comes off the month it HAPPENED, never the month of the sale
  // (that month may already be paid). If refunds beat sales, the difference carries into next month: no minus signs.
  function statements(c, items, through) {
    const mine = items.filter((i) => i.consignor === c.id);
    const evs = [];
    for (const i of mine) {
      if (i.sold) evs.push({ m: monthOf(i.sold), kind: "sale", item: i, cents: cut(i.price, c.bp), price: i.price });
      if (i.sold && i.refunded) evs.push({ m: monthOf(i.refunded), kind: "refund", item: i, cents: cut(i.price, c.bp), price: i.price });
    }
    if (!evs.length) return [];
    let m = evs.map((e) => e.m).sort()[0];
    const out = []; let carry = 0;
    while (m <= through) {
      const sales = evs.filter((e) => e.m === m && e.kind === "sale");
      const refunds = evs.filter((e) => e.m === m && e.kind === "refund");
      const salesTotal = sales.reduce((a, e) => a + e.price, 0);
      const earned = sales.reduce((a, e) => a + e.cents, 0) - refunds.reduce((a, e) => a + e.cents, 0);
      const carryIn = carry;
      const net = earned;  // first version: works out the carry, then never uses it
      const owed = Math.max(0, net);
      carry = Math.min(0, net);
      out.push({ consignor: c.id, month: m, sales, refunds, salesTotal, earned, carryIn, owed, carryOut: carry });
      m = nextMonth(m);
    }
    return out;
  }

  // One line of arithmetic for a statement.
  function mathLine(st, c) {
    const parts = [`${d2(st.salesTotal)} sold × ${pct(c.bp)} = ${d2(st.sales.reduce((a, e) => a + e.cents, 0))}`];
    for (const r of st.refunds) parts.push(`− ${d2(r.cents)} refund`);
    if (st.carryIn) parts.push(`− ${d2(-st.carryIn)} carried in`);
    if (parts.length === 1 && !st.carryOut) return parts[0] + " owed";
    let tail = st.owed > 0 ? `= ${d2(st.owed)} owed` : "= 0.00 owed";
    if (st.carryOut) tail += `, ${d2(-st.carryOut)} carried into ${monthName(nextMonth(st.month))}`;
    return parts.join(" ") + " " + tail;
  }

  // Payout day: last month's statements (and any older unpaid ones), what's past contract, what ends this week.
  function payday(consignors, items, payouts, today) {
    const last = monthOf(addDays(today.slice(0, 8) + "01", -1));
    const toPay = [], carried = [], twice = [];
    let total = 0;
    for (const c of consignors) {
      for (const st of statements(c, items, last)) {
        const paidRows = payouts.filter((p) => p.consignor === c.id && p.month === st.month);
        if (paidRows.length > 1) twice.push({ consignor: c, month: st.month, rows: paidRows });
        if (st.month === last && st.carryOut) carried.push({ consignor: c, st });
        if (st.owed > 0 && paidRows.length === 0) { toPay.push({ consignor: c, st, line: mathLine(st, c) }); total += st.owed; }
      }
    }
    toPay.sort((a, b) => (a.st.month < b.st.month ? -1 : a.st.month > b.st.month ? 1 : b.st.owed - a.st.owed));
    const weekEnd = addDays(today, 6), pastContract = [], endingThisWeek = [];
    for (const i of items) {
      if (i.sold || i.pickedUp) continue;
      const c = consignors.find((x) => x.id === i.consignor); if (!c) continue;
      const ends = addDays(i.in, c.days);
      if (ends < today) pastContract.push({ item: i, consignor: c, ends });
      else if (ends <= weekEnd) endingThisWeek.push({ item: i, consignor: c, ends });
    }
    pastContract.sort((a, b) => (a.ends < b.ends ? -1 : 1)); endingThisWeek.sort((a, b) => (a.ends < b.ends ? -1 : 1));
    return { month: last, toPay, total, checks: toPay.length, carried, twice, pastContract, endingThisWeek };
  }

  function cells(line) {
    if (line.includes("\t")) return line.split("\t").map((x) => x.trim());
    const out = []; let cur = "", q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === "," && !q) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim()); return out;
  }
  // Import a pasted item list (tag, consignor name, item, price, date in, date sold).
  // A row that can't be read is set aside and counted, never guessed.
  function parseRows(text, consignors) {
    const items = [], setAside = [];
    String(text || "").split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      const f = cells(line);
      if (i === 0 && /tag/i.test(f[0] || "")) return;
      const row = i + 1;
      if (f.length < 5) { setAside.push({ row, line, reason: "not enough columns" }); return; }
      const [tag, who, item, priceRaw, inRaw, soldRaw] = f;
      const c = consignors.find((x) => x.name.toLowerCase() === (who || "").toLowerCase());
      const price = parseMoney(priceRaw), dIn = parseDate(inRaw), sold = soldRaw ? parseDate(soldRaw) : null;
      if (!c) { setAside.push({ row, line, reason: `no consignor named "${who}"` }); return; }
      if (price === null) { setAside.push({ row, line, reason: `price "${priceRaw}" isn't an amount` }); return; }
      if (!dIn) { setAside.push({ row, line, reason: `"${inRaw}" isn't a real date` }); return; }
      if (soldRaw && !sold) { setAside.push({ row, line, reason: `"${soldRaw}" isn't a real date` }); return; }
      items.push({ tag, consignor: c.id, item: item || "", price, in: dIn, sold, refunded: null, pickedUp: false });
    });
    return { items, setAside };
  }

  const api = { parseDate, parseMoney, parseShare, money, pct, cut, addDays, weekday, monthOf, monthName, nextMonth, statements, mathLine, payday, parseRows };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ClerkEngine = api;
})(typeof self !== "undefined" ? self : this);
