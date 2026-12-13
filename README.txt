THE CONSIGNMENT CLERK — free giveaway from "Build It With AI" (Episode 56)

Half the money in a consignment shop's register belongs to other people. This tool recomputes
every consignor's monthly statement from the register's own sales export — at each person's
contract split — and holds it against the payout ledger, both directions: what should not have
gone out, and what your consignors are still owed.

WHAT'S IN THIS FOLDER
- tool.html .............. the tool. One file. Open it in any browser. No internet, no
                           account, nothing you load leaves your machine.
- index.html ............. the landing page for the tool.
- sample/consignors.csv .. the episode's sample consignor list (Thimbleberry Consignment —
                           fictional, like everyone in it)
- sample/sales.csv ....... the sample register export (sales and refunds)
- sample/payouts.csv ..... the sample payout ledger
- sample/wrecked_payouts.csv  a deliberately mangled ledger — feed it in and watch the page
                           refuse to judge it (DO NOT TRUST THIS AUDIT)
- PROMPTS.txt ............ the exact three prompts from the episode, word for word
- prompts.html ........... the same prompts with copy buttons
- SPEC.md ................ the written contract both implementations follow, tie-breaks and all
- engine.js .............. the shipped engine (the same code that is inside tool.html)
- checker.py ............. the independent second implementation (Python) used to verify the
                           tool — run: python3 checker.py consignors.csv sales.csv payouts.csv
- engine_v1.js / v1.html . the first build, kept verbatim, bugs and all (it rewrites history)
- engine_v2.js / v2.html . the second build, kept verbatim (it invents crimes)

HOW TO USE IT ON YOUR OWN SHOP
1. Open tool.html. Click "Try the sample shop" to see a full run.
2. Export three CSVs from your consignment software and match the column names:
   consignors: Consignor, Name, Split, Signed, Status   (Split = the consignor's percent)
   sales:      Date, Sale, Tag, Item, Consignor, Price, Type   (Type = sale or refund)
   payouts:    Payout, Date, Consignor, Period, Amount, Method (Period = YYYY-MM)
3. Load all three, pick your due window, slack and small-stuff floor, and read the two
   columns separately: the leak is yours; the owed shelf is theirs.

If your software names its columns differently, hand your export and PROMPTS.txt's first
prompt to an AI assistant and tell it what your software calls things.

HONEST LIMITS
- It audits payouts against sales at the contract split. It doesn't know about special deals,
  markdown schedules that change a split mid-month, or cash handshakes — those live on paper.
- A finding is a line to check against the paper, not an accusation. Exports get mangled;
  that is exactly why the page refuses rows out loud instead of guessing.
- The sample shop is fictional. Any resemblance is coincidence.

Found a bug? Ask the AI to fix it — and make it show you the fix the way the episode does:
prove it on the numbers, not with reassurance.
