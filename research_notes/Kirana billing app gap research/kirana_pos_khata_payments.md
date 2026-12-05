# Kirana POS, digital khata and merchant-payment apps in India (2025–2026): feature inventory for DSB Pro gap analysis

Method note: 15 tool calls (searches plus attempted fetches). Direct fetches of khatabook.com and okcredit.in failed (host not reachable from this session's network), so claims for those two come from search-result extracts of their own pages, app-store listings and review sites, not from full-page reads. Most product claims come from vendor marketing pages; vendor pages are usually undated, so "2025–2026" can only be confirmed where a dated press release or news item is cited. Products with thin or no coverage: DotPe, Dukaan (the e-commerce platform), Jumbotail "JT POS", Bahi, Pine Labs kirana specifics.

## Khata / credit (udhaar): reminders, collection links, interest, customer self-view, limits, reports

### Takeaway
The table-stakes khata feature set is: automatic and one-tap SMS/WhatsApp reminders carrying a UPI payment link, a link the customer opens to see their own ledger, payments recorded against the customer automatically, a reminder tied to a due date, and one-tap bulk reminders. None of the sources found mention interest on dues or per-customer credit limits, so those are not confirmed as standard.

### Cited Findings
- OkCredit: every outstanding balance triggers an automatic SMS reminder to the customer, and the merchant can also send one-tap WhatsApp reminders with a payment link — [OkCredit home](https://okcredit.in/en/); [OkCredit payment reminder page](https://okcredit.in/payment-reminder-app)
- OkCredit: the customer does not need the app; reminders arrive by SMS/WhatsApp and are paid from any UPI app, and the payment is then recorded against that customer's account automatically — [OkCredit payment reminder page](https://okcredit.in/payment-reminder-app); [OkCredit online collection blog](https://okcredit.in/blog/how-is-okcredit-helping-msmes-with-online-payment-collection)
- OkCredit shared ledger: a customer or supplier registered on OkCredit can see the same ledger the merchant keeps for them. The merchant can "Deny to Add Transactions" so the customer can only view it — [OkCredit FAQ](https://okcredit.in/faq)
- OkCredit: customers get a free SMS for every transaction, and the SMS links to their transaction history at a unique URL. This is the customer self-view of their statement — [SoftwareSuggest OkCredit listing](https://www.softwaresuggest.com/okcredit); [SourceForge OkCredit](https://sourceforge.net/software/product/OkCredit/)
- OkCredit pricing: reminders are included in the free Basic plan, and the paid Premium plan adds unlimited SMS reminders — [OkCredit home](https://okcredit.in)
- OkCredit also keeps a supplier khata alongside the customer khata (the ledger "for customer/supplier") — [OkCredit FAQ](https://okcredit.in/faq); [OkCredit business ledger app](https://okcredit.in/business-ledger-app)
- Khatabook Play Store listing: customers get pay-links by SMS/WhatsApp, and multiple reminders can be sent with one tap (bulk reminder) — [Khatabook Google Play](https://play.google.com/store/apps/details/Khatabook_Credit_Account_Book?id=com.vaibhavkalpe.android.khatabook&amp%3Bhl=en_US)
- Khatabook: the merchant sets a collection date per customer, and a reminder goes out before that date — [Khatabook blog: faster returns](https://khatabook.com/blog/use-khatabook-for-faster-returns/); [Khatabook features blog](https://khatabook.com/blog/khatabook-app-features/)
- Khatabook collections run through a Khatabook QR and payment links that accept UPI, card or wallet — [Barcoder: Khatabook](https://docs.barcoder.ai/docs/wallets/khatabook)
- G2 reviewers of Khatabook describe automated SMS/WhatsApp payment reminders. One reviewer says WhatsApp reminders still lack a feature they want — [G2 Khatabook reviews](https://www.g2.com/products/khatabook/reviews)
- Paytm for Business also has a "Business Khata", a digital udhaar ledger, inside the merchant app — [Paytm Business Khata](https://business.paytm.com/business-khata)
- QueueBuster bundles khata with billing, inventory, loyalty/CRM, payments and an online store in one app — [QueueBuster Play Store](https://play.google.com/store/apps/details?id=com.dpdtech.application.mpos&hl=en_IN)

### Inferences
- The minimum a kirana owner now expects from a khata is: an automatic reminder that carries a UPI pay link, auto-recording of the payment against the customer, a customer statement link, bulk reminders and a due date per customer. If DSB Pro has a credit ledger without outbound reminders, pay links or a customer-viewable statement link, that is the most visible gap compared with free apps.
- For DSB Pro's financial rules: auto-recording a UPI payment against a khata balance must happen only on a server-confirmed payment event, never on a client-side "paid" tap. This matches the existing rule that a balance split waits for server confirmation.
- A customer statement link is a data-exposure surface (an unguessable token, expiry, read-only access, no PII in the URL). OkCredit's view-only versus add-transactions toggle shows that its shared ledgers can also be written to by the customer, which DSB Pro should not copy without an approval step.

### Gaps
- I found no source confirming interest or late fees on dues, per-customer credit limits, configurable reminder schedules (for example every N days), or a collection-efficiency report in Khatabook, OkCredit or Paytm Khata. Treat these as unverified, not as absent.
- I found nothing on "Bahi" (Khatabook's GST billing app): its 2025–2026 feature set and whether it still exists as a separate app are unknown.
- I could not confirm which reminder or collection features changed in 2025–2026. The sources are undated marketing pages, and the reviews behind them are about 2–7 years old.

## Payments: dynamic QR, soundbox, reconciliation, UPI Lite, card/EMI, settlement, refunds

### Takeaway
Payment acceptance at a kirana counter has settled on a 4G soundbox, often combined with a card tap or QR (Paytm Card Soundbox, PhonePe SmartSpeaker, Google Pay SoundPod, BharatPe One/Speaker, Pine Labs mini POS QR soundbox), plus next-day (T+1) or optional same-day settlement and support for UPI Lite and RuPay credit on UPI. The bundled Android smart POS (Pine Labs Plutus Smart) adds EMI at checkout and an app ecosystem. Explicit bill-level auto-reconciliation and dynamic amount-on-QR showed up only weakly in the sources.

### Cited Findings
- Paytm accepts UPI, RuPay credit card on UPI, UPI Lite, debit and credit cards, and EMI — [Unlimit: Paytm for Business](https://www.unlimit.com/blog/payments/paytm-for-business/)
- Paytm settlement: money collected until 12 AM settles the next day for T+N merchants, and same-day early settlement is also offered. This comes from a third-party summary of Paytm's documentation — [Unlimit: Paytm for Business](https://www.unlimit.com/blog/payments/paytm-for-business/)
- Paytm NFC Card Soundbox allows "Tap and Pay" with domestic and international debit/credit cards, announced with RBL Bank in March 2025 — [Paytm/RBL press release, NSE 3 Mar 2025](https://nsearchives.nseindia.com/corporate/PAYTM_03032025100139_Reg30PressRelease03032025.pdf); [The Paypers](https://thepaypers.com/payments/news/paytm-partners-with-rbl-bank-to-offer-card-machines-and-soundbox)
- Paytm launched a MahaKumbh Soundbox with 4G in April 2025. A search summary also reports an "AI Soundbox" launch in October 2025, but I found no primary source for it — [Paytm press release Apr 2025](https://paytm.com/document/ir/press-release/fy2025-26/apr/PAYTM_04042025135801_Reg30PressRelease04042025.pdf); [Paytm Annual Report FY25](https://paytm.com/document/ir/agm/fy/-25/Paytm_Annual_Report_2025.pdf)
- Paytm Soundbox gives an instant audio confirmation of the amount received, and the merchant picks the alert language in the Paytm for Business app, which also shows transactions in real time — [Paytm Annual Report FY25](https://paytm.com/document/ir/agm/fy/-25/Paytm_Annual_Report_2025.pdf); [Unlimit](https://www.unlimit.com/blog/payments/paytm-for-business/)
- Paytm Card Soundbox started at Rs 999 plus a monthly subscription (2023 figure) — [YourStory, Sep 2023](https://yourstory.com/2023/09/fintech-startups-soundbox-payments-paytm-pine-labs-phonepe-card)
- PhonePe next-gen SmartSpeaker (5 May 2025): 4G, full charge in about 75 minutes, standby of more than 7 days. It replaces the 2022 original — [PhonePe press](https://www.phonepe.com/press/phonepe-unveils-its-made-in-india-smartspeaker/); [Business Standard](https://www.business-standard.com/content/specials/phonepe-unveils-its-made-in-india-smartspeaker-125050900955_1.html)
- PhonePe SmartSpeaker reliability complaints: one App Store review describes a red light and no sound on transactions for two months — [PhonePe Business App Store](https://apps.apple.com/in/app/phonepe-business-merchant-app/id1463742453)
- Google Pay rolled its QR SoundPod out to small merchants in India after a trial (Feb 2024). The Google Pay for Business app gives payment audio alerts in the merchant's chosen language — [TechCrunch Feb 2024](https://techcrunch.com/2024/02/22/google-pay-takes-its-qr-sound-box-to-small-merchants-in-india-after-trial-run); [Google Pay for Business App Store](https://apps.apple.com/in/app/id6475613159)
- Google Pay for Business help says individual merchant accounts can receive up to ₹50,000/month via BHIM UPI without fees, after which their bank may charge. A help page also notes an NPCI decision dated 13 Oct 2026 that MDR on select P2M UPI transactions will start after Diwali, date to be announced. This is very recent; verify against NPCI before relying on it — [Google Pay for Business help](https://support.google.com/pay-offline-merchants/answer/9232116); [Google Pay offline merchants help](https://support.google.com/pay-offline-merchants?hl=en)
- BharatPe merchant stack: UPI QR, card POS (Swipe), the all-in-one "BharatPe One" device and a voice-alert Speaker — [Inc42, FY25](https://inc42.com/features/bharatpe-merchant-first-playbook-brings-fy25-turnaround-but-whats-next/)
- Pine Labs Plutus Smart: Android POS taking multiple payment modes, with Pay Later/EMI at checkout where customers compare EMI offers and tenures across banks. It hosts more than 50 business apps (a 2020 figure) — [Pine Labs Plutus Smart](https://pinelabs.com/products/plutus-smart); [Pine Labs lifestyle/EMI](https://pinelabs.com/lifestyle)
- Pine Labs also sells a "mini POS QR soundbox" — [Pine Labs mini POS QR soundbox](https://www.pinelabs.com/products/mini-pos-qr-soundbox)
- Petpooja's day-end flow maps each payment mode to a bank account (cash to one, UPI to another, card to a third), so reconciliation happens as bills are paid — [Petpooja blog](https://blog.petpooja.com/finance-compliance/petpooja-invoice-features/)

### Inferences
- Soundboxes confirm a payment by audio but do not attach it to a POS bill. A POS that shows a per-bill dynamic UPI QR (amount pre-filled) and marks the bill paid on a PSP webhook closes the "customer shows a screenshot" fraud gap. Competitors' marketing barely mentions it, so it could be a DSB Pro differentiator. It must go through a payments adapter, and a bill may be marked paid only on a server-verified callback.
- A settlement report (expected T+1 credit compared with bank receipt) and refunds were not visible in any kirana-tier product page found. A per-mode day-end reconciliation like Petpooja's is the realistic baseline.
- If MDR on P2M UPI arrives (the Oct 2026 note), a POS that records the payment mode per bill and computes fees per mode becomes more valuable.

### Gaps
- I found no source for a dynamic QR with the amount printed on the receipt or shown on a customer display in kirana-tier products. Unverified.
- I found nothing on refund flows (UPI refund to source) or UPI Lite-specific merchant behaviour beyond acceptance.
- I found no BharatPe Swipe EMI terms or current soundbox prices for 2025–2026.

## Customer engagement: loyalty, cashback, digital receipts, purchase history, repeat basket, offers, broadcast, catalog, ONDC

### Takeaway
Kirana POS vendors (GoFrugal, QueueBuster, Jumbotail GoldenEye) bundle CRM plus loyalty points plus offers, and QueueBuster adds a WhatsApp-shareable online store. Payment apps push marketing tooling, such as Google Pay for Business's GenAI ad campaigns. ONDC is reached through a seller network participant (Paytm, PhonePe Pincode, Mystore, eSamudaay), not directly.

### Cited Findings
- QueueBuster CRM and loyalty: rewards customers with loyalty points and discounts based on purchase history, and can integrate with a third-party CRM — [QueueBuster kirana page](https://queuebuster.co/grocery/kirana-stores-pos-billing-software); [SoftwareSuggest QueueBuster](https://www.softwaresuggest.com/queuebuster-pos)
- QueueBuster "Online Dukaan (eStore)" can be shared over WhatsApp, managed alongside billing, inventory, khata and payments — [QueueBuster Play Store](https://play.google.com/store/apps/details?id=com.dpdtech.application.mpos&hl=en_IN)
- GoFrugal retail features include CRM, offers and loyalty, and its supermarket page lists centralized offers, loyalty and CRM across outlets — [GoFrugal features](https://www.gofrugal.com/retail/features); [GoFrugal supermarket POS](https://gofrugal.com/retail/supermarket-pos)
- Jumbotail GoldenEye (cloud retail OS for kiranas): POS billing, merchandising, inventory, CRM, loyalty, payments, credit and analytics — [Deccan Herald](https://www.deccanherald.com/business/a-tech-solution-to-make-kiranas-smart-758539.html); [Venture Linkup Jan 2026](https://venturelinkup.com/2026/01/08/jumbotail-becomes-indias-newest-unicorn-digitizing-the-kirana-store/)
- Google Pay for Business has a GenAI-powered advertising feature that generates ad content so merchants can preview and launch campaigns within minutes, and more than 23 million merchants are onboarded — [Google India blog](https://blog.google/intl/en-in/products/explore-communicate/google-pay-advancing-payments-credit-and-commerce-in-india/)
- The Google Pay for Business app also shows the merchant's ratings and reviews — [Google Pay for Business App Store](https://apps.apple.com/in/app/id6475613159)
- ONDC: kiranas join through approved seller network participants such as Paytm for Business, Mystore, eSamudaay or Pincode by PhonePe — [Elixir Retail ONDC guide](https://elixirretail360.com/blog/ondc-for-retailers-kirana-supermarket/); [Kaarobari ONDC apps list 2026](https://kaarobari.com/en/guides/ondc-buyer-apps-list)
- About 2.06 lakh merchants were transacting on ONDC by 31 Dec 2025 (PIB figure, reported secondhand) — [Elixir Retail ONDC guide](https://elixirretail360.com/blog/ondc-for-retailers-kirana-supermarket/)
- DigiDukaan (a government–ONDC kirana scheme) is described as a B2B stock-ordering network rather than a billing tool — [Zobaze: DigiDukaan 2026](https://pos.zobaze.com/blog/digidukaan)
- Catalogue onboarding to ONDC has historically needed manual data entry. This is the main friction point; the source is a personal project, not an official one — [DEV Community: Dukaan Digital](https://dev.to/isaqureshi/dukaan-digital-teaching-an-ai-to-read-a-kirana-shop-so-small-stores-can-compete-on-ondc-2p0i)

### Inferences
- Loyalty points, a customer purchase-history view and a WhatsApp catalog/eStore are standard in paid kirana POS (GoFrugal, QueueBuster). If DSB Pro lacks customer-level purchase history, it lacks the base layer for loyalty, repeat orders and broadcasts.
- Loyalty points are a liability ledger. In DSB Pro they should be an immutable earn/burn ledger with derived balances, like stock and khata.
- An ONDC listing would mean integrating with a seller network participant, plus catalog and inventory sync. Stock reservation for online orders adds sync and over-sell risk.

### Gaps
- I found no source for "repeat order / usual basket", cashback funded by the merchant, digital receipts sent over WhatsApp/SMS, or broadcast messaging in these kirana products. These may exist but are unverified.
- DotPe and the Dukaan e-commerce platform produced no usable 2025–2026 sources. Whether QueueBuster, GoFrugal or Petpooja push catalogs to ONDC was not confirmed.

## Supply side: in-app stock ordering, distributor price comparison, auto-reorder, distributor credit (BNPL)

### Takeaway
B2B supply for kiranas is led by marketplaces (Jumbotail, which acquired Solv in 2025, plus JioMart Partner and DigiDukaan) rather than POS apps. Distributor or supplier credit is offered as a loan product inside payment apps (Google Pay "supplier credit lines"), and a POS that connects billing to ordering (Jumbotail GoldenEye) is the integrated model.

### Cited Findings
- Jumbotail: a B2B marketplace connecting kiranas with brands and staples producers, with a mobile ordering app, integrated supply chain and last-mile delivery. Its POS is integrated with the marketplace and supply-chain backend — [Business Standard 2019](https://business-standard.com/article/companies/how-grocery-marketplace-jumbotail-is-preparing-kirana-stores-for-the-future-119062300798_1.html); [Deccan Herald](https://www.deccanherald.com/business/a-tech-solution-to-make-kiranas-smart-758539.html)
- Jumbotail has no minimum order value and delivers even single units to small kiranas, per a 2023 company statement — [Jumbotail](https://jumbotail.com/?p=7198)
- Jumbotail raised a $120M Series D and became a unicorn in June 2025. It completed the CCI-approved acquisition of Solv India, extending categories to apparel, footwear, home furnishings, toys and electronics, and claims reach of more than 500,000 small retailers — [YourStory Jun 2025](https://yourstory.com/2025/06/jumbotail-raises-120m-series-d-round-completes-solv-acquisition); [Jumbotail release](https://jumbotail.com/jumbotail-raises-120m-series-d-funding/); [Inc42](https://inc42.com/buzz/jumbotail-becomes-unicorn-with-120-mn-funding-round/)
- Jumbotail and NEC announced a collaboration and investment in March 2026 to bring AI and in-store technology to kirana operations — [Tracxn Jumbotail](https://tracxn.com/d/companies/jumbotail/__kvicGfcrACJPdacCOq_7ovz4ikP2sBU1917OdLG29x4)
- Google Pay for Business offers business loans and supplier credit lines for buying inventory, from ₹10,000 to ₹8 lakh. Google also enables lenders to give merchants sachet loans (2024) — [Google India blog](https://blog.google/intl/en-in/products/explore-communicate/google-pay-advancing-payments-credit-and-commerce-in-india/); [TechCrunch](https://techcrunch.com/?p=2616972)
- "JT POS" in the App Store belongs to SmartOSC Corporation, a Shopify/Magento POS, and is not a Jumbotail product. I found no Jumbotail-branded "JT POS" — [App Store JT POS](https://apps.apple.com/us/app/id6747055261)

### Inferences
- Ordering inside the POS really depends on a single distributor or marketplace partner. A neutral POS like DSB Pro can more realistically offer auto-reorder suggestions from its own stock ledger and sales velocity, plus a purchase order it can share on WhatsApp with the shop's existing distributor, instead of a marketplace integration.
- Supplier khata (payables), as in OkCredit, plus purchase-order history are the prerequisite for any distributor-credit feature.

### Gaps
- I found nothing about JioMart Partner app features in 2025–2026 (ordering, credit, POS). A Jumbotail–JioMart Partner link is unverified.
- I found no product doing distributor price comparison or auto-reorder for kiranas. Unverified, not confirmed absent.

## Kirana POS specifics: weighing scale, barcode, printers, cash drawer, display, shift/Z report, cashier, hold bills, returns, offline

### Takeaway
Paid kirana POS (GoFrugal, QueueBuster, Petpooja Invoice) commonly offer weighing-scale integration, barcode-weighing labels, offline mode, multi-counter billing, role-based cashier permissions, cash drawer and session reports, and a day-end summary. Petpooja's "Barcode AI" (scanning branded items without a prior purchase entry) addresses a kirana-specific problem.

### Cited Findings
- GoFrugal kirana: integrated scales for billing by weight, barcode weighing-scale support, bulk repacking, purchases, inventory, accounting and GST filing — [GoFrugal kirana software](https://gofrugal.com/retail/supermarket-pos/kirana-store-software.html); [GoFrugal grocery software](https://gofrugal.com/retail/supermarket-pos/grocery-store-software.html)
- GoFrugal: a "session tracking report" with an integrated cash drawer and centralized cash collection, to monitor transactions and prevent theft. This is the closest match to a shift or Z report; no explicit "Z report" was found — [GoFrugal store management](https://www.gofrugal.com/retail/store-management-software.html)
- GoFrugal pricing is about ₹8,999/year, a figure from a competitor's blog — [Petpooja blog](https://blog.petpooja.com/industry-business-guides/pos-software-grocery-store-india/)
- Capterra reviewers say GoFrugal's MIS reports are complicated and custom report design is limited — [Capterra GoFrugal](https://www.capterra.com/p/71693/GoFrugal-POS-Software/)
- QueueBuster: connects to compatible weighing scales so item weight is captured automatically during billing, and works offline when connectivity is poor — [QueueBuster kirana page](https://queuebuster.co/grocery/kirana-stores-pos-billing-software); [QueueBuster hypermarket](https://queuebuster.co/grocery/hypermarkets-pos-billing-software); [QueueBuster grocery](https://queuebuster.co/Industries/grocery-pos-billing-software)
- QueueBuster grocery also includes expiry management — [QueueBuster grocery](https://queuebuster.co/Industries/grocery-pos-billing-software)
- Petpooja Invoice (retail): touch UI, GST invoicing, centralized inventory with barcode scanning, multi-counter billing, multi-user access and offline mode — [Petpooja Invoice](https://www.petpooja.com/invoice); [Petpooja Invoice Play Store](https://play.google.com/store/apps/details?id=com.petpooja.retail_invoice&hl=en_IN)
- Petpooja "Barcode AI": lets kiranas scan branded products without a prior purchase entry — [Petpooja blog](https://blog.petpooja.com/finance-compliance/petpooja-invoice-features/)
- Petpooja day-end summary: the whole day on one screen in under 5 minutes. Role-based access lets cashiers bill while only the owner can delete a bill or change a price, and promotions can be capped so cashiers cannot override them — [Petpooja blog](https://blog.petpooja.com/finance-compliance/petpooja-invoice-features/); [Petpooja must-try features](https://blog.petpooja.com/operations-workflows/must-try-features-petpooja-pos/)
- Pine Labs Plutus Smart hosts third-party business apps (billing, etc.) on the payment terminal itself — [Pine Labs Plutus Smart](https://pinelabs.com/products/plutus-smart)

### Inferences
- The features most likely to be checked when comparing DSB Pro with competitors are: weighing-scale capture of weight, barcode-weighing (price-embedded) labels, offline billing, a session or shift cash report with cash drawer, and owner-only delete and price change. "Owner-only delete" matches DSB Pro's no-client-DELETE rule; competitors still allow deletes, while DSB Pro should treat a deletion as a void or reversal entry.
- Scanning unknown branded barcodes without a purchase entry (Petpooja Barcode AI) means selling stock that was never received, which leads to negative stock. If DSB Pro adopts it, the sale should post a provisional stock entry flagged for reconciliation, not silently create stock.

### Gaps
- I found no explicit source for hold/recall bills, customer-facing display, returns/exchanges flow, cashier performance reports, or thermal printer models in these products. These are likely present but unverified.
- I found no explicit "Z report" naming in Indian kirana POS sources.

## Business finance: in-app working-capital loans, GST filing

### Takeaway
Every payments app (PhonePe, Google Pay, BharatPe, Paytm) uses merchant transaction data to offer collateral-free working-capital loans. GST filing appears in POS suites such as GoFrugal.

### Cited Findings
- PhonePe Business app: collateral-free loans through RBI-regulated lenders, from ₹50,000 to ₹7,00,000 with tenure up to 30 months. Eligibility reportedly needs more than ₹15,000/month in PhonePe QR receipts and 3 or more months of activity (third-party listing) — [PhonePe Business Google Play](https://play.google.com/store/apps/details?id=com.phonepe.app.business&hl=en_CA); [UpdateStar](https://phonepe-business.updatestar.com/)
- Google Pay for Business: business loans and supplier credit lines from ₹10,000 to ₹8 lakh — [Google India blog](https://blog.google/intl/en-in/products/explore-communicate/google-pay-advancing-payments-credit-and-commerce-in-india/); [Google Pay for Business help](https://support.google.com/pay-offline-merchants/answer/9232116)
- BharatPe: lending is its most prominent merchant product, with an average ticket of about ₹1 lakh and a weighted average tenure of 11 months, through its NBFC Trillion Loans. It reported FY25 EBITDA positive excluding ESOP costs, and claims 1.7 crore merchants — [Inc42 FY25](https://inc42.com/features/bharatpe-merchant-first-playbook-brings-fy25-turnaround-but-whats-next/); [Wikipedia BharatPe](https://en.wikipedia.org/wiki/BharatPe)
- BharatPe Easy Loans of up to ₹10 lakh (older source, may be stale) — [Entrepreneur](https://www.entrepreneur.com/en-in/finance/bharatpe-beyond-controversies/424428)
- GoFrugal kirana software includes accounting and GST filing — [GoFrugal kirana software](https://gofrugal.com/retail/supermarket-pos/kirana-store-software.html)

### Inferences
- Loans depend on owning the payment flow (QR or soundbox receipts as underwriting data). A POS without payment acquiring cannot offer them natively. DSB Pro's realistic equivalent is a clean, exportable sales and receivables history (from immutable ledgers) that a shop can share with a lender, plus GST-ready exports.

### Gaps
- I found no 2025–2026 Paytm merchant-loan terms, and no detail on Khatabook or OkCredit lending products.
- GST return filing as a service (GSTR-1/3B filing from inside the app) was not confirmed for Khatabook, Bahi, QueueBuster or Petpooja.
