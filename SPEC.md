# EP56 — The Consignment Clerk — SPEC (frozen before any implementation; tie-breaks live HERE)

A single-file offline web tool for consignment and resale shops. Paste (1) your consignor list
with each person's contract split, (2) the register's sales export, and (3) the payout ledger.
Every monthly statement is recomputed from the sales at each consignor's own split and compared
with what was actually paid — overpayments and double statements on one side, money still owed
to your consignors on the other.

## Inputs — three CSVs (header names case-insensitive, trimmed)

### consignors.csv — columns: Consignor, Name, Split, Signed, Status
- `Consignor`: non-empty id (e.g. C-007). Ids are matched everywhere after trim + case-fold.
  A duplicated consignor id refuses ALL its rows (order-independent), and the id counts as not
  on file.
- `Name`: free text.
- `Split`: the CONSIGNOR's share of each sale as a percent, with up to 2 decimals, strictly
  between 0 and 100 (a "%" suffix is allowed). Stored in hundredths of a percent (splitH,
  integer 1..9999). Unreadable or out of range → row refused.
- `Signed`: a real calendar date YYYY-MM-DD, or blank. A non-blank unreadable/impossible date →
  row refused. (Informational otherwise.)
- `Status`: `active` or `closed` (case-insensitive). Anything else → row refused. A closed
  consignor still earns and is still owed; the status only labels the shelf.

### sales.csv — columns: Date, Sale, Tag, Item, Consignor, Price, Type
- `Date`: real calendar date YYYY-MM-DD. Impossible or unreadable → refused.
- `Sale`: non-empty id. A duplicated sale id refuses ALL its copies (HELD, order-independent).
- `Tag`, `Item`: free text (informational).
- `Consignor`: id. Not on file (after folding; a refused consignor is not on file) → the row is
  PARKED loudly ("sold for a consignor who isn't on the list") with its money shown; it joins
  no statement and no leak.
- `Price`: money > 0 (optional $ and commas, up to 2 decimals) → integer cents. Else refused.
- `Type`: `sale` or `refund` (case-insensitive). Anything else → refused.

### payouts.csv — columns: Payout, Date, Consignor, Period, Amount, Method
- `Payout`: non-empty id. Duplicated payout id → ALL copies HELD (listed, judged never).
- `Date`: real calendar date YYYY-MM-DD, else refused.
- `Period`: the statement month YYYY-MM (a real month). A period after the asOf month → refused
  ("statement period in the future").
- `Consignor`: unknown id → PARKED loudly.
- `Amount`: money > 0 → integer cents, else refused.
- `Method`: free text (informational).

## Money & arithmetic (both implementations, exactly)
- All money in INTEGER CENTS. Splits in integer hundredths of a percent.
- halfUpDiv(a, b) = floor((2a + b) / (2b)), used only with a ≥ 0, b > 0. (JS Math.floor; Py //.)
- A row's consignor cut: share(price) = halfUpDiv(price * splitH, 10000), computed PER ROW.
- Percent displays in tenths: pct_tenths(part, base) = halfUpDiv(part * 1000, base) (part ≥ 0).
- asOf = the latest valid Date across kept sales rows and kept payout rows (ISO string compare).
  asOfMonth = its YYYY-MM.

## Monthly statements (per consignor, months ascending)
- For each kept sale/refund row, month = Date's YYYY-MM.
- earnedRaw(m) = Σ share(price) over `sale` rows − Σ share(price) over `refund` rows (may be < 0).
  gross(m) = Σ price over sale rows − Σ price over refund rows (evidence only).
- Carry fold, months ascending from the consignor's first active month to asOfMonth, carry = 0:
  net = earnedRaw(m) + carry; expected(m) = max(0, net); carry = min(0, net).
  **A refund belongs to the month it happens in; a negative month carries FORWARD, never back.**
  Months with earnedRaw = 0 and no carry and no payout produce no statement.

## The verdict ladder — ONE verdict per kept payout line, in this fixed order
Kept payout lines are ordered by (Period asc, Date asc, Payout id asc) — file order never matters.
1. PARKED — consignor not on file. Listed with its money; never leak.
2. PAID TWICE — the line is not the FIRST (in the order above) kept line for its
   (consignor, period). Full amount → leak. Evidence names the first payout's id and date.
3. The first line of each (consignor, period), with exp = expected(period) (0 if none):
   - exp = 0 → EMPTY MONTH — full amount → leak. Evidence (exact strings): if the period had
     any kept sale/refund rows for this consignor: "refunds ate this month's sales"; else
     "no net sales in <period>".
   - amount > exp → OVER THE STATEMENT — excess = amount − exp. If excess ≤ slack dial, the
     line is CLEAN (slack-forgiven, noted on the line). Else excess → leak. Evidence parts,
     joined by "; " in this order (empty string when neither applies):
     (a) when gross(period) > 0 and amount == halfUpDiv(gross(period) * (10000 − splitH), 10000)
         and that value ≠ exp: "matches the flipped split — <shop>% paid out instead of <own>%",
         where <shop> = (10000 − splitH)/100 and <own> = splitH/100, each formatted with 2
         decimals (e.g. "60.00").
     (b) when the carry entering the period is negative: "ignores a refund carry of $<X> from
         the month before", <X> = (−carryIn)/100 formatted with 2 decimals and thousands commas.
   - amount < exp → SHORT — shortfall = exp − amount → OWED shelf (never leak). Evidence "".
   - amount == exp → CLEAN.
   PAID TWICE evidence: "the <period> statement was already paid by <firstId> on <firstDate>".
4. Floor dial: a leak finding (PAID TWICE / EMPTY MONTH / OVER) whose leak amount < floor moves
   to the SMALL STUFF shelf — listed, counted, excluded from the leak total.

## Never paid / waiting (consignor-month level, no payout line exists for (consignor, m))
- expected(m) > 0 and no kept payout line for (consignor, m):
  dueDate = last day of m + due dial days. dueDate ≤ asOf → NEVER PAID → OWED shelf.
  Else → WAITING shelf (listed with amount; not owed yet, not leak).

## Dials (all three must visibly move the output — C9)
1. `due`: 15 | 30 | 60 days after month end before an unpaid statement counts as owed (default 30).
2. `slack`: $0 | $1 | $5 — an OVER excess at or under it is forgiven (default $1, i.e. 100 cents).
3. `floor`: $0 | $5 | $25 — a leak finding under it is shelved as small stuff (default $5).

## Verdict banner (on the leak as a share of payout dollars audited)
- audited = Σ amounts of judged payout lines (clean + findings + small stuff; PARKED and HELD
  excluded). leakTenths = pct_tenths(leak, audited) (0 if audited = 0).
- leakTenths > 40 → RED: "DO NOT MAIL THESE STATEMENTS". > 20 → AMBER: "READ BEFORE YOU MAIL".
  Else green: "THE LEDGER HOLDS".
- The OWED shelf (SHORT + NEVER PAID) always prints its own total — money owed to your
  consignors; a closed consignor's line is labelled "no longer with the shop".

## Self-audit (computed on every run; any failure → "DO NOT TRUST THIS AUDIT", findings withheld)
1. rows tie: payoutRows = judged + held + parked + refused (judged = clean + paidTwice +
   emptyMonth + over + short).
2. leak re-add: leak + smallStuffTotal re-added from the findings list equals the sum of each
   finding's leak amount, to the cent.
3. conservation, per consignor, to the cent:
   Σ expected(m) over all statement months = Σ applied + Σ shortfalls + Σ neverPaid + Σ waiting,
   where applied(m) = min(first payout amount, expected(m)) on months with a first payout,
   shortfall(m) = expected − amount when SHORT, neverPaid/waiting as shelved.
4. refusal share ≤ 10% of rows in EVERY file (consignors, sales, payouts), when the file has rows.
5. Order independence is by construction (sorted processing); the suites verify with shuffled files.

## Report fields (both implementations must agree exactly)
- counts: consignorRows, salesRows, payoutRows, keptConsignors, judged, clean, cleanForgiven,
  paidTwice, emptyMonth, over, short, neverPaid, waiting, smallStuff, parkedPayouts,
  parkedSales, heldPayouts, heldSales, refusedConsignors, refusedSales, refusedPayouts
- money: audited, leak, leakTenths, owed, owedShort, owedNever, waitingTotal, smallStuffTotal,
  parkedPayoutTotal, parkedSalesTotal, grossSales (Σ kept sale prices − refund prices),
  expectedTotal (Σ expected(m) all consignors), paidTotal (Σ judged amounts)
- findings[]: leak findings AND small-stuff, each {payout, consignor, name, period, verdict
  (PAID TWICE | EMPTY MONTH | OVER THE STATEMENT), paid, expected, leak, small (bool), evidence}
  ordered by leak desc, then payout id asc.
- shelf[] (owed): {consignor, name, period, kind (SHORT | NEVER PAID), amount, closed, payout
  (id or ""), evidence} ordered by amount desc, then consignor asc, then period asc.
- waiting[]: {consignor, name, period, amount, due (ISO date)} ordered by period asc then
  consignor asc.
- parked[]: {file, id, consignor, amount, reason} sales first then payouts, each by id asc.
- held[]: {file, id, copies, amount} by id asc.
- refusals[]: {file, line, id, reason} ordered by (file: consignors, sales, payouts; then line).
- perConsignor[]: {consignor, name, splitH, status, earned (Σ expected), paid (Σ applied),
  owed, waiting} ordered by consignor asc.
- recon: {rowsTie, leakReadd, conservation, refusalShare ok per file, trusted, banner, level
  (red|amber|green|withheld)}

## Deterministic orderings / tie-breaks
- Every list's order is specified above. Ids compare as exact trimmed strings (case-folded only
  for matching, never for display). Months/dates compare as ISO strings.
- "today" has no role: asOf comes from the files.

## The engine is exposed as window.CLERK.audit(consignorsCsv, salesCsv, payoutsCsv, dials) → report.
  dials = {due: 15|30|60, slack: cents, floor: cents}; defaults {due: 30, slack: 100, floor: 500}.
