// The Consignment Clerk — FIRST BUILD (prompt 1), kept verbatim for the episode.
// It is CLOSE — monthly statements, per-consignor splits, over/under per month — which is what
// makes it dangerous. Its sins, exactly as built:
//   * a refund is credited back to the month of the ORIGINAL SALE (matched by tag), silently
//     rewriting statements the shop had already paid — months get accused that were paid
//     correctly, months that genuinely leaked come back clean;
//   * floating-point dollars and toFixed everywhere;
//   * no duplicate handling: a payout line exported twice is simply summed twice, and a sale
//     row exported twice earns twice;
//   * rows it can't read are silently skipped; consignors it doesn't recognize just vanish.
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
      if (!id || sp === null) continue;              // silently skipped
      split[id] = sp / 100; names[id] = (c[r][ci("name")] || "").trim();
    }
    // first pass: remember each tag's first sale month, so refunds can be "put back where they belong"
    const tagMonth = {};
    for (let r = 1; r < s.length; r++) {
      const typ = (s[r][si("type")] || "").trim().toLowerCase();
      const tag = (s[r][si("tag")] || "").trim();
      const m = (s[r][si("date")] || "").slice(0, 7);
      if (typ === "sale" && tag && !tagMonth[tag]) tagMonth[tag] = m;
    }
    const earned = {};   // id -> month -> $
    for (let r = 1; r < s.length; r++) {
      const id = (s[r][si("consignor")] || "").trim();
      const price = num(s[r][si("price")]);
      const typ = (s[r][si("type")] || "").trim().toLowerCase();
      if (!(id in split) || price === null) continue;     // vanishes
      const tag = (s[r][si("tag")] || "").trim();
      let m = (s[r][si("date")] || "").slice(0, 7);
      if (typ === "refund" && tagMonth[tag]) m = tagMonth[tag];   // rewrite history
      earned[id] = earned[id] || {};
      earned[id][m] = (earned[id][m] || 0) + (typ === "refund" ? -1 : 1) * price * split[id];
    }
    const paid = {};
    for (let r = 1; r < p.length; r++) {
      const id = (p[r][pi("consignor")] || "").trim();
      const amt = num(p[r][pi("amount")]);
      const per = (p[r][pi("period")] || "").trim();
      if (!(id in split) || amt === null) continue;
      paid[id] = paid[id] || {};
      paid[id][per] = (paid[id][per] || 0) + amt;          // a duplicate line just sums in
    }
    const lines = [];
    let over = 0, under = 0;
    for (const id of Object.keys(split)) {
      const months = new Set([...Object.keys(earned[id] || {}), ...Object.keys(paid[id] || {})]);
      for (const m of [...months].sort()) {
        const e = Math.max(0, (earned[id] || {})[m] || 0);
        const a = (paid[id] || {})[m] || 0;
        const d = +(a - e).toFixed(2);
        if (Math.abs(d) <= 1) continue;                    // "a dollar either way is fine"
        lines.push({ consignor: id, name: names[id], month: m,
          expected: +e.toFixed(2), paid: +a.toFixed(2), delta: d,
          call: d > 0 ? "OVERPAID" : "UNDERPAID" });
        if (d > 0) over += d; else under -= d;
      }
    }
    lines.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
    return {
      lines, overpaid: +over.toFixed(2), underpaid: +under.toFixed(2),
      summary: "Checked every monthly statement. Overpaid " + over.toFixed(2) +
        ", underpaid " + under.toFixed(2) + " across " + lines.length + " statements that moved more than a dollar."
    };
  }
  root.CLERK_V1 = { audit };
})(typeof window !== "undefined" ? window : (typeof module !== "undefined" ? module.exports : this));
