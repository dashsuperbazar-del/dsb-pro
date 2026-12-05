# Indian GST billing / accounting apps for small retailers: feature inventory (as of Dec 2026)

Method note (read first): research date 2026-12-05. Direct page fetches of vendor sites were blocked in this
session (vyaparapp.in and mybillbook.in did not resolve from the sandbox network), so every finding below comes
from web-search result extracts of the cited pages, not full-page reads. Most feature claims are vendor marketing
pages; several "comparison" articles are written by competing vendors (Udyog, BillRaja, Billing Fast, myBillBook,
AccounTune, aiaccountant). Prices conflict across sources for almost every product and are flagged as such.
Apps covered: Vyapar, myBillBook (FloBiz), Swipe, GimBooks, Zoho Books / Zoho POS, Marg ERP 9+, BUSY, TallyPrime.
Refrens and Moon Invoice: not researched (budget); see Gaps.

## 1. Billing / invoicing features

### Takeaway
Thermal (2"/3"/4") + A4/A5 printing, WhatsApp/email sharing, barcode scanning/label printing, quotations and
POS-style billing are table stakes across Vyapar, myBillBook, Swipe and GimBooks. Desktop accounting suites
(BUSY, Marg) gate quotations/challans/multi-unit/barcode/POS behind mid-tier editions. Evidence on schemes
(buy X get Y), multiple price lists and per-invoice dynamic UPI QR was NOT found for the major apps.

### Cited Findings
**Printing / templates**
- Vyapar supports 2-inch, 3-inch and 4-inch thermal paper via Bluetooth, Wi-Fi or cable; the desktop version offers 5 thermal-printer themes — [Vyapar POS billing page](https://vyaparapp.in/free/pos-billing-software); [Vyapar feature list](https://vyaparapp.in/blog/vyapar-app-features/)
- Swipe offers A4, A5, 2-inch and 3-inch thermal print formats — [Swipe home](https://getswipe.in/); [Swipe pricing comparison](https://getswipe.in/pricing-comparison)
- myBillBook's entry paid plan ("Essential") includes custom invoice themes and barcode printing — [myBillBook pricing plans](https://mybillbook.in/pricing-plans)

**Sharing / WhatsApp**
- Swipe: create and share GST and non-GST invoices, purchases and quotations via WhatsApp and email; the free plan includes invoice sharing via WhatsApp — [Swipe Shopify listing](https://apps.shopify.com/swipe-1); [Swipe llms.txt (official India info)](https://getswipe.in/llms.txt)
- Vyapar: a pricing table lists "WhatsApp Integration" as a Gold-plan feature; the iOS app lets users share invoices via email, WhatsApp or other messengers — [Vyapar retail shop page](https://vyaparapp.in/free/billing-software-for-retail-shop); [Vyapar iOS page](https://vyaparapp.in/free/invoicing-software/ios-iphone-app)
- TallyPrime: share reports/invoices from inside TallyPrime via Alt+M > WhatsApp using approved templates (Release 4.0+, active subscription). Reported to run via Tally's BSP partner Interakt with Meta-approved templates, i.e. Business-API style, not a deep link — [Tally help: working with reports](https://help.tallysolutions.com/working-with-reports/); [Vocora: Tally WhatsApp integration](https://vocora.in/blog/tally-whatsapp-integration)

**UPI / payment on invoice**
- Swipe shares invoices via WhatsApp/SMS/email and collects payment through UPI and "100+ payment modes"; online payment links can be enabled on invoices — [Swipe home](https://getswipe.in/); [Swipe pricing](https://getswipe.in/pricing)
- Vyapar retail page: "accept UPI, cards, cash, and digital wallet payments" — no dedicated amount-bearing UPI QR on invoice found — [Vyapar retail shop page](https://vyaparapp.in/free/billing-software-for-retail-shop)
- Dynamic per-invoice UPI QR (upi://pay?pa=..&pn=..&am=..&tn=..&cu=INR) is offered as a layout toggle by smaller Indian billing apps (The Munim, Namma Billing); static QR carries only the VPA. The payer app may allow editing the amount, so the QR amount is a convenience, not a guarantee — [The Munim helpdesk](https://themunim.com/helpdesk/payment-qr-code-in-invoice-print/); [Namma Billing](https://pos.nammabilling.com/upi-qr-code-on-bills); [ez-qr invoice QR guide 2026](https://ez-qr.com/blog/qr-codes-for-invoices-complete-2026-guide)

**Document types**
- Swipe: GST/non-GST invoices, purchases, quotations, export invoices, recurring invoices, multi-currency invoices, POS billing — [Swipe Shopify listing](https://apps.shopify.com/swipe-1)
- Zoho Books (India): e-invoices, e-way bills and delivery challans — [Zoho Books GST software](https://www.zoho.com/in/books/gst-accounting-software/)
- BUSY: Standard edition (not Basic) adds order, quotation and challan management, multiple units of items, item barcode and POS billing, direct SMS/email — [BharatBusyCare BUSY 21 price page](https://www.bharatbusycare.com/busy-21/); [ERPResearch BUSY pricing](https://www.erpresearch.com/pricing/busy-accounting)
- Vyapar: recurring invoices listed among features — [Capterra Vyapar](https://www.capterra.com/p/180579/Vyapar/)
- GimBooks: GST and non-GST invoices; saved products auto-fill price, GST and HSN at billing — [GimBooks pricing](https://www.gimbooks.com/pricing/); [GimBooks add product guide](https://www.gimbooks.com/blog/how-to-add-product-easily-gimbooks/)

**Barcode / batch / units**
- Vyapar: barcode and QR integration; works with USB and Bluetooth scanners — [Vyapar POS billing page](https://vyaparapp.in/free/pos-billing-software)
- Vyapar: batch numbers per purchase entry with automatic expiry tracking — [Vyapar supermarket page](https://vyaparapp.in/free/billing-software-for-retail-shop/supermarket)
- Swipe: barcode generation and printing; batch and expiry tracking described as a newer feature, plan availability unclear (community thread asks which plans include it) — [Swipe product updates](https://getswipe.in/product-updates); [Swipe community](https://community.getswipe.in/t/what-are-all-the-subscription-plans-available-in-swipe/890)
- myBillBook: batch-wise inventory mentioned; explicit expiry tracking not confirmed in results — [myBillBook vs Vyapar 2026](https://mybillbook.in/s/mybillbook-vs-vyapaarapp/)
- GimBooks: barcode billing for faster checkout, FMCG items with 0/5/12% GST — [GimBooks retail billing price blog](https://www.gimbooks.com/blog/retail-billing-software-price-india/)
- BUSY: multi-unit items, item barcode only from Standard edition — [BharatBusyCare](https://www.bharatbusycare.com/busy-21/)

### Inferences
- A kirana-facing app without thermal 2"/3" print, WhatsApp share and barcode scan would be below parity with every mobile-first competitor.
- Amount-bearing dynamic UPI QR on the printed bill appears to be a differentiator mostly claimed by smaller apps; the big three (Vyapar, myBillBook, Swipe) lean on payment links / payment gateways instead (based on absence of evidence, not confirmed absence).
- WhatsApp in mobile apps is typically share-intent (deep link) on free tiers; "WhatsApp integration/marketing" in paid tiers (Vyapar Gold, myBillBook Pro, Tally) usually means Business-API template messages.

### Gaps
- No sources found for: schemes / buy-X-get-Y, multiple price lists or party-wise rates, MRP printing on bill, serial numbers on invoice, sale orders and credit/debit notes in Vyapar/myBillBook specifically. These are believed common but are unverified here.
- No primary confirmation whether Vyapar or myBillBook print a per-invoice amount-bearing UPI QR.

## 2. GST compliance

### Takeaway
GSTR-1/3B reports, HSN summary, e-way bill and IRN e-invoice are offered by all major players but e-invoice and
e-way bills are usually top-tier or usage-capped (myBillBook Pro Max; Swipe "RISE + E-Invoice"; myBillBook older
Diamond capped 50 e-way bills/yr). Zoho Books includes e-way bills on every paid plan. TallyPrime 7.0 (Dec 2025)
added offline GSTR-1 upload via Excel/CSV and edit-log summary.

### Cited Findings
- Vyapar: exports GSTR-1 in JSON directly compatible with the GSTN portal (vendor claim) — [Vyapar GSTR-1 format](https://vyaparapp.in/gstr-format/gstr1)
- Vyapar: GST-ready e-way bills auto-filled from invoice data — [Vyapar feature list](https://vyaparapp.in/blog/vyapar-app-features/)
- GSTR-1 HSN section must be rate-wise; 4-digit HSN for turnover up to Rs 5 cr, 6-digit above — [Tally help: export GSTR-1 JSON](https://help.awsstgqa.tallysolutions.com/export-gstr-1-in-json-format-update-rate-wise-hsn-sac-summary/); [erpgroup GSTR-1 JSON guide 2026](https://www.erpgroup.in/blog/gstr-1-json-file-generation-india)
- Composition-scheme taxpayers do not file GSTR-1 (they file CMP-08/GSTR-4), so composition support means bill-of-supply and quarterly summaries rather than GSTR-1 JSON — [erpgroup GSTR-1 JSON guide 2026](https://www.erpgroup.in/blog/gstr-1-json-file-generation-india)
- myBillBook current plans: e-invoicing on top "Pro Max" tier; an older plan page listed Diamond with 50 e-way bills/year and a higher tier with unlimited e-invoices and e-way bills; comparison page mentions IRN-verified e-invoices — [myBillBook pricing plans](https://mybillbook.in/pricing-plans); [SoftwareSuggest myBillBook pricing](https://www.softwaresuggest.com/mybillbook/pricing); [myBillBook vs Vyapar](https://mybillbook.in/s/mybillbook-vs-vyapaarapp/)
- Swipe: e-way bills and e-invoices "without waiting in the portal"; India plans on Capterra: PRO Rs 2,999/user/yr, JET Rs 4,199, RISE Rs 5,499, RISE + E-Invoice Rs 7,499 (third-party listing, may be stale) — [Swipe Shopify listing](https://apps.shopify.com/swipe-1); [Capterra Swipe](https://www.capterra.com/p/152813/Swipe/)
- GimBooks Premium: GSTR-1 and GSTR-3B workflows, e-invoicing and e-way bills "subject to applicable plan and usage conditions" — [GimBooks free vs paid 2026](https://www.gimbooks.com/blog/gimbooks-free-or-paid-premium-plans/)
- Zoho Books: e-way bill included with any subscription at no extra charge, flags transactions needing one (>Rs 50,000); IRN-validated e-invoices generated in-app; March 2026 added multi-vehicle e-way bills; April 2026 added "Reconcile e-Invoices" tab in GSTR-1 matching GSTN data — [Zoho Books e-way bill](https://www.zoho.com/in/books/eway-bill/); [Zoho e-invoicing functions](https://www.zoho.com/in/books/help/e-invoicing/functions-einvoice.html); [Zoho Books updates Apr 2026](https://help.zoho.com/portal/en/community/topic/zoho-books-product-updates-april-2026-16-4-2026)
- TallyPrime 7.0 (released 19 Dec 2025): Edit Log Summary, MSME form updates, smarter bank reconciliation, offline GSTR-1 upload via Excel/CSV — [Tally product update 7.0](https://tallysolutions.com/darpan/product-update-tallyprime-7-0/); [Tally release notes 7.0](https://help.tallysolutions.com/release-notes-tallyprime-7-0)

### Inferences
- For a single kirana (most below e-invoice threshold, many under composition), the material GST features are: correct HSN-rate summary, GSTR-1 JSON / GSTR-3B summary export, bill-of-supply for composition, and occasional e-way bill. IRN e-invoice is low priority for this segment.

### Gaps
- TCS/TDS support and GSTR-2B reconciliation per app not found (other than Zoho's e-invoice reconciliation and Tally bank-reco).
- Explicit composition-scheme support claims per app not found.

## 3. Inventory

### Takeaway
Low-stock and expiry alerts, batch tracking, godown/multi-location and barcode are standard in Vyapar; myBillBook
gates godowns to its mid "Pro" tier; Marg gates multi-store/godown to Silver; BUSY gates multi-location to
Enterprise. Supplier price comparison and reasoned stock adjustments were not evidenced.

### Cited Findings
- Vyapar: notifications before running out of items and when batches near expiry — [Vyapar supermarket page](https://vyaparapp.in/free/billing-software-for-retail-shop/supermarket)
- Vyapar: multi-location inventory for multiple stores/warehouses; iOS lists "Godown Management" — [Vyapar business management](https://vyaparapp.in/business-management-software); [Vyapar iOS](https://vyaparapp.in/free/invoicing-software/ios-iphone-app)
- myBillBook: godown management from "Pro" (unlimited godowns); older Diamond plan listed godown management — [myBillBook pricing plans](https://mybillbook.in/pricing-plans); [SoftwareSuggest myBillBook pricing](https://www.softwaresuggest.com/mybillbook/pricing)
- Marg ERP supermarket edition Basic: 7-layer backup, inventory, push sale, secondary stock, expiry management, reporting; Silver adds multi-store (godown) management — [SoftwareSuggest Marg supermarket](https://www.softwaresuggest.com/marg-supermarket)
- BUSY Enterprise adds multi-branch/location management, voucher approval, payroll — [BharatBusyCare](https://www.bharatbusycare.com/busy-21/)
- Zoho POS (retail) priced per location from Rs 649/month, 15-day trial; Standard plan includes e-way bills — [Zoho POS retail pricing](https://www.zoho.com/en-in/pos/retail/pricing.html)

### Inferences
- Expiry alerts + batch-on-purchase is a strong expectation for kirana (FMCG/packaged foods); absent it, users compare unfavourably to Vyapar and Marg.

### Gaps
- Purchase orders, reorder-level suggestions, stock-adjustment reason codes, supplier price comparison: no per-app evidence found.

## 4. Payments and khata

### Takeaway
Payment reminders and payment links are common (Swipe Pro, Vyapar, myBillBook Pro "SMS and WhatsApp marketing"),
Khatabook remains the reference for pure udhaar tracking, and bank reconciliation is in Vyapar, Zoho and TallyPrime
7.0 (with connected banking). Cheque tracking and cash book were not evidenced in this pass.

### Cited Findings
- Swipe Pro: WhatsApp invoicing and payment reminders; automated reminders guide — [Swipe pricing](https://getswipe.in/pricing); [Swipe for startups](https://getswipe.in/blog/startups)
- Vyapar: "late payment reminders" / "smart payment reminders"; automated reconciliation and bank feeds listed — [Vyapar feature list](https://vyaparapp.in/blog/vyapar-app-features/); [Capterra Vyapar](https://www.capterra.com/p/180579/Vyapar/)
- myBillBook Pro: SMS and WhatsApp marketing; older Diamond: WhatsApp and SMS — [myBillBook pricing plans](https://mybillbook.in/pricing-plans); [SoftwareSuggest myBillBook](https://www.softwaresuggest.com/mybillbook/pricing)
- TallyPrime 7.0: secure payments via Axis and SBI, reconciliation and invoice-to-payment automation through Bharat Connect for Business (one page says Early Access) — [Tally Bharat Connect](https://tallysolutions.com/tally/b2b-bharat-connect-tallyprime/)
- Khatabook is "best when credit (udhaar) tracking is the top priority" (competitor-vendor blog) — [Udyog kirana billing 2026](https://udyogbook.in/blog/kirana-store-billing-software-india)

### Gaps
- Cheque tracking, partial-payment allocation UX, cash book specifics per app not found.

## 5. Reports

### Takeaway
Only generic claims found ("business reports", "expanded reporting" on paid tiers). Vyapar paid tiers unlock GST
reports and advanced reports.

### Cited Findings
- Vyapar: GST reports, multi-device sync and advanced features sit on paid plans — [ProfitBooks Vyapar review 2026](https://profitbooks.net/vyapar-review/)
- Vyapar: recent release adds Chart of Accounts and Journal Entries and a Service Reminder feature (undated) — [Vyapar desktop release hub](https://vyapar-desktop-updates.feedbear.com/updates?filter=New)
- TallyPrime: reports viewable in a phone browser (view-only) via "Reports in Browser" — [aiaccountant: Tally on mobile](https://www.aiaccountant.com/blog/tally-on-mobile)

### Gaps
- No evidence gathered on item-wise profit, dead stock, fast/slow movers, sale-by-hour reports per app. Treat as unverified.

## 6. Other: platforms, sync, roles, backup, offline, language, online store, loyalty, staff

### Takeaway
Vyapar is the offline/desktop leader with roles and Google Drive auto-backup; myBillBook bundles online store from
its entry tier and loyalty/POS/e-invoice in its top tier; Swipe offers an online store; Hindi UI exists in Vyapar
and myBillBook. TallyPrime has no native billing mobile app (view-only browser reports; TallyIra AI invoice app).
TallyPrime 7.0 adds automatic cloud backup.

### Cited Findings
- Vyapar roles: admin, accountant, sales manager (also described as admin/manager/staff) with controlled access and activity logs — [Vyapar business management](https://vyaparapp.in/business-management-software); [Vyapar iOS](https://vyaparapp.in/free/invoicing-software/ios-iphone-app)
- Vyapar backup: auto backup to Google Drive, manual backup to phone/email, restore — [Vyapar Android app page](https://vyaparapp.in/free/accounting-app-for-android)
- Vyapar online store ("My Online Store") and "Rewards" menu item exist; no detail on loyalty points — [Vyapar feature list](https://vyaparapp.in/blog/vyapar-app-features/)
- Vyapar offline: full invoicing/inventory/ledger on phone; desktop works without internet — [Udyog Android comparison 2026](https://udyogbook.in/blog/best-gst-billing-app-android-india-2026); [BillRaja kirana 2026](https://billraja.com/best-billing-software-for-kirana-store)
- myBillBook offline: "partial" per one source, listed as offline in another (conflict) — [BillRaja Vyapar alternatives](https://billraja.com/vyapar-alternatives); [Billing Fast comparison](https://www.billingfast.com/free/billing-fast-vs-vyapar-vs-mybillbook)
- Hindi UI: Vyapar and myBillBook; Hindi voice billing credited only to Udyog (competitor blog) — [Udyog kirana 2026](https://udyogbook.in/blog/kirana-store-billing-software-india)
- myBillBook tiers (current page): Essential Rs 291/mo billed annually (1 business, 1 user + CA, online store, custom themes, barcode printing); Pro Rs 333/mo (desktop app, godown, SMS/WhatsApp marketing); Pro Max custom (loyalty & rewards, POS billing desktop/web, e-invoicing, user activity tracker). Older: Silver Rs 399/yr Android-only 1 device; Diamond adds 2 business + 2 users, staff attendance + payroll — [myBillBook pricing plans](https://mybillbook.in/pricing-plans); [myBillBook Silver Android](https://freetrial.mybillbook.in/silver-plan-for-android.html); [SoftwareSuggest myBillBook](https://www.softwaresuggest.com/mybillbook/pricing)
- myBillBook free online store with shareable link and UPI payments — [myBillBook vs Swipe](https://mybillbook.in/s/mybillbook-vs-swipe/)
- Swipe online store with payment collection; plans quoted Rs 7,499/yr (Pro) and Rs 10,499/yr (Ultimate) on that page; official info file lists Free Rs 0, Pro Rs 233/mo, Jet Rs 308/mo, Advanced custom (conflict) — [Swipe online store](https://getswipe.in/onlinestore); [Swipe llms.txt](https://getswipe.in/llms.txt)
- Vyapar pricing (conflicting): Desktop Gold 1-yr Rs 3,399, 3-yr Rs 8,848 (Capterra); Silver Rs 4,399 / Gold Rs 4,799 per year (offer prices) elsewhere; free tier mobile-only per ITForSME, "not available" per Capterra — [Capterra Vyapar pricing](https://www.capterra.com/p/180579/Vyapar/pricing/); [ITForSME Vyapar](https://www.itforsme.in/pricing/vyapar-india); [echai Vyapar pricing](https://echai.ventures/startingup/r/vyapar-plans-and-pricing--t5-su-tools-money-r003)
- GimBooks: Premium ~Rs 306/mo on 36-month term (+18% GST), 1-yr Rs 4,999 + GST (another GimBooks post says Rs 5,499), 7-day trial — [GimBooks pricing](https://www.gimbooks.com/pricing/); [GimBooks free vs paid](https://www.gimbooks.com/blog/gimbooks-free-or-paid-premium-plans/)
- Zoho Books India: free plan exists; Standard Rs 749/mo billed annually (Rs 899 monthly) — [Zoho Books pricing](https://www.zoho.com/in/books/pricing/)
- Marg ERP 9+ (one-time + 18% GST, dealer-sold): Nano Rs 5,550, Basic Rs 10,300, Silver Rs 13,900, Gold Rs 26,000 (unlimited users); extra users Rs 3,000 on Basic/Silver — [ScaleSaathi Marg price 2026](https://scalesaathi.in/guides/marg-erp-price-india/); [SaaSRat Marg retail POS 2026](https://saasrat.com/products/marg-department-retail)
- BUSY perpetual single-user: ~Rs 11,000 Basic / 16,500 Standard / 22,000 Enterprise + GST (as of Oct 2026 per reseller); Basic includes mobile app for first year — [BharatBusyCare](https://www.bharatbusycare.com/busy-21/)
- TallyPrime: no native TallyPrime billing app; Tally publishes TallyIra (AI invoice processing into TallyPrime); mobile app described as largely view-only (competitor framing) — [aiaccountant: Tally on mobile](https://www.aiaccountant.com/blog/tally-on-mobile); [AccounTune Tally limitations 2026](https://accountune.com/tally-prime-limitations)
- TallyPrime 7.0: automatic background cloud backups, enhanced TallyDrive — [Tally product update 7.0](https://tallysolutions.com/darpan/product-update-tallyprime-7-0/)

### Inferences
- Loyalty points, online store, staff attendance/payroll are bundled into higher tiers (myBillBook Pro Max/Diamond), signalling vendors treat them as upsell, not core kirana needs.
- Offline-first with reliable sync is a real differentiator: only Vyapar is consistently credited with full offline operation; cloud-first apps (Zoho, Swipe) are online-dependent.

### Gaps
- Refrens and Moon Invoice: not researched (tool budget). Zoho Invoice free plan: no 2026 evidence found.
- Voice entry in major apps, regional languages beyond Hindi, multi-device conflict handling specifics: not evidenced.
- Vendor sites vyaparapp.in and mybillbook.in could not be fetched directly from this session's network; claims rely on search extracts.
