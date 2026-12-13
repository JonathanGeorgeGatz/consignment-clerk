// The Consignment Clerk — final engine (Episode 56). All money in integer cents; splits in
// hundredths of a percent; every division through halfUpDiv so two implementations cannot drift.
// window.CLERK.audit(consignorsCsv, salesCsv, payoutsCsv, dials) -> report object (see SPEC.md).
(function (root) {
  "use strict";
  const DEF = { due: 30, slack: 100, floor: 500 };
  const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  function splitCsv(text) {
    const rows = [];
    let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else if (ch !== "\r") cell += ch;
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.length > 1 || (r[0] || "").trim() !== "");
  }

  const halfUpDiv = (a, b) => Math.floor((2 * a + b) / (2 * b));
  const pctTenths = (part, base) => halfUpDiv(part * 1000, base);

  function money(s) {
    const m = /^\s*\$?\s*([0-9][0-9,]*)(?:\.([0-9]{1,2}))?\s*$/.exec(s || "");
    if (!m) return null;
    const frac = m[2] ? (m[2].length === 1 ? +m[2] * 10 : +m[2]) : 0;
    return parseInt(m[1].replace(/,/g, ""), 10) * 100 + frac;
  }
  function splitH(s) {
    const m = /^\s*([0-9]{1,2})(?:\.([0-9]{1,2}))?\s*%?\s*$/.exec(s || "");
    if (!m) return null;
    const frac = m[2] ? (m[2].length === 1 ? +m[2] * 10 : +m[2]) : 0;
    const h = parseInt(m[1], 10) * 100 + frac;
    return (h >= 1 && h <= 9999) ? h : null;
  }
  const mdays = (y, mo) => (mo === 2 && (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) ? 29 : MDAYS[mo - 1];
  function validDate(s) {
    const m = /^\s*(\d{4})-(\d{2})-(\d{2})\s*$/.exec(s || "");
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > mdays(y, mo)) return null;
    return m[1] + "-" + m[2] + "-" + m[3];
  }
  function validPeriod(s) {
    const m = /^\s*(\d{4})-(\d{2})\s*$/.exec(s || "");
    if (!m) return null;
    const mo = +m[2];
    if (mo < 1 || mo > 12) return null;
    return m[1] + "-" + m[2];
  }
  function addDays(iso, n) {
    let y = +iso.slice(0, 4), mo = +iso.slice(5, 7), d = +iso.slice(8, 10) + n;
    while (d > mdays(y, mo)) { d -= mdays(y, mo); mo++; if (mo > 12) { mo = 1; y++; } }
    const p = x => String(x).padStart(2, "0");
    return y + "-" + p(mo) + "-" + p(d);
  }
  function fmtMoney(c) {
    const neg = c < 0; c = Math.abs(c);
    return (neg ? "-$" : "$") + Math.floor(c / 100).toLocaleString("en-US") + "." + String(c % 100).padStart(2, "0");
  }
  const fmtSplit = h => Math.floor(h / 100) + "." + String(h % 100).padStart(2, "0");

  function audit(consignorsCsv, salesCsv, payoutsCsv, dials) {
    const S = Object.assign({}, DEF, dials || {});
    const refusals = [];
    const refuse = (o, file, line, id, reason) => refusals.push({ file, line, id, reason, _o: o });

    // ---- consignors ----
    const cr = splitCsv(consignorsCsv);
    if (!cr.length) throw new Error("Paste all three files (or try the sample shop).");
    const chd = cr[0].map(s => s.trim().toLowerCase());
    const ci = {}; for (const n of ["consignor", "name", "split", "signed", "status"]) {
      ci[n] = chd.indexOf(n);
      if (ci[n] === -1) throw new Error("The consignor list is missing a “" + n + "” column.");
    }
    const crows = [];
    const byKey = new Map();
    for (let r = 1; r < cr.length; r++) {
      const row = cr[r];
      const g = n => (row[ci[n]] || "").trim();
      crows.push([r + 1, g("consignor"), g("name"), g("split"), g("signed"), g("status")]);
      const k = g("consignor").toLowerCase();
      if (k) byKey.set(k, (byKey.get(k) || 0) + 1);
    }
    const consignors = new Map();
    let refusedConsignors = 0;
    for (const [ln, cid, name, split, signed, status] of crows) {
      if (!cid) { refuse(0, "consignors.csv", ln, "(blank)", "no consignor id"); refusedConsignors++; continue; }
      if (byKey.get(cid.toLowerCase()) > 1) { refuse(0, "consignors.csv", ln, cid, "duplicate consignor id — all copies refused"); refusedConsignors++; continue; }
      const sh = splitH(split);
      if (sh === null) { refuse(0, "consignors.csv", ln, cid, "split unreadable: “" + split + "”"); refusedConsignors++; continue; }
      if (signed && validDate(signed) === null) { refuse(0, "consignors.csv", ln, cid, "signed date unreadable: “" + signed + "”"); refusedConsignors++; continue; }
      const st = status.toLowerCase();
      if (st !== "active" && st !== "closed") { refuse(0, "consignors.csv", ln, cid, "status unreadable: “" + status + "”"); refusedConsignors++; continue; }
      consignors.set(cid.toLowerCase(), { consignor: cid, name, splitH: sh, status: st });
    }

    // ---- sales ----
    const sr = splitCsv(salesCsv);
    if (!sr.length) throw new Error("Paste all three files (or try the sample shop).");
    const shd = sr[0].map(s => s.trim().toLowerCase());
    const si = {}; for (const n of ["date", "sale", "tag", "item", "consignor", "price", "type"]) {
      si[n] = shd.indexOf(n);
      if (si[n] === -1) throw new Error("The sales export is missing a “" + n + "” column.");
    }
    const rawSales = [];
    const sidCount = new Map();
    for (let r = 1; r < sr.length; r++) {
      const row = sr[r];
      const g = n => (row[si[n]] || "").trim();
      rawSales.push([r + 1, g("date"), g("sale"), g("consignor"), g("price"), g("type")]);
      const k = g("sale").toLowerCase();
      if (k) sidCount.set(k, (sidCount.get(k) || 0) + 1);
    }
    const keptSales = [];
    const parkedSales = [];
    const heldSales = new Map();
    let refusedSales = 0;
    for (const [ln, date, sid, cid, price, typ] of rawSales) {
      if (!sid) { refuse(1, "sales.csv", ln, "(blank)", "no sale id"); refusedSales++; continue; }
      const d = validDate(date);
      if (d === null) { refuse(1, "sales.csv", ln, sid, "date unreadable: “" + date + "”"); refusedSales++; continue; }
      const c = money(price);
      if (c === null || c <= 0) { refuse(1, "sales.csv", ln, sid, "price unreadable: “" + price + "”"); refusedSales++; continue; }
      const t = typ.toLowerCase();
      if (t !== "sale" && t !== "refund") { refuse(1, "sales.csv", ln, sid, "type unreadable: “" + typ + "”"); refusedSales++; continue; }
      if (sidCount.get(sid.toLowerCase()) > 1) {
        const h = heldSales.get(sid) || { copies: 0, amount: 0 };
        h.copies++; h.amount += c; heldSales.set(sid, h);
        continue;
      }
      if (!consignors.has(cid.toLowerCase())) {
        parkedSales.push({ file: "sales.csv", id: sid, consignor: cid, amount: c, reason: "sold for a consignor who isn't on the list" });
        continue;
      }
      keptSales.push({ date: d, sale: sid, cid: cid.toLowerCase(), price: c, type: t });
    }

    // ---- payouts ----
    const pr = splitCsv(payoutsCsv);
    if (!pr.length) throw new Error("Paste all three files (or try the sample shop).");
    const phd = pr[0].map(s => s.trim().toLowerCase());
    const pi = {}; for (const n of ["payout", "date", "consignor", "period", "amount", "method"]) {
      pi[n] = phd.indexOf(n);
      if (pi[n] === -1) throw new Error("The payout ledger is missing a “" + n + "” column.");
    }
    const rawPay = [];
    const pidCount = new Map();
    for (let r = 1; r < pr.length; r++) {
      const row = pr[r];
      const g = n => (row[pi[n]] || "").trim();
      rawPay.push([r + 1, g("payout"), g("date"), g("consignor"), g("period"), g("amount")]);
      const k = g("payout").toLowerCase();
      if (k) pidCount.set(k, (pidCount.get(k) || 0) + 1);
    }
    const pre = [];
    const heldPay = new Map();
    const parkedPay = [];
    let refusedPay = 0;
    for (const [ln, pid, date, cid, period, amount] of rawPay) {
      if (!pid) { refuse(2, "payouts.csv", ln, "(blank)", "no payout id"); refusedPay++; continue; }
      const d = validDate(date);
      if (d === null) { refuse(2, "payouts.csv", ln, pid, "date unreadable: “" + date + "”"); refusedPay++; continue; }
      const p = validPeriod(period);
      if (p === null) { refuse(2, "payouts.csv", ln, pid, "statement period unreadable: “" + period + "”"); refusedPay++; continue; }
      const a = money(amount);
      if (a === null || a <= 0) { refuse(2, "payouts.csv", ln, pid, "amount unreadable: “" + amount + "”"); refusedPay++; continue; }
      pre.push({ ln, pid, date: d, cid, period: p, amount: a });
    }
    let asOf = "";
    for (const s of keptSales) if (s.date > asOf) asOf = s.date;
    for (const p of pre) if (pidCount.get(p.pid.toLowerCase()) === 1 && p.date > asOf) asOf = p.date;
    const asOfMonth = asOf ? asOf.slice(0, 7) : "";

    const keptPay = [];
    for (const p of pre) {
      if (pidCount.get(p.pid.toLowerCase()) > 1) {
        const h = heldPay.get(p.pid) || { copies: 0, amount: 0 };
        h.copies++; h.amount += p.amount; heldPay.set(p.pid, h);
        continue;
      }
      if (asOfMonth && p.period > asOfMonth) { refuse(2, "payouts.csv", p.ln, p.pid, "statement period in the future"); refusedPay++; continue; }
      if (!consignors.has(p.cid.toLowerCase())) {
        parkedPay.push({ file: "payouts.csv", id: p.pid, consignor: p.cid, amount: p.amount, reason: "paid to a consignor who isn't on the list" });
        continue;
      }
      keptPay.push(p);
    }

    // ---- statements ----
    const earnedRaw = new Map();   // "ck|m" -> cents
    const gross = new Map();
    const hadRows = new Set();
    for (const s of keptSales) {
      const m = s.date.slice(0, 7);
      const c = consignors.get(s.cid);
      const sgn = s.type === "sale" ? 1 : -1;
      const k = s.cid + "|" + m;
      earnedRaw.set(k, (earnedRaw.get(k) || 0) + sgn * halfUpDiv(s.price * c.splitH, 10000));
      gross.set(k, (gross.get(k) || 0) + sgn * s.price);
      hadRows.add(k);
    }
    const monthSet = new Set();
    for (const k of earnedRaw.keys()) monthSet.add(k.split("|")[1]);
    for (const p of keptPay) monthSet.add(p.period);
    const monthsAll = [...monthSet].sort();
    const hasPaySet = new Set(keptPay.map(p => p.cid.toLowerCase() + "|" + p.period));
    const expected = new Map();
    const carryIn = new Map();
    for (const ck of consignors.keys()) {
      let carry = 0;
      for (const m of monthsAll) {
        if (asOfMonth && m > asOfMonth) break;
        const k = ck + "|" + m;
        const raw = earnedRaw.has(k) ? earnedRaw.get(k) : null;
        if (raw === null && carry === 0 && !hasPaySet.has(k)) continue;
        const net = (raw || 0) + carry;
        carryIn.set(k, carry);
        expected.set(k, Math.max(0, net));
        carry = Math.min(0, net);
      }
    }

    // ---- verdict ladder ----
    keptPay.sort((a, b) => a.period < b.period ? -1 : a.period > b.period ? 1 :
      a.date < b.date ? -1 : a.date > b.date ? 1 : a.pid < b.pid ? -1 : a.pid > b.pid ? 1 : 0);
    const first = new Map();
    for (const p of keptPay) {
      const k = p.cid.toLowerCase() + "|" + p.period;
      if (!first.has(k)) first.set(k, p);
    }
    const findings = [];
    const shelf = [];
    const applied = new Map();
    const shortfalls = new Map();
    const N = { clean: 0, cleanForgiven: 0, paidTwice: 0, emptyMonth: 0, over: 0, short: 0,
      neverPaid: 0, waiting: 0, smallStuff: 0 };
    let audited = 0;
    for (const p of keptPay) {
      const ck = p.cid.toLowerCase();
      const c = consignors.get(ck);
      const k = ck + "|" + p.period;
      audited += p.amount;
      const f = first.get(k);
      if (f !== p) {
        findings.push({ payout: p.pid, consignor: c.consignor, name: c.name, period: p.period,
          verdict: "PAID TWICE", paid: p.amount, expected: expected.get(k) || 0, leak: p.amount,
          evidence: "the " + p.period + " statement was already paid by " + f.pid + " on " + f.date });
        N.paidTwice++;
        continue;
      }
      const exp = expected.get(k) || 0;
      const cin = carryIn.get(k) || 0;
      if (exp === 0) {
        const ev = hadRows.has(k) ? "refunds ate this month's sales" : "no net sales in " + p.period;
        findings.push({ payout: p.pid, consignor: c.consignor, name: c.name, period: p.period,
          verdict: "EMPTY MONTH", paid: p.amount, expected: 0, leak: p.amount, evidence: ev });
        N.emptyMonth++;
        continue;
      }
      applied.set(ck, (applied.get(ck) || 0) + Math.min(p.amount, exp));
      if (p.amount > exp) {
        const excess = p.amount - exp;
        if (excess <= S.slack) { N.clean++; N.cleanForgiven++; continue; }
        const parts = [];
        const g = gross.get(k) || 0;
        if (g > 0) {
          const flip = halfUpDiv(g * (10000 - c.splitH), 10000);
          if (p.amount === flip && flip !== exp)
            parts.push("matches the flipped split — " + fmtSplit(10000 - c.splitH) + "% paid out instead of " + fmtSplit(c.splitH) + "%");
        }
        if (cin < 0) parts.push("ignores a refund carry of " + fmtMoney(-cin) + " from the month before");
        findings.push({ payout: p.pid, consignor: c.consignor, name: c.name, period: p.period,
          verdict: "OVER THE STATEMENT", paid: p.amount, expected: exp, leak: excess, evidence: parts.join("; ") });
        N.over++;
      } else if (p.amount < exp) {
        shortfalls.set(ck, (shortfalls.get(ck) || 0) + (exp - p.amount));
        shelf.push({ consignor: c.consignor, name: c.name, period: p.period, kind: "SHORT",
          amount: exp - p.amount, closed: c.status === "closed", payout: p.pid, evidence: "" });
        N.short++;
      } else N.clean++;
    }
    let smallTotal = 0;
    for (const f of findings) {
      f.small = f.leak < S.floor;
      if (f.small) { smallTotal += f.leak; N.smallStuff++; }
    }
    const leak = findings.reduce((s, f) => s + (f.small ? 0 : f.leak), 0);

    const waiting = [];
    let neverTotal = 0, waitingTotal = 0;
    const expKeys = [...expected.keys()].sort();
    for (const k of expKeys) {
      const exp = expected.get(k);
      if (exp <= 0 || first.has(k)) continue;
      const [ck, m] = k.split("|");
      const c = consignors.get(ck);
      const y = +m.slice(0, 4), mo = +m.slice(5, 7);
      const monthEnd = m + "-" + String(mdays(y, mo)).padStart(2, "0");
      const due = addDays(monthEnd, S.due);
      if (due <= asOf) {
        shelf.push({ consignor: c.consignor, name: c.name, period: m, kind: "NEVER PAID",
          amount: exp, closed: c.status === "closed", payout: "", evidence: "" });
        N.neverPaid++; neverTotal += exp;
      } else {
        waiting.push({ consignor: c.consignor, name: c.name, period: m, amount: exp, due });
        N.waiting++; waitingTotal += exp;
      }
    }
    const shortTotal = shelf.reduce((s, x) => s + (x.kind === "SHORT" ? x.amount : 0), 0);
    const owed = shortTotal + neverTotal;

    findings.sort((a, b) => b.leak - a.leak || (a.payout < b.payout ? -1 : a.payout > b.payout ? 1 : 0));
    shelf.sort((a, b) => b.amount - a.amount || (a.consignor < b.consignor ? -1 : a.consignor > b.consignor ? 1 : 0)
      || (a.period < b.period ? -1 : a.period > b.period ? 1 : 0));
    waiting.sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : 0)
      || (a.consignor < b.consignor ? -1 : a.consignor > b.consignor ? 1 : 0));
    const parked = parkedSales.sort((a, b) => a.id < b.id ? -1 : 1)
      .concat(parkedPay.sort((a, b) => a.id < b.id ? -1 : 1));
    const held = [...heldSales.keys()].sort().map(id => ({ file: "sales.csv", id, copies: heldSales.get(id).copies, amount: heldSales.get(id).amount }))
      .concat([...heldPay.keys()].sort().map(id => ({ file: "payouts.csv", id, copies: heldPay.get(id).copies, amount: heldPay.get(id).amount })));
    refusals.sort((a, b) => a._o - b._o || a.line - b.line);
    for (const r of refusals) delete r._o;

    const judged = N.clean + N.paidTwice + N.emptyMonth + N.over + N.short;
    const heldPayRows = [...heldPay.values()].reduce((s, h) => s + h.copies, 0);
    const heldSaleRows = [...heldSales.values()].reduce((s, h) => s + h.copies, 0);
    const payoutRows = rawPay.length;
    const rowsTie = payoutRows === judged + heldPayRows + parkedPay.length + refusedPay;
    const leakReadd = (leak + smallTotal) === findings.reduce((s, f) => s + f.leak, 0);
    let conserve = true;
    for (const ck of consignors.keys()) {
      let expSum = 0;
      for (const k of expKeys) if (k.split("|")[0] === ck) expSum += expected.get(k);
      const neverC = shelf.reduce((s, x) => s + (x.kind === "NEVER PAID" && x.consignor.toLowerCase() === ck ? x.amount : 0), 0);
      const waitC = waiting.reduce((s, w) => s + (w.consignor.toLowerCase() === ck ? w.amount : 0), 0);
      if (expSum !== (applied.get(ck) || 0) + (shortfalls.get(ck) || 0) + neverC + waitC) { conserve = false; break; }
    }
    const shareOk = (ref, total) => total === 0 || pctTenths(ref, total) <= 100;
    const refOk = shareOk(refusedConsignors, crows.length) && shareOk(refusedSales, rawSales.length) && shareOk(refusedPay, payoutRows);
    const trusted = rowsTie && leakReadd && conserve && refOk;
    const leakTenths = audited ? pctTenths(leak, audited) : 0;
    let level, banner;
    if (!trusted) {
      level = "withheld";
      banner = "DO NOT TRUST THIS AUDIT";
      if (!refOk) banner += " — too many rows refused. Fix the export and run it again.";
      else if (!rowsTie) banner += " — the payout lines do not tie.";
      else if (!leakReadd) banner += " — the leak does not re-add.";
      else banner += " — the consignor ledgers do not conserve.";
    } else if (leakTenths > 40) { level = "red"; banner = "DO NOT MAIL THESE STATEMENTS"; }
    else if (leakTenths > 20) { level = "amber"; banner = "READ BEFORE YOU MAIL"; }
    else { level = "green"; banner = "THE LEDGER HOLDS"; }

    const per = [];
    for (const ck of [...consignors.keys()].sort()) {
      const c = consignors.get(ck);
      let expSum = 0;
      for (const k of expKeys) if (k.split("|")[0] === ck) expSum += expected.get(k);
      const neverC = shelf.reduce((s, x) => s + (x.kind === "NEVER PAID" && x.consignor.toLowerCase() === ck ? x.amount : 0), 0);
      const shortC = shortfalls.get(ck) || 0;
      const waitC = waiting.reduce((s, w) => s + (w.consignor.toLowerCase() === ck ? w.amount : 0), 0);
      per.push({ consignor: c.consignor, name: c.name, splitH: c.splitH, status: c.status,
        earned: expSum, paid: applied.get(ck) || 0, owed: neverC + shortC, waiting: waitC });
    }
    const grossSales = keptSales.reduce((s, x) => s + (x.type === "sale" ? x.price : -x.price), 0);
    let expectedTotal = 0;
    for (const v of expected.values()) expectedTotal += v;

    return {
      dials: S, asOf,
      counts: { consignorRows: crows.length, salesRows: rawSales.length, payoutRows,
        keptConsignors: consignors.size, judged, clean: N.clean, cleanForgiven: N.cleanForgiven,
        paidTwice: N.paidTwice, emptyMonth: N.emptyMonth, over: N.over, short: N.short,
        neverPaid: N.neverPaid, waiting: N.waiting, smallStuff: N.smallStuff,
        parkedPayouts: parkedPay.length, parkedSales: parkedSales.length,
        heldPayouts: heldPayRows, heldSales: heldSaleRows,
        refusedConsignors, refusedSales, refusedPayouts: refusedPay },
      money: { audited, leak, leakTenths, owed, owedShort: shortTotal, owedNever: neverTotal,
        waitingTotal, smallStuffTotal: smallTotal,
        parkedPayoutTotal: parkedPay.reduce((s, p) => s + p.amount, 0),
        parkedSalesTotal: parkedSales.reduce((s, p) => s + p.amount, 0),
        grossSales, expectedTotal, paidTotal: audited },
      findings, shelf, waiting, parked, held, refusals, perConsignor: per,
      recon: { rowsTie, leakReadd, conservation: conserve, refusalShare: refOk, trusted, banner, level },
    };
  }

  root.CLERK = { audit, _money: money, _splitH: splitH, _halfUpDiv: halfUpDiv,
    _fmtMoney: fmtMoney, _validDate: validDate, _addDays: addDays };
})(typeof window !== "undefined" ? window : (typeof module !== "undefined" ? module.exports : this));
