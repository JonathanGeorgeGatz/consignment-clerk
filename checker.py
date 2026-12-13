#!/usr/bin/env python3
"""Independent implementation of the Consignment Clerk's rules (shares no code with the tool).
Reads consignors.csv + sales.csv + payouts.csv, prints a JSON report in the shape SPEC.md
defines. All money in integer cents; splits in hundredths of a percent; divisions via
half-up integer arithmetic. Written from SPEC.md alone."""
import csv, io, json, re, sys
from collections import defaultdict

DEF = {"due": 30, "slack": 100, "floor": 500}
MONEY = re.compile(r"^\s*\$?\s*([0-9][0-9,]*)(?:\.([0-9]{1,2}))?\s*$")
SPLIT = re.compile(r"^\s*([0-9]{1,2})(?:\.([0-9]{1,2}))?\s*%?\s*$")
DATE = re.compile(r"^\s*(\d{4})-(\d{2})-(\d{2})\s*$")
PERIOD = re.compile(r"^\s*(\d{4})-(\d{2})\s*$")
MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]


def half_up(a, b):
    return (2 * a + b) // (2 * b)


def pct_tenths(part, base):
    return half_up(part * 1000, base)


def money(s):
    m = MONEY.match(s or "")
    if not m:
        return None
    frac = m.group(2) or ""
    f = int(frac) * 10 if len(frac) == 1 else (int(frac) if frac else 0)
    return int(m.group(1).replace(",", "")) * 100 + f


def mdays(y, mo):
    if mo == 2 and (y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)):
        return 29
    return MDAYS[mo - 1]


def valid_date(s):
    m = DATE.match(s or "")
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if not (1 <= mo <= 12) or not (1 <= d <= mdays(y, mo)):
        return None
    return f"{y:04d}-{mo:02d}-{d:02d}"


def valid_period(s):
    m = PERIOD.match(s or "")
    if not m:
        return None
    y, mo = int(m.group(1)), int(m.group(2))
    if not (1 <= mo <= 12):
        return None
    return f"{y:04d}-{mo:02d}"


def add_days(iso, n):
    y, mo, d = int(iso[:4]), int(iso[5:7]), int(iso[8:10])
    d += n
    while d > mdays(y, mo):
        d -= mdays(y, mo)
        mo += 1
        if mo > 12:
            mo, y = 1, y + 1
    return f"{y:04d}-{mo:02d}-{d:02d}"


def next_month(p):
    y, mo = int(p[:4]), int(p[5:7])
    mo += 1
    if mo > 12:
        mo, y = 1, y + 1
    return f"{y:04d}-{mo:02d}"


def rows_of(text):
    return [r for r in csv.reader(io.StringIO(text)) if len(r) > 1 or (r and r[0].strip())]


def fmt_money(c):
    neg = c < 0
    c = abs(c)
    s = f"{c // 100:,}.{c % 100:02d}"
    return ("-$" if neg else "$") + s


def fmt_split(h):
    return f"{h // 100}.{h % 100:02d}"


def audit(consignors_csv, sales_csv, payouts_csv, dials=None):
    S = dict(DEF)
    S.update(dials or {})
    refusals = []   # (fileorder, line, id, reason, file)

    def refuse(forder, fname, line, rid, reason):
        refusals.append({"file": fname, "line": line, "id": rid, "reason": reason, "_o": forder})

    # ---- consignors ----
    cr = rows_of(consignors_csv)
    ch = [c.strip().lower() for c in cr[0]]
    ci = {n: ch.index(n) for n in ("consignor", "name", "split", "signed", "status")}
    crows = []
    by_key = defaultdict(list)
    for ln, row in enumerate(cr[1:], start=2):
        g = lambda n: (row[ci[n]] if ci[n] < len(row) else "").strip()
        crows.append((ln, g("consignor"), g("name"), g("split"), g("signed"), g("status")))
        if g("consignor"):
            by_key[g("consignor").lower()].append(ln)
    consignors = {}
    refused_consignors = 0
    for ln, cid, name, split, signed, status in crows:
        if not cid:
            refuse(0, "consignors.csv", ln, "(blank)", "no consignor id"); refused_consignors += 1; continue
        if len(by_key[cid.lower()]) > 1:
            refuse(0, "consignors.csv", ln, cid, "duplicate consignor id — all copies refused"); refused_consignors += 1; continue
        m = SPLIT.match(split)
        sh = None
        if m:
            frac = m.group(2) or ""
            f = int(frac) * 10 if len(frac) == 1 else (int(frac) if frac else 0)
            sh = int(m.group(1)) * 100 + f
        if sh is None or not (1 <= sh <= 9999):
            refuse(0, "consignors.csv", ln, cid, f"split unreadable: “{split}”"); refused_consignors += 1; continue
        if signed and valid_date(signed) is None:
            refuse(0, "consignors.csv", ln, cid, f"signed date unreadable: “{signed}”"); refused_consignors += 1; continue
        st = status.lower()
        if st not in ("active", "closed"):
            refuse(0, "consignors.csv", ln, cid, f"status unreadable: “{status}”"); refused_consignors += 1; continue
        consignors[cid.lower()] = {"consignor": cid, "name": name, "splitH": sh, "status": st}

    # ---- sales ----
    sr = rows_of(sales_csv)
    sh_ = [c.strip().lower() for c in sr[0]]
    si = {n: sh_.index(n) for n in ("date", "sale", "tag", "item", "consignor", "price", "type")}
    sid_count = defaultdict(int)
    raw_sales = []
    for ln, row in enumerate(sr[1:], start=2):
        g = lambda n: (row[si[n]] if si[n] < len(row) else "").strip()
        raw_sales.append((ln, g("date"), g("sale"), g("tag"), g("item"), g("consignor"), g("price"), g("type")))
        if g("sale"):
            sid_count[g("sale").lower()] += 1
    kept_sales = []
    parked_sales = []
    held_sales = defaultdict(lambda: {"copies": 0, "amount": 0})
    refused_sales = 0
    for ln, date, sid, tag, item, cid, price, typ in raw_sales:
        if not sid:
            refuse(1, "sales.csv", ln, "(blank)", "no sale id"); refused_sales += 1; continue
        d = valid_date(date)
        if d is None:
            refuse(1, "sales.csv", ln, sid, f"date unreadable: “{date}”"); refused_sales += 1; continue
        c = money(price)
        if c is None or c <= 0:
            refuse(1, "sales.csv", ln, sid, f"price unreadable: “{price}”"); refused_sales += 1; continue
        t = typ.lower()
        if t not in ("sale", "refund"):
            refuse(1, "sales.csv", ln, sid, f"type unreadable: “{typ}”"); refused_sales += 1; continue
        if sid_count[sid.lower()] > 1:
            h = held_sales[sid]
            h["copies"] += 1
            h["amount"] += c
            continue
        if cid.lower() not in consignors:
            parked_sales.append({"file": "sales.csv", "id": sid, "consignor": cid, "amount": c,
                                 "reason": "sold for a consignor who isn't on the list"})
            continue
        kept_sales.append({"date": d, "sale": sid, "cid": cid.lower(), "price": c, "type": t})

    # ---- payouts ----
    pr = rows_of(payouts_csv)
    ph = [c.strip().lower() for c in pr[0]]
    pi = {n: ph.index(n) for n in ("payout", "date", "consignor", "period", "amount", "method")}
    pid_count = defaultdict(int)
    raw_pay = []
    for ln, row in enumerate(pr[1:], start=2):
        g = lambda n: (row[pi[n]] if pi[n] < len(row) else "").strip()
        raw_pay.append((ln, g("payout"), g("date"), g("consignor"), g("period"), g("amount"), g("method")))
        if g("payout"):
            pid_count[g("payout").lower()] += 1

    # asOf needs kept sales + payouts-with-valid-dates; two passes on payouts:
    # first collect candidates with valid fields except the future-period check.
    pre = []
    held_pay = defaultdict(lambda: {"copies": 0, "amount": 0})
    parked_pay = []
    refused_pay = 0
    for ln, pid, date, cid, period, amount, method in raw_pay:
        if not pid:
            refuse(2, "payouts.csv", ln, "(blank)", "no payout id"); refused_pay += 1; continue
        d = valid_date(date)
        if d is None:
            refuse(2, "payouts.csv", ln, pid, f"date unreadable: “{date}”"); refused_pay += 1; continue
        p = valid_period(period)
        if p is None:
            refuse(2, "payouts.csv", ln, pid, f"statement period unreadable: “{period}”"); refused_pay += 1; continue
        a = money(amount)
        if a is None or a <= 0:
            refuse(2, "payouts.csv", ln, pid, f"amount unreadable: “{amount}”"); refused_pay += 1; continue
        pre.append({"ln": ln, "pid": pid, "date": d, "cid": cid, "period": p, "amount": a})

    as_of = ""
    for s in kept_sales:
        if s["date"] > as_of:
            as_of = s["date"]
    for p in pre:
        if pid_count[p["pid"].lower()] > 1:
            continue
        if p["date"] > as_of:
            as_of = p["date"]
    as_of_month = as_of[:7] if as_of else ""

    kept_pay = []
    for p in pre:
        if pid_count[p["pid"].lower()] > 1:
            h = held_pay[p["pid"]]
            h["copies"] += 1
            h["amount"] += p["amount"]
            continue
        if as_of_month and p["period"] > as_of_month:
            refuse(2, "payouts.csv", p["ln"], p["pid"], "statement period in the future"); refused_pay += 1; continue
        if p["cid"].lower() not in consignors:
            parked_pay.append({"file": "payouts.csv", "id": p["pid"], "consignor": p["cid"],
                               "amount": p["amount"], "reason": "paid to a consignor who isn't on the list"})
            continue
        kept_pay.append(p)

    # ---- statements ----
    earned_raw = defaultdict(int)
    gross = defaultdict(int)
    had_rows = set()
    for s in kept_sales:
        m = s["date"][:7]
        sh2 = consignors[s["cid"]]["splitH"]
        sgn = 1 if s["type"] == "sale" else -1
        earned_raw[(s["cid"], m)] += sgn * half_up(s["price"] * sh2, 10000)
        gross[(s["cid"], m)] += sgn * s["price"]
        had_rows.add((s["cid"], m))

    months_all = sorted({m for (_, m) in earned_raw} | {p["period"] for p in kept_pay})
    expected = {}
    carry_in = {}
    for ck in consignors:
        carry = 0
        for m in months_all:
            if as_of_month and m > as_of_month:
                break
            raw = earned_raw.get((ck, m))
            has_pay = any(p for p in kept_pay if p["cid"].lower() == ck and p["period"] == m)
            if raw is None and carry == 0 and not has_pay:
                continue
            net = (raw or 0) + carry
            carry_in[(ck, m)] = carry
            expected[(ck, m)] = max(0, net)
            carry = min(0, net)

    # ---- verdict ladder ----
    kept_pay.sort(key=lambda p: (p["period"], p["date"], p["pid"]))
    first = {}
    for p in kept_pay:
        k = (p["cid"].lower(), p["period"])
        if k not in first:
            first[k] = p

    findings = []
    shelf = []
    counts = defaultdict(int)
    applied = defaultdict(int)
    shortfalls = defaultdict(int)
    audited = 0
    clean_forgiven = 0
    for p in kept_pay:
        ck = p["cid"].lower()
        c = consignors[ck]
        k = (ck, p["period"])
        audited += p["amount"]
        f = first[k]
        if f is not p:
            findings.append({"payout": p["pid"], "consignor": c["consignor"], "name": c["name"],
                             "period": p["period"], "verdict": "PAID TWICE", "paid": p["amount"],
                             "expected": expected.get(k, 0), "leak": p["amount"],
                             "evidence": f"the {p['period']} statement was already paid by {f['pid']} on {f['date']}"})
            counts["paidTwice"] += 1
            continue
        exp = expected.get(k, 0)
        cin = carry_in.get(k, 0)
        if exp == 0:
            ev = "refunds ate this month's sales" if k in had_rows else f"no net sales in {p['period']}"
            findings.append({"payout": p["pid"], "consignor": c["consignor"], "name": c["name"],
                             "period": p["period"], "verdict": "EMPTY MONTH", "paid": p["amount"],
                             "expected": 0, "leak": p["amount"], "evidence": ev})
            counts["emptyMonth"] += 1
            continue
        applied[ck] += min(p["amount"], exp)
        if p["amount"] > exp:
            excess = p["amount"] - exp
            if excess <= S["slack"]:
                counts["clean"] += 1
                counts["cleanForgiven"] += 1
                clean_forgiven += excess
                continue
            parts = []
            g = gross.get(k, 0)
            if g > 0:
                flip = half_up(g * (10000 - c["splitH"]), 10000)
                if p["amount"] == flip and flip != exp:
                    parts.append(f"matches the flipped split — {fmt_split(10000 - c['splitH'])}% paid out instead of {fmt_split(c['splitH'])}%")
            if cin < 0:
                parts.append(f"ignores a refund carry of {fmt_money(-cin)} from the month before")
            findings.append({"payout": p["pid"], "consignor": c["consignor"], "name": c["name"],
                             "period": p["period"], "verdict": "OVER THE STATEMENT", "paid": p["amount"],
                             "expected": exp, "leak": excess, "evidence": "; ".join(parts)})
            counts["over"] += 1
        elif p["amount"] < exp:
            shortfalls[ck] += exp - p["amount"]
            shelf.append({"consignor": c["consignor"], "name": c["name"], "period": p["period"],
                          "kind": "SHORT", "amount": exp - p["amount"], "closed": c["status"] == "closed",
                          "payout": p["pid"], "evidence": ""})
            counts["short"] += 1
        else:
            counts["clean"] += 1

    # floor: small leak findings shelved
    small_total = 0
    for f in findings:
        f["small"] = f["leak"] < S["floor"]
        if f["small"]:
            small_total += f["leak"]
            counts["smallStuff"] += 1
    leak = sum(f["leak"] for f in findings if not f["small"])

    # never paid / waiting
    waiting = []
    never_total = 0
    waiting_total = 0
    for (ck, m), exp in sorted(expected.items()):
        if exp <= 0 or (ck, m) in first:
            continue
        c = consignors[ck]
        y, mo = int(m[:4]), int(m[5:7])
        month_end = f"{y:04d}-{mo:02d}-{mdays(y, mo):02d}"
        due = add_days(month_end, S["due"])
        if due <= as_of:
            shelf.append({"consignor": c["consignor"], "name": c["name"], "period": m,
                          "kind": "NEVER PAID", "amount": exp, "closed": c["status"] == "closed",
                          "payout": "", "evidence": ""})
            counts["neverPaid"] += 1
            never_total += exp
        else:
            waiting.append({"consignor": c["consignor"], "name": c["name"], "period": m,
                            "amount": exp, "due": due})
            counts["waiting"] += 1
            waiting_total += exp

    short_total = sum(s["amount"] for s in shelf if s["kind"] == "SHORT")
    owed = short_total + never_total

    findings.sort(key=lambda f: (-f["leak"], f["payout"]))
    shelf.sort(key=lambda s: (-s["amount"], s["consignor"], s["period"]))
    waiting.sort(key=lambda w: (w["period"], w["consignor"]))
    parked = sorted(parked_sales, key=lambda p: p["id"]) + sorted(parked_pay, key=lambda p: p["id"])
    held = ([{"file": "sales.csv", "id": k, "copies": v["copies"], "amount": v["amount"]}
             for k, v in sorted(held_sales.items())] +
            [{"file": "payouts.csv", "id": k, "copies": v["copies"], "amount": v["amount"]}
             for k, v in sorted(held_pay.items())])
    refusals.sort(key=lambda r: (r["_o"], r["line"]))
    for r in refusals:
        r.pop("_o")

    judged = counts["clean"] + counts["paidTwice"] + counts["emptyMonth"] + counts["over"] + counts["short"]
    held_pay_rows = sum(v["copies"] for v in held_pay.values())
    held_sale_rows = sum(v["copies"] for v in held_sales.values())
    payout_rows = len(raw_pay)
    rows_tie = payout_rows == judged + held_pay_rows + len(parked_pay) + refused_pay
    leak_readd = (leak + small_total) == sum(f["leak"] for f in findings)
    conserve = True
    for ck in consignors:
        exp_sum = sum(v for (c2, m), v in expected.items() if c2 == ck)
        never_c = sum(s["amount"] for s in shelf if s["kind"] == "NEVER PAID" and s["consignor"].lower() == ck)
        wait_c = sum(w["amount"] for w in waiting if w["consignor"].lower() == ck)
        if exp_sum != applied[ck] + shortfalls[ck] + never_c + wait_c:
            conserve = False
    def share_ok(refused, total):
        return total == 0 or pct_tenths(refused, total) <= 100
    ref_ok = (share_ok(refused_consignors, len(crows)) and share_ok(refused_sales, len(raw_sales))
              and share_ok(refused_pay, payout_rows))
    trusted = rows_tie and leak_readd and conserve and ref_ok
    leak_tenths = pct_tenths(leak, audited) if audited else 0
    if not trusted:
        level, banner = "withheld", "DO NOT TRUST THIS AUDIT"
        if not ref_ok:
            banner += " — too many rows refused. Fix the export and run it again."
        elif not rows_tie:
            banner += " — the payout lines do not tie."
        elif not leak_readd:
            banner += " — the leak does not re-add."
        else:
            banner += " — the consignor ledgers do not conserve."
    elif leak_tenths > 40:
        level, banner = "red", "DO NOT MAIL THESE STATEMENTS"
    elif leak_tenths > 20:
        level, banner = "amber", "READ BEFORE YOU MAIL"
    else:
        level, banner = "green", "THE LEDGER HOLDS"

    per = []
    for ck in sorted(consignors):
        c = consignors[ck]
        exp_sum = sum(v for (c2, m), v in expected.items() if c2 == ck)
        never_c = sum(s["amount"] for s in shelf if s["kind"] == "NEVER PAID" and s["consignor"].lower() == ck)
        short_c = shortfalls[ck]
        wait_c = sum(w["amount"] for w in waiting if w["consignor"].lower() == ck)
        per.append({"consignor": c["consignor"], "name": c["name"], "splitH": c["splitH"],
                    "status": c["status"], "earned": exp_sum, "paid": applied[ck],
                    "owed": never_c + short_c, "waiting": wait_c})

    gross_sales = sum(s["price"] if s["type"] == "sale" else -s["price"] for s in kept_sales)
    return {
        "dials": S, "asOf": as_of,
        "counts": {"consignorRows": len(crows), "salesRows": len(raw_sales), "payoutRows": payout_rows,
                   "keptConsignors": len(consignors), "judged": judged, "clean": counts["clean"],
                   "cleanForgiven": counts["cleanForgiven"], "paidTwice": counts["paidTwice"],
                   "emptyMonth": counts["emptyMonth"], "over": counts["over"], "short": counts["short"],
                   "neverPaid": counts["neverPaid"], "waiting": counts["waiting"],
                   "smallStuff": counts["smallStuff"], "parkedPayouts": len(parked_pay),
                   "parkedSales": len(parked_sales), "heldPayouts": held_pay_rows,
                   "heldSales": held_sale_rows, "refusedConsignors": refused_consignors,
                   "refusedSales": refused_sales, "refusedPayouts": refused_pay},
        "money": {"audited": audited, "leak": leak, "leakTenths": leak_tenths, "owed": owed,
                  "owedShort": short_total, "owedNever": never_total, "waitingTotal": waiting_total,
                  "smallStuffTotal": small_total, "parkedPayoutTotal": sum(p["amount"] for p in parked_pay),
                  "parkedSalesTotal": sum(p["amount"] for p in parked_sales), "grossSales": gross_sales,
                  "expectedTotal": sum(expected.values()), "paidTotal": audited},
        "findings": findings, "shelf": shelf, "waiting": waiting, "parked": parked, "held": held,
        "refusals": refusals, "perConsignor": per,
        "recon": {"rowsTie": rows_tie, "leakReadd": leak_readd, "conservation": conserve,
                  "refusalShare": ref_ok, "trusted": trusted, "banner": banner, "level": level},
    }


if __name__ == "__main__":
    c = open(sys.argv[1]).read()
    s = open(sys.argv[2]).read()
    p = open(sys.argv[3]).read()
    d = json.loads(sys.argv[4]) if len(sys.argv) > 4 else None
    print(json.dumps(audit(c, s, p, d), indent=1))
