# Indian legal/compliance rules a kirana billing app must or should support (as of Dec 2026)

Method note (read first): research done 2026-12-05 with web search. Primary government hosts (cbic-gst.gov.in, taxinformation.cbic.gov.in, taxguru.in, newsonair.gov.in) could NOT be fetched from this sandbox (DNS blocked by session network policy), so most findings rest on search-result extracts of CA/vendor/news sites, with the government URL cited where a search surfaced it. Items tagged **[statute — not re-fetched]** are long-standing statutory text known from the CGST Act/Rules; the cited link is the official text, but the page was not opened this session — verify before relying on it. Items tagged **[CHANGED 2025–26]** changed recently.

## 1. GST invoice rules: tax invoice vs bill of supply, B2C, numbering, HSN, round-off, credit/debit notes, time limits

### Takeaway
A regular-scheme kirana must issue a Rule 46 tax invoice (unique FY serial ≤16 chars, GSTIN, HSN at 4 digits if AATO ≤ ₹5 cr, rate/tax split, place of supply), with B2C recipient name/address mandatory only at ≥ ₹50,000; composition dealers issue a bill of supply instead. Credit notes must be reported by 30 November of the next FY (or annual-return date if earlier).

### Cited Findings
- Rule 46 tax-invoice particulars include supplier name/address/GSTIN, a consecutive serial number of not more than 16 characters (unique for a financial year), date, HSN/SAC, rate and amount of tax, and a reverse-charge flag. — [billamico (Rules 46–55A guide)](https://billamico.com/blog/gst-documents-bill-of-supply-receipt-voucher-refund-voucher-payment-voucher-guide/); official text: [CBIC Rule 46](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html) (not fetched)
- Unregistered recipient, value ≥ ₹50,000: invoice must carry recipient name and address, delivery address, and State name and code. Below ₹50,000 these are needed only if the recipient requests it. — [CBIC Rule 46 (search extract)](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html); [teachoo Rule 46](https://www.teachoo.com/6456/2155/Rule-46-GST---Tax-invoice/category/Chapter-6-Tax-Invoice--Credit-and-Debit-Notes-Rules-(Rule-46-to-56)/)
- Consolidated tax invoice: a registered person may issue one consolidated invoice at the close of each day for supplies where the recipient is unregistered and does not require an invoice; an ICMAI deck ties this to supplies of value < ₹200 each. — [CBIC Invoice Rules page (search extract)](https://cbic-gst.gov.in/gst-invoice-rules.html); [ICMAI slides](https://icmai.in/upload/Taxation/Courses/PPT/ACCGST12_0609_2024.pdf). The ₹200 figure was not confirmed from rule text this session.
- HSN digits (Notification 78/2020-CT dated 15 Oct 2020, effective 1 Apr 2021): aggregate turnover in preceding FY ≤ ₹5 crore → 4-digit HSN; > ₹5 crore → 6-digit HSN. Taxpayers ≤ ₹5 crore may omit HSN on B2C invoices (to unregistered persons). — [TaxGuru on Notification 78/2020](https://taxguru.in/goods-and-service-tax/significant-changes-in-gst-forms-notified-15th-october-2020.html); [CAclubindia checklist](https://www.caclubindia.com/articles/tax-invoice-checklist-for-small-gst-sellers-rule-46-fields-with-a-worked-example-56643.asp)
- Notification 90/2020-CT requires 8-digit HSN for 49 specified chemicals regardless of turnover (not normally relevant to a kirana). — [gstconsultancy](https://gstconsultancy.com/blog/gst-tax-invoice-rule-46-mandatory-fields-time-limit)
- Credit notes: Section 34(2) — the credit note must be declared on or before 30 November following the end of the FY of supply, or the date of furnishing the annual return, whichever is earlier (extended from September by Finance Act 2022). Some commentary notes there is no limit on *issuing* a credit note, only on reporting it in a return with tax reduction. Tally still states "September" — appears outdated. — [CBIC Section 34](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html); [PIB release PRID 1865179](https://www.pib.gov.in/PressReleasePage.aspx?PRID=1865179); conflicting: [Tally credit note](https://tallysolutions.com/gst/credit-note-under-gst/)
- Bill of supply (Rule 49): issued instead of a tax invoice by a composition dealer or for exempt goods; no tax charged. **[statute — not re-fetched]** Composition dealers must mention "composition taxable person, not eligible to collect tax on supplies" on the bill of supply and display it at the place of business (Sec 10 / Rule 5). — [CBIC Invoice Rules](https://cbic-gst.gov.in/gst-invoice-rules.html); [CGST Act on India Code](https://www.indiacode.nic.in/bitstream/123456789/15689/1/A2017-12.pdf)
- **[statute — not re-fetched]** Time of issue for goods (Sec 31(1)): invoice issued before or at the time of removal/delivery of goods. Rule 48: invoice for goods in triplicate (original for recipient, duplicate for transporter, triplicate for supplier) — for over-the-counter retail the recipient copy and supplier's record suffice in practice. — [CGST Act, India Code](https://www.indiacode.nic.in/bitstream/123456789/15689/1/A2017-12.pdf); [CBIC Invoice Rules](https://cbic-gst.gov.in/gst-invoice-rules.html)
- **[statute — not re-fetched]** Rounding: Sec 170 CGST Act — tax, interest, penalty, fine payable/refundable is rounded off to the nearest rupee (at return/payment level). Invoice-line round-off is common practice but not mandated by a specific rule. — [CGST Act, India Code](https://www.indiacode.nic.in/bitstream/123456789/15689/1/A2017-12.pdf)

### Inferences
- POS must: (a) maintain per-GSTIN, per-FY invoice series ≤16 chars (letters, digits, "-" and "/"), never reuse after FY rollover; separate series per document type (tax invoice, bill of supply, credit note) is the safe practice; (b) switch HSN digits based on prior-FY turnover setting; (c) block B2C invoice ≥ ₹50,000 without customer name/address/state; (d) support a daily consolidated B2C invoice option; (e) composition mode must suppress tax columns and print the composition legend; (f) credit-note workflow must reference the original invoice and warn when past 30 Nov of next FY (tax reduction no longer claimable).
- Returns that reverse stock should generate a credit note linked to the original invoice, never edit/delete the original invoice (fits DSB's immutable-ledger policy).

### Gaps
- Could not open official CBIC rule text (network block); Rule 46/49/53 exact wording, the ₹200 consolidated-invoice threshold, and Rule 48 copy rules are from secondary extracts or statute knowledge.
- Debit-note time limits (none under Sec 34(3) for issuing; ITC timing governed by Sec 16(4)) not verified this session.

## 2. E-invoicing (IRN) threshold, 30-day rule, B2C applicability, dynamic QR

### Takeaway
E-invoicing applies only if AATO in any FY since 2017-18 exceeded ₹5 crore (since 1 Aug 2023; unchanged as of mid-2026, ₹2 cr is only a proposal). Taxpayers with AATO ≥ ₹10 crore must report IRNs within 30 days (from 1 Apr 2025). B2C invoices are outside IRN; dynamic QR on B2C applies only to AATO > ₹500 crore — irrelevant to a kirana.

### Cited Findings
- Threshold: ₹5 crore AATO in any FY from 2017-18, in force since 1 Aug 2023; still ₹5 crore as of Jan–Jun 2026; ₹2 crore reduction remains a proposal. — [Xflowpay (2026)](https://www.xflowpay.com/blog/e-invoice-limit); [Tally e-invoicing rules 2026](https://tallysolutions.com/accounting/e-invoicing-rules-in-india/); [gstcindia (2026)](https://gstcindia.com/news/article/e-invoice-5-crore-rule-2026.html)
- 30-day reporting: taxpayers with AATO ≥ ₹10 crore cannot report an invoice to the IRP more than 30 days after invoice date (GSTN advisory Nov 2024, effective 1 Apr 2025) **[CHANGED 2025]**; late invoices are rejected, so buyer cannot claim ITC. ₹5–10 cr taxpayers e-invoice but are not time-barred. — [billingsoftwareindia 30-day checklist](https://billingsoftwareindia.in/blogs/e-invoice-30-day-reporting-rule-checklist/); [TaxGuru Oct 2026](https://taxguru.in/goods-and-service-tax/gst-invoice-october-2026-rs-5-crore-coverage-30-day-irn-reporting-rule.html) (not fetched)
- Dynamic QR on B2C invoices: mandated by Notification 14/2020-CT (21 Mar 2020) for taxpayers with AATO > ₹500 crore; penalty waivers ran Dec 2020 → Sep 2021, compliance from 1 Oct 2021; Circular 146/02/2021-GST clarified details. — [Tally on UPI dynamic QR](https://awsdevint.tallysolutions.com/gst/upi-based-dynamic-qr-code-on-b2c-invoices/); [IRIS GST](https://irisgst.com/?p=30663); [Avalara FAQ](https://www.avalara.com/blog/en/apac/2021/05/dynamic-qr-code-under-b2c-eInvoicing.html)

### Inferences
- A typical kirana (well below ₹5 cr) has no IRN obligation; software should still hold a turnover setting and, if AATO crosses ₹5 cr, warn that B2B invoices need IRN (via GSP/IRP adapter) from the next applicable date.
- B2C sales never need IRN (e-invoicing covers B2B/exports); this matches long-standing CBIC position but the B2C exclusion was not re-confirmed from a primary source this session.

### Gaps
- No primary CBIC/GSTN page fetched; the Nov 2024 advisory and Notification 10/2023-CT (₹5 cr) numbers not verified directly.
- Whether any 2026 notification lowered the threshold after June 2026: none found, but not confirmed against gst.gov.in.

## 3. E-way bill: thresholds and when a retailer delivering goods needs one

### Takeaway
E-way bill (Rule 138) is required for movement of goods of consignment value > ₹50,000 inter-state; intra-state limits are set by each state (most ₹50,000; some ₹1–2 lakh). Short intra-state movements are partly exempt (Part B not needed under 50 km). A kirana doing local home delivery under the state limit needs nothing.

### Cited Findings
- National threshold ₹50,000 consignment value under Rule 138 applies to registered persons causing movement of goods. — [ClearTax state-wise limits](https://cleartax.in/s/state-wise-threshold-limits-e-way-bills); [indiapost.org e-way bill 2026](https://indiapost.org/e-way-bill-limit-and-rules)
- Intra-state: each state notifies its own limit; Maharashtra and Rajasthan reported at ₹1 lakh (Rajasthan ₹2 lakh within city limits per one source — conflict); West Bengal reduced from ₹1 lakh to ₹50,000 from 1 Dec 2023; Kerala ₹10 lakh for gold/precious stones. — [ClearTax](https://cleartax.in/s/state-wise-threshold-limits-e-way-bills); [Busy state-wise](https://busy.in/gst/state-wise-threshold-limits-for-e-way-bills); [Cashfree](https://www.cashfree.com/blog/state-wise-eway-bill-limit/)
- Rule 138(14)(d) cited as exempting intra-state movement < 50 km between consignor and consignee (sources describe it as exemption; statute language concerns Part B / conveyance details). — [mondaq 2025 state-wise](https://www.mondaq.com/india/tax-authorities/1615944/eway-bill-limit-2025-state-wise-list-thresholds)

### Inferences
- Software: on any delivery/dispatch document, compute consignment value (incl. tax) vs a configurable state limit and flag "e-way bill required" with fields (vehicle no., distance) — generation itself can be out of scope for a kirana MVP.

### Gaps
- Could not verify current state-wise table on ewaybillgst.gov.in; figures may be stale. No source found on any special "₹1 lakh for unregistered consumer" rule.

## 4. GST returns and reports; 2025–26 changes (3B hard-lock, IMS, HSN Table 12)

### Takeaway
Regular kirana: GSTR-1 (or QRMP with IFF) + GSTR-3B; composition: quarterly CMP-08 (18th after quarter) + annual GSTR-4 (30 June). Since July 2025, GSTR-3B liability is hard-locked to GSTR-1/1A, and since April 2025 GSTR-1 Table 12 HSN must be split B2B vs B2C with dropdown-selected HSN — so the POS's GSTR-1 export is now the legal source of liability.

### Cited Findings
- GSTR-3B hard-lock **[CHANGED Jul 2025]**: GSTN advisory 7 Jun 2025 — auto-populated outward liability in GSTR-3B non-editable from July 2025 tax period (returns filed Aug 2025); corrections only via GSTR-1A before 3B, else in a later GSTR-1. — [GO4GST](https://go4gst.com/hard-locking-of-gstr-3b-liability-from-july-2025-are-you-ready/); [LKS law](https://www.lkslaw.com/insights/articles/hard-locking-gstr-3b-a-new-compliance-milestone-and-its-pitfalls); [asbanka Jun 2026](https://asbanka.com/2026/06/23/gstr-3b-hard-locking-gstr-1a-ims-itc/)
- ITC side (Table 4) hard-lock via IMS/GSTR-2B is proposed; one source cites a draft lock from April 2027 — unconfirmed. — [taxupdate.in](https://taxupdate.in/gst/783/gstr-3b-hard-locking-ims-gstr-1a-input-tax-credit-table-4-july-2026/); [cadeveshthakur](https://cadeveshthakur.com/gstr-3b-lock-april-2027-alternate-mechanism-liability-itc/)
- HSN Table 12 Phase III **[CHANGED Apr 2025]**: from April 2025 return period, B2B and B2C supplies reported in separate HSN tabs in Table 12; manual HSN entry disallowed (dropdown selection); downward amendments with minus sign; Table 12A for amendments (draft-forms analysis). — [taxqueries.in GSTR-1 FY 2026-27](https://www.taxqueries.in/2026/04/gstr-1-filing-guide-fy-2026-27-all.html); [taxupdate.in](https://taxupdate.in/gst/783/gstr-3b-hard-locking-ims-gstr-1a-input-tax-credit-table-4-july-2026/)
- Composition: CMP-08 quarterly, due 18th of month after quarter; GSTR-4 annual due 30 June after FY (e.g. FY 2025-26 → 30 Jun 2026; older sources say 30 April); GSTR-4 cannot be filed until all CMP-08s are filed; late CMP-08 → 18% interest, late fee reported as ₹200/day (₹100 CGST + ₹100 SGST) — late-fee figure unconfirmed. — [GST portal CMP-08 FAQ](https://tutorial.gst.gov.in/userguide/returns/FAQs_CMP02.htm); [Taxscan 2025-26](https://www.taxscan.in/top-stories/gstr-4-vs-cmp-08-due-dates-differences-and-complete-filing-guide-for-composition-taxpayers-2025-26-1444682); [ClearTax GSTR-4](https://cleartax.in/s/gstr4-composition-dealer-gst-return)

### Inferences
- Reports the POS should produce: GSTR-1 data (B2B invoice-wise with GSTIN; B2CS state+rate summary; B2CL inter-state B2C > threshold; CDNR/CDNUR credit notes; HSN Table 12 split B2B/B2C with UQC and qty; Table 13 document summary — serial ranges, total issued, cancelled); GSTR-3B summary (taxable/exempt/nil, tax by head); composition turnover summary per quarter for CMP-08. JSON/Excel compatible with GST offline tool.
- Because 3B is locked to GSTR-1, invoice edits after filing must flow as amendments/credit notes, not silent edits — supports DSB's immutable-ledger design. Lock a tax period in the app once GSTR-1 is marked filed.
- Cancelled invoice numbers must stay in the series (needed for document summary).

### Gaps
- Composition eligibility threshold (₹1.5 crore goods; ₹75 lakh special-category states), QRMP eligibility (AATO ≤ ₹5 crore) and IFF (B2B invoices up to ₹50 lakh/month in months 1–2) — standard rules but no source fetched this session; verify on gst.gov.in.
- IMS (Invoice Management System, live Oct 2024) affects purchases/ITC, mostly not POS; details not researched.
- B2CL threshold (inter-state B2C invoice > ₹1 lakh since Aug 2024, previously ₹2.5 lakh) not verified this session.

## 5. Legal Metrology: loose goods, MRP, weighing scales

### Takeaway
Packaged goods carry a declared MRP "inclusive of all taxes" and selling above MRP is an offence; weighing instruments used in trade must be verified and stamped periodically under the Legal Metrology Act 2009 / General Rules 2011. Billing software should block pricing above MRP and print weights in metric units.

### Cited Findings
- Section 36 LM Act penalises selling non-standard/non-declared packages; compounding table (Rule 32/32A) lists ₹5,000/₹25,000 for 36(1) and ₹10,000/₹50,000 for 36(2) (first/subsequent, columns unclear in extract); selling above MRP appears as a separate compounding entry (garbled amounts ~₹2,000–5,000). — [Delhi Weights & Measures penalties](https://weightnmeasures.delhi.gov.in/sites/default/files/inline-files/penalties.pdf); [Delhi penalties 1](https://weightnmeasures.delhi.gov.in/sites/default/files/inline-files/penalities_1.pdf)
- Packaged Commodities Rules require MRP declaration inclusive of all taxes; non-disclosure of MRP is charged under Sec 18 + 36(1). — [Indian Kanoon case](https://future.indiankanoon.org/doc/160135810/); consolidated rules as amended to 13 Feb 2026: [Khaitan & Co PDF](https://www.khaitanco.com/sites/default/files/2026-03/Legal%20Metrology%20%28Packaged%20Commodities%29%20Rules%202011.pdf); [consumeraffairs.nic.in PC rules](https://consumeraffairs.nic.in/organisation-and-units/division/legal-metrology/updated-package-commodity-rule)
- Weighing instruments: Sec 24 LM Act 2009 governs verification and stamping; Legal Metrology (General) Rules 2011 Rule 27 "Periodical verification of weights or measures"; Sec 43 penalises verification in contravention of the Act. Interval not confirmed from fetched text. — [LM Act 2009, India Code](https://www.indiacode.nic.in/bitstream/123456789/17059/1/metrologyact2009_1.pdf); [mondaq verification](https://www.mondaq.com/india/consumer-law/1141610/verification-of-weights-measures-under-the-legal-metrology-act); [Punjab enforcement rules](https://www.emapan.punjab.gov.in/HomePages/images/Pdf/ThePunjabLegalMetrology(Enforcement)Rules,2013.pdf)

### Inferences
- POS: store MRP per packaged SKU and hard-block (or require manager override + audit log) any selling price > MRP; loose goods sold by weight/volume should be billed in SI units (kg/g/L/ml) with quantity to the scale's resolution; optional reminder field for scale verification certificate expiry date.
- Packaged Commodities Rules exempt retail sale of loose goods from package labelling, but the weight on the bill must match the verified scale — integration with certified scales is a nice-to-have.

### Gaps
- Exact periodical-verification interval (commonly understood as annual for shop scales; state rules vary) not confirmed. Current compounding amounts after 2026 amendments (Jan Vishwas decriminalisation changed some LM offences) not verified.

## 6. Payments: UPI merchant rules, MDR, cash limits, TCS

### Takeaway
**[CHANGED Sep–Oct 2026]** UPI MDR is no longer universally zero: from 15 Oct 2026 a 0.4% MDR (cap ₹300) applies to specified P2M UPI payments above ₹2,000, but transactions ≤ ₹2,000 and small merchants receiving ≤ ₹1 lakh/month via UPI QR stay at zero MDR. Cash receipts of ₹2 lakh or more from one person in a day are barred (Sec 269ST, penalty = amount). TCS on sale of goods (206C(1H)) was abolished from 1 Apr 2025.

### Cited Findings
- Government notification 14 Sep 2026: UPI transactions up to ₹2,000 attract zero MDR; 0.4% MDR on specified P2M UPI transactions above ₹2,000, capped at ₹300 per transaction, effective 15 Oct 2026; users pay nothing. — [Business Today 15 Sep 2026](https://www.businesstoday.in/personal-finance/story/upi-payments-to-remain-free-for-p2p-transactions-0-4-mdr-applicable-only-on-merchant-payments-above-rs2000-555715-2026-09-15); [Business Today (RBI backs)](https://www.businesstoday.in/latest/economy/story/important-step-rbi-backs-new-upi-charges-says-all-transactions-remain-free-for-users-555744-2026-09-15); [Kotak Neo](https://www.kotakneo.com/news/regulations/upi-mdr-october-15-0-4-percent-charge-exemptions/); [Inc42](https://inc42.com/features/upi-mdr-regime-explained-heres-what-will-be-charged-after-oct-15/)
- Eligible small merchants receiving up to ₹1 lakh per month through UPI QR keep zero MDR; Finance Ministry: ~96% of P2M transactions unaffected. — [All India Radio (newsonair) 17 Sep 2026](https://newsonair.gov.in/p2p-upi-transactions-free-zero-charges-for-vendors-earning-upto-1-lakh-month-via-upi/) (search extract; page not fetchable); [Business Today](https://www.businesstoday.in/personal-finance/story/upi-mdr-rules-rs12-on-rs3000-rs200-on-rs50000-and-rs300-cap-on-rs75000-payments-check-faqs-555724-2026-09-15)
- Background: MDR made zero for RuPay debit and BHIM-UPI from Jan 2020; govt incentive scheme (0.25% for P2M ≤ ₹2,000). — [Business Standard Feb 2026](https://www.business-standard.com/budget/news/upi-rupay-subsidy-fy27-rs-2000-crore-mdr-126020100741_1.html); [HDFC UPI rules 2026](https://www.hdfc.bank.in/blogs/upi/new-upi-rules-2026)
- Sec 269ST: no person shall receive ₹2 lakh or more in cash in aggregate from one person in a day / single transaction / one event; Sec 271DA penalty equal to the amount received, unless good and sufficient reason shown. — [Income Tax Dept: limit on cash transactions](https://www.incometaxindia.gov.in/w/prohibited-transaction-in-cash/limit-on-cash-transactions%E2%80%8B); [ITD Sec 271DA](https://www.incometaxindia.gov.in/w/section-271da)
- TCS 206C(1H) (0.1% on sale of goods > ₹50 lakh/year to a buyer, for sellers with turnover > ₹10 cr) omitted from 1 Apr 2025 by Finance Act 2025; Sec 194Q (buyer-side TDS) now operates alone. — [Finance Bill 2025](https://www.indiabudget.gov.in/doc/finance_bill.pdf); [ClearTax TDS/TCS changes Apr 2025](https://cleartax.in/s/tds-and-tcs-changes-from-april-2025); [CAclubindia](https://www.caclubindia.com/news/reduction-in-compliance-burden-tcs-on-specified-goods-omitted-from-april-2025-24483.asp)

### Inferences
- POS: warn/block when cash received from one customer in a day (or one bill/ledger settlement) reaches ₹2 lakh — needs customer-linked cash aggregation per day; refunds should not be paid in cash ≥ ₹2 lakh either (Sec 269T style). UPI reports: monthly UPI-QR receipt total vs ₹1 lakh MDR-free cap, and flag P2M receipts > ₹2,000 that may attract MDR, so the shop can reconcile settlement shortfalls. Record UPI RRN/UTR per payment for refund matching.
- No TCS fields needed for a kirana after Apr 2025.

### Gaps
- NPCI circular text for the Oct 2026 MDR regime, and NPCI UPI refund-TAT/auto-reversal rules for merchants, were not retrieved (npci.org.in not tried due to tool budget). Whether "specified P2M" excludes small offline merchants entirely, and how "₹1 lakh/month" is measured (per VPA, per acquirer), is unclear.

## 7. Data/privacy (DPDP Act 2023 + Rules 2025) and GST record retention

### Takeaway
DPDP Rules 2025 were notified ~13–14 Nov 2025 with phased commencement; core Data Fiduciary duties (notice, consent, security, breach reporting, erasure) bite from 13 May 2027. A kirana storing customer phone numbers and credit ledgers is a Data Fiduciary. GST books must be kept 72 months from the annual-return due date (longer if proceedings pending).

### Cited Findings
- DPDP Rules 2025 notified by MeitY in November 2025 (13 Nov per most sources; 14 Nov per Wikipedia). — [Wikipedia DPDP Rules 2025](https://en.wikipedia.org/wiki/Digital_Personal_Data_Protection_Rules,_2025); [ComplyDP](https://www.complydp.com/articles/dpdp-rules-2025-phased-enforcement-timeline)
- Phasing: Phase 1 (13 Nov 2025) Data Protection Board and administrative rules; Phase 2 (13 Nov 2026) Consent Manager registration **[now in force]**; Phase 3 (13 May 2027) substantive fiduciary duties — notices, data-principal rights, breach reporting, children's data. Sources conflict on whether any other fiduciary obligations began Nov 2026. — [Veritect](https://veritect.ai/digital-data-ai-law/dpdp-rules-2025-phased-rollout); [suhasbhairav](https://suhasbhairav.com/india/regulation/dpdp-rules-2025-commencement-timeline); conflicting: [Kryptomindz](https://kryptomindz.com/blogs/dpdp-act-timeline-and-compliance-deadlines/)
- Breach: notify affected principals without delay and the Board with a detailed report within 72 hours. — [Veritect](https://veritect.ai/digital-data-ai-law/dpdp-rules-2025-phased-rollout)
- GST retention: Sec 36 CGST Act — books and records kept until 72 months from the due date of the annual return for the year; extended where appeal/revision/investigation pending (sources differ on exact wording). Rule 56 permits electronic records, kept at each place of business. — [CGST Act, India Code](https://www.indiacode.nic.in/bitstream/123456789/15689/1/A2017-12.pdf); [knowyourgst Sec 36](https://www.knowyourgst.com/gstlaw/cgst-act/36-period-of-retention-of-accounts-36/)

### Inferences
- Retention conflict to design for: GST requires invoices (incl. B2C customer name/phone where captured) for ~8 years (72 months after annual-return due date, which itself is ~Dec of next FY), while DPDP requires erasure when purpose ends. Legal-obligation retention is a permitted ground, so the app should: keep invoice records for the GST period, but erase/anonymise marketing data (phone for offers) on withdrawal, and purge customer profiles with zero balance and no legally-retained records after the period.
- Before May 2027 the app should add: a short consent notice when capturing phone for khata/marketing; purpose tags (billing vs marketing); access controls, encryption, access logs; customer data export/correction/erasure request flow; breach-response runbook.
- Udhaar/khata ledgers are financial records; deleting a customer must not delete ledger entries (matches DSB "no client DELETE").

### Gaps
- Whether small kiranas get any exemption (DPDP Sec 17(3) allows government to exempt notified classes, e.g. startups) — no notification found. Rule-level specifics (e.g. minimum log retention, erasure timelines with 48-hour notice for inactive users of large platforms) not verified for applicability to small fiduciaries.
- meity.gov.in Gazette text not fetched.

## 8. Consumer protection: bill/receipt and return/refund notices

### Takeaway
Consumer Protection Act 2019 treats failure to issue a bill/cash memo and refusal to take back defective goods as unfair trade practices; "goods once sold will not be taken back/exchanged" printed on bills has been held an unfair trade practice by consumer commissions.

### Cited Findings
- Unfair trade practice list in CPA 2019 includes refusal to take back defective goods and refund the consideration (Sec 2(47)(viii)/(ix) as cited). — [LiveLaw article](https://www.livelaw.in/amp/articles/online-sellers-escape-law-526944); [Indian Kanoon](https://future.indiankanoon.org/doc/188663009/); [CPA 2019, India Code](https://www.indiacode.nic.in/bitstream/123456789/18964/1/cpa.pdf)
- Ernakulam District Commission (2024): "Goods once sold will not be taken back or exchanged" on a cash memo is an unfair trade practice (district-level, not binding precedent). — [LiveLaw 2024](https://livelaw.in/consumer-cases/ernakulam-district-commission-swiss-time-house-unfair-trade-practices-return-exchange-253580)
- Numbering conflict: one LiveLaw report calls Sec 2(42) the UTP definition; others use 2(47). Statute text should be checked. — [LiveLaw amp](https://www.livelaw.in/amp/consumer-cases/ernakulam-district-commission-swiss-time-house-unfair-trade-practices-return-exchange-253580)

### Inferences
- POS: always offer a printed/digital bill (also required by GST); do not ship a default "no return no exchange" footer — use a neutral return policy text instead; support returns of defective goods via credit note + refund (in line with DSB's provisional offline return policy).

### Gaps
- The specific CPA 2019 clause making "not issuing a bill or cash memo" an unfair trade practice (Sec 2(47)(vi) in my recollection) was not confirmed from fetched text.

## Network note for the caller
The following hosts failed DNS in this sandbox and would need allow-listing to verify primary text: cbic-gst.gov.in, taxinformation.cbic.gov.in, taxguru.in, newsonair.gov.in.
