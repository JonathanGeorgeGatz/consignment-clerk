// The Consignment Clerk — SECOND BUILD (after the sloppy "and don't let anything slip past"
// prompt), kept verbatim for the episode. It stopped rewriting history and started inventing
// crimes. Its sins, exactly as built:
//   * zero tolerance, in floating point: any payout that doesn't match its recomputed statement
//     to the printed cent is a "discrepancy" — penny rounding becomes an incident list;
//   * every statement month with sales but no payout yet — including months that aren't due —
//     is "WITHHELD FROM CONSIGNOR", owed immediately;
//   * every refund is treated as the consignor's fault and added to a "claw back" column;
//   * unknown consignor ids become "PHANTOM CONSIGNORS" and their money is presumed stolen;
//   * it projects the damage forward a year and recommends terminating contracts.
(function (root) {
  "use strict";
  function rows(text) { return text.split(/\r?\n/).filter(l => l.trim()).map(l => l.split(",")); }
  function num(s) { const v = parseFloat(String(s || "").replace(/[$,]/g, "")); return isNaN(v) ? null : v; }

  function audit(consignorsCsv, salesCsv, payoutsCsv) {
    const c = rows(consignorsCsv), s = rows(salesCsv), p = rows(payoutsCsv);
    const ch = c[0].map(x => x.trim().toLowerCase());
    const sh = s[0].map(x => x.trim().toLowerCase());
    const ph = p[0].map(x => x.trim().toLowerCase());
    const ci = n => ch.indexOf(n), si = n => sh.indexOf(n), pi = n => ph.indexOf(n);
    const split = {}, names = {};
    for (let r = 1; r < c.length; r++) {
      const id = (c[r][ci("consignor")] || "").trim();
      const sp = num(c[r][ci("split")]);
      if (!id || sp === null) continue;
      split[id] = sp / 100; names[id] = (c[r][ci("name")] || "").trim();
    }
    const earned = {}, clawback = {}, phantoms = {};
    let latest = "";
    for (let r = 1; r < s.length; r++) {
      const id = (s[r][si("consignor")] || "").trim();
      const price = num(s[r][si("price")]);
      const typ = (s[r][si("type")] || "").trim().toLowerCase();
      const m = (s[r][si("date")] || "").slice(0, 7);
      if ((s[r][si("date")] || "") > latest) latest = (s[r][si("date")] || "");
      if (price === null) continue;
      if (!(id in split)) { phantoms[id] = (phantoms[id] || 0) + price; continue; }
      if (typ === "refund") { clawback[id] = (clawback[id] || 0) + price * split[id]; continue; }
      earned[id] = earned[id] || {};
      earned[id][m] = (earned[id][m] || 0) + price * split[id];
    }
    const paid = {};
    for (let r = 1; r < p.length; r++) {
      const id = (p[r][pi("consignor")] || "").trim();
      const amt = num(p[r][pi("amount")]);
      const per = (p[r][pi("period")] || "").trim();
      if (amt === null) continue;
      if (!(id in split)) { phantoms[id] = (phantoms[id] || 0) + amt; continue; }
      paid[id] = paid[id] || {};
      paid[id][per] = (paid[id][per] || 0) + amt;
    }
    const incidents = [];
    let exposure = 0;
    for (const id of Object.keys(split)) {
      const months = new Set([...Object.keys(earned[id] || {}), ...Object.keys(paid[id] || {})]);
      for (const m of [...months].sort()) {
        const e = (earned[id] || {})[m] || 0;
        const a = (paid[id] || {})[m] || 0;
        if (a === 0 && e > 0) {
          incidents.push({ consignor: id, name: names[id], month: m, kind: "WITHHELD FROM CONSIGNOR",
            amount: +e.toFixed(2) });
          exposure += e;
        } else if (a.toFixed(2) !== e.toFixed(2)) {
          incidents.push({ consignor: id, name: names[id], month: m, kind: a > e ? "LEDGER DISCREPANCY (OVER)" : "LEDGER DISCREPANCY (UNDER)",
            amount: +Math.abs(a - e).toFixed(2) });
          exposure += Math.abs(a - e);
        }
      }
      if (clawback[id]) {
        incidents.push({ consignor: id, name: names[id], month: "", kind: "REFUND CLAW-BACK OWED TO SHOP",
          amount: +clawback[id].toFixed(2) });
        exposure += clawback[id];
      }
    }
    for (const id of Object.keys(phantoms)) {
      incidents.push({ consignor: id, name: "(not on file)", month: "", kind: "PHANTOM CONSIGNOR",
        amount: +phantoms[id].toFixed(2) });
      exposure += phantoms[id];
    }
    incidents.sort((x, y) => y.amount - x.amount);
    const worst = incidents.length ? (incidents[0].name || incidents[0].consignor) : "nobody";
    return {
      incidents, exposure: +exposure.toFixed(2),
      projected: +(exposure * 12 / Math.max(1, new Set(incidents.map(i => i.month)).size)).toFixed(2),
      summary: "CONSIGNMENT CONTROL FAILURE: $" + exposure.toFixed(2) + " of exposure across " +
        incidents.length + " incidents. Projected annual exposure $" +
        (exposure * 12 / Math.max(1, new Set(incidents.map(i => i.month)).size)).toFixed(2) +
        ". Start with " + worst + ". Recommend suspending payouts and reviewing every contract."
    };
  }
  root.CLERK_V2 = { audit };
})(typeof window !== "undefined" ? window : (typeof module !== "undefined" ? module.exports : this));
