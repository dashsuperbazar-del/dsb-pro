# Inventory management and owner-insight features in small-retail / grocery POS (India and global)

Scope note: research run 2026-12-05. Baseline POS already has an immutable stock ledger, FIFO profit, purchases, price history, low-stock min level, day book and GST reports; notes flag what goes beyond that. Most feature evidence is vendor marketing or help docs, which show that a feature exists, not that it delivers value. Independent evidence on value for single-store kiranas is thin and is called out where missing. Direct fetches of gofrugal.com / community.gofrugal.com failed: the hosts are not allowed in this session's network settings. GoFrugal claims below come from search-result summaries of those pages, not full-page reads.

## Inventory: batch/expiry, reorder, dead stock, counting, wastage, repacking, kits, PO→GRN, landed cost, supplier comparison

### Takeaway
Indian kirana/supermarket POS products ship the following as standard: batch + expiry tracking, expiry/slow-moving alerts, reorder alerts with supplier-wise PO autofill, repacking (bulk → packets), and partial PO receiving. The baseline already has a static min-level alert. Its biggest inventory gaps are probably expiry/batch, velocity-based reorder suggestions, supplier-wise PO autofill, repacking and stock-count variance.

### Cited Findings
- GoFrugal's supermarket page lists barcode labelling, batch-wise inventory management and "damage and expiry tracking". Its retail POS page adds "expiry and slow-moving stock alerts to reduce waste" and "automated stock replenishment alerts". — [GoFrugal supermarket POS](https://www.gofrugal.com/retail/supermarket-pos/); [GoFrugal retail POS](https://cdn-origin.gofrugal.com/retail)
- GoFrugal's November 2025 newsletter says Batch and Expiry Date columns now appear on the Purchase screen, with Excel import, so batch/expiry is captured at purchase entry. — [GoFrugal newsletter Nov 2025](https://www.gofrugal.com/newsletters/nov-2025.html)
- GoFrugal's procurement page describes reorder alerts that fire before stock runs out, with rule-based and AI-driven ("The Eye") purchase-order generation. — [GoFrugal procurement software](https://www.gofrugal.com/retail/features/procurement-software.html)
- GoFrugal claims demand prediction from sales history, seasonality, lead times and outlet-wise consumption, with recommended reorder quantities (vendor claim, 2026 page). — [GoFrugal inventory management software 2026](https://cdn-origin.gofrugal.com/inventory-management-software.html)
- GoFrugal markets a kirana-specific edition "designed for small and medium-sized grocery or kirana stores". — [GoFrugal kirana store software](https://www.gofrugal.com/retail/supermarket-pos/kirana-store-software)
- A third-party comparison calls batch-wise expiry tracking with HSN codes GoFrugal's core strength for grocery, and lists its price at about ₹8,999/year (may be out of date). — [Petpooja blog: POS software for grocery stores India](https://blog.petpooja.com/industry-business-guides/pos-software-grocery-store-india/)
- Vyapar's grocery pages list batch & expiry tracking, weight and multi-unit pricing, low-stock alerts, category-wise inventory and purchase order management. — [Vyapar grocery POS](https://vyaparapp.in/pos-software/grocery); [Vyapar grocery billing](https://vyaparapp.in/grocery-billing-software)
- Odoo FEFO: picks stock by expiration date rather than receipt date. It requires the Expiration Dates setting and lot/serial tracking, can be set per product category or location, and automatically takes any shortfall from the next-soonest-expiring lot. — [Odoo 17 FEFO removal](https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/shipping_receiving/removal_strategies/fefo.html); [Odoo removal strategies](https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/inventory/shipping_receiving/removal_strategies.html)
- Odoo expiry alerts: an "Expiration Alerts" filter on Lots/Serial Numbers, driven by an Alert Date configured on the product. — [Odoo expiration dates](https://www.odoo.com/documentation/master/applications/inventory_and_mrp/inventory/product_management/product_tracking/expiration_dates.html)
- Loyverse: per-item low-stock threshold, daily 10:00 AM low-stock email (on by default), and stock-alert filters. Its purchase orders can autofill "All items from supplier" or "Low stock items from supplier" and support partial receiving. — [Loyverse low stock help](https://help.loyverse.com/help/low-stock); [Loyverse Advanced Inventory](https://loyverse.com/advanced-inventory)
- Loyverse supports full or partial inventory counts by barcode scanner or manually. No native variance report was found. Variance reporting appears in third-party add-ons: WISK for Loyverse, and Shopify's Restock app, which shows variance in units and dollars. — [Loyverse Advanced Inventory](https://loyverse.com/advanced-inventory); [WISK Loyverse integration](https://www.wisk.ai/pos/loyverse); [Shopify Stocky low stock](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/inventory-management/stocky/inventory-management/low-stock)
- Zoho Inventory: the reorder threshold is "calculated based on your historical average demand and safety stock" and alerts the user to create a PO. G2 lists reorder-point and EOQ suggestions. A Zoho community post asks for automatic reorder-point recommendations from sales data, which suggests this was not fully automatic when written (undated forum post). — [Zoho Inventory item reorder](https://www.zoho.com/inventory/kb/items/item-reorder.html); [G2 Zoho Inventory features](https://www.g2.com/products/zoho-inventory/features); [Zoho community: Recommended Reorder Point](https://help.zoho.com/portal/fr/community/topic/recommended-reorder-point)
- Lightspeed Retail Insights gives suggested order quantities for non-seasonal replenishment, "considering past sales volumes and stockouts". A separate seasonality-forecasting release covers seasonal items. — [Lightspeed launches Retail Insights](https://lightspeedhq.com/news/lightspeed-launches-retail-insights); [Lightspeed seasonality forecasting](https://www.lightspeedhq.com/news/lightspeed-unveils-seasonality-forecasting-to-help-retailers-increase-profit-and-reduce-days-out-of-stock/)
- A third-party summary claims Lightspeed users "reduce stockouts by 26% for top-selling items". This is unverified against Lightspeed's own materials. — [Trend Hunter: Lightspeed insights](https://www.trendhunter.com/trends/lightspeed-insights)
- Repacking (GoFrugal FAQ, per search summary): a repack screen converts a bulk item into smaller packed items, reducing bulk stock and increasing packed stock. — [GoFrugal FAQ: Repacking](https://community.gofrugal.com/portal/en/kb/articles/faqs-repacking)
- ERPNext has a dedicated "Repack Entry" stock entry type for converting one item into another. — [ERPNext Repack Entry](https://docs.frappe.io/erpnext/repack-entry)
- Marg ERP: a "Loose" field in the item master, enabled via Control Room, aimed at Krishi Mandi trade, and a Packing field. No dedicated kirana repack workflow was found. — [Marg Care: enable loose field](https://care.margcompusoft.com/margerp/inventory-master/95524/1/How-to-enable-loose-field); [Marg Care: enable packing](https://care.margcompusoft.com/margerp/inventory/1659/1/How-to-enable-packing-in)
- GST nuance for loose vs packed: the same commodity in loose and pre-packed/labelled form should be kept as two separate items because the GST treatment can differ (packed may carry GST while loose may be nil-rated). The guide also says selling a 25 kg labelled bag loose does not attract GST (Petpooja operations guide; verify against current GST notifications). — [Petpooja Grocery & Kirana Store Operations Guide (PDF)](https://blog.petpooja.com/templates-checklist/grocery-store-operations-guide/downloads/Grocery%20and%20Kirana%20Store%20Operations%20Guide%20-%20Petpooja.pdf)
- The same guide suggests a kirana metric: sum the month's write-offs for expiry, damage and spoilage, divided by that month's sales. This implies wastage logging with reason codes. — [Petpooja operations guide](https://blog.petpooja.com/templates-checklist/grocery-store-operations-guide/)
- Benchmark (general retail, not kirana-specific, underlying data unnamed): obsolescence write-offs in perishables are about 1–5% of net sales, approaching ~10% including discounting losses. — [Outlook India: freshness as hidden profit lever](https://www.outlookindia.com/amp/story/xhub/featured-insights/why-freshness-is-the-hidden-profit-lever-in-retail-supply-chains)
- Kirana Club reports a 6–8% FMCG returns rate in one state, covering expiry and damage combined, with no breakdown. — [Kirana Club: FMCG returns, expiry & damages in GT](https://kirana.club/resources/fmcg-returns-expiry-damages-gt)
- Academic work: multiple expiration dates on the shelf for the same product contribute measurably to grocery food waste (INFORMS MSOM, 2023; abstract only, geography unclear). — [Multiplicity in Product Expiration Dates and Food Waste](https://pubsonline.informs.org/doi/10.1287/msom.2023.0607)
- A distributor federation (AICPDF) alleges that FMCG companies push near-expiry and non-moving stock through quick-commerce. This is a trade-body claim. — [Storyboard18](https://www.storyboard18.com/how-it-works/fmcg-cos-dumping-near-expiry-products-through-quick-commerce-aicpdf-46716.htm)

### Inferences
- **Highest-value inventory gaps vs the baseline:** (1) batch + expiry captured at purchase, with a near-expiry list and FEFO suggestion; (2) velocity-based reorder suggestion (avg daily sales × lead time + safety stock) replacing a static min level; (3) supplier-wise PO autofill from low-stock items, then receive against the PO (GRN) with partial receipt; (4) repack conversion (bulk → packets) posting a consume line and a produce line to the immutable ledger. Cost roll-up = bulk FIFO cost ÷ yield, plus packing material, with wastage recorded as a reason-coded loss. These four appear in nearly every India grocery product surveyed.
- Repacking fits an immutable-ledger design: one atomic "conversion" event with an out-movement on the bulk SKU and an in-movement on the packed SKU, carrying cost through. The loose and packed SKUs should stay distinct for GST.
- Stock counting with a variance report is commonly a gap even in global POS (Loyverse needed add-ons). A scan-to-count session that posts reason-coded adjustment events (not overwrites) would match the ledger model, and could be a differentiator.
- Shrinkage/wastage logging with reasons (expired, damaged, rat/pest, theft, self-use) feeds the write-off ÷ sales metric that Petpooja recommends.
- Dead/slow stock reports are cheap to derive from the existing ledger (days since last sale, stock value × age).

### Gaps
- No independent study found that quantifies the value of expiry tracking or auto-reorder for single-store kiranas. All value claims are vendor claims.
- No source found on landed cost (freight/loading apportionment) in kirana POS, or on multi-supplier price comparison screens. These are likely ERP-tier features not prominent in kirana marketing.
- No source found on recipe/kit/bundle items specifically for kirana (e.g. festival hampers). ERPNext Product Bundle exists in general knowledge, but was not verified in this session.
- No kirana-specific figure was found for near-expiry loss as a percentage of sales.
- The GoFrugal repack doc could not be read in full (host blocked), so cost roll-up details are unverified.

## Pricing & promotions: MRP vs selling price, margin rules, auto price update, schemes (buy X get Y, distributor free goods), happy hour, customer-group price lists, coupons

### Takeaway
MRP-anchored pricing (sell at MRP or below, show "savings vs MRP") and rule-based free-item schemes are well documented. Auto-updating selling price when purchase cost changes is weakly documented in Indian kirana tools, which may be a differentiator. It must never exceed MRP.

### Cited Findings
- An AccountGST retail POS document describes pricing modes: MRP as the default selling price; MOP (selling price) paired with MRP, with the difference shown as customer savings; a fixed-price mode that stops operators changing the selling price; and dynamic price lists with discount rules. — [AccountGST Retail & POS Management (PDF)](https://accountgst.com/images/Retail%20&%20POS%20Management.pdf)
- myBillBook says a purchase order can pull the latest price and GST code from the supplier, and that every sale feeds a live P&L showing the day's sales, costs and margin. — [myBillBook](https://mybillbook.in/s/?p=30682)
- ERPNext Pricing Rule with "Product Discount" implements buy-X-get-Y. The "Same Item" checkbox gives the same item free; otherwise a different free item can be chosen. Buy 2 get 1 = min qty 2, free qty 1. The free row is added at rate 0. Rules can be limited by item, party, quantity, value, date, warehouse and more. — [ERPNext Buy 1 Get 1 Free](https://docs.frappe.io/erpnext/setting-up-buy-1-get-1-free-pricing-rule); [ERPNext Pricing Rule](https://docs.frappe.io/erpnext/pricing-rule)
- ERPNext "Promotional Scheme" manages pricing across multiple items/groups with different parties and conditions. "Don't Enforce Free Item Qty" allows editing the free row when stock is short. — [ERPNext Promotional Scheme](https://docs.frappe.io/erpnext/user/manual/en/promotional-scheme); [ERPNext Pricing Rule](https://docs.frappe.io/erpnext/pricing-rule)
- A Frappe forum user notes there is no out-of-the-box "buy 2, cheapest third item free" option. — [discuss.frappe.io: Buy 2 get 1 free](https://discuss.frappe.io/t/buy-2-get-1-free/68809)
- Vyapar grocery lists weight and multi-unit pricing (e.g. sell by kg / packet / carton). — [Vyapar grocery POS](https://vyaparapp.in/pos-software/grocery)
- Business Standard (2018, dated) reports local stores adopting technology and discount schemes, including loyalty point alerts, to compete with large rivals. — [Business Standard 2018](https://business-standard.com/article/management/local-stores-adopt-technology-discount-schemes-to-take-on-big-rivals-118012400466_1.html)

### Inferences
- For a kirana, the most useful pricing features are probably: (a) a margin-on-cost or margin-on-MRP rule per category; (b) on a new purchase with a changed cost, a review list of "suggested new selling prices", capped at MRP and never silently applied (consistent with immutable price history); (c) multi-unit / loose-weight pricing; (d) the MRP-savings line on the bill.
- Distributor schemes (free goods received on purchase, e.g. "10+1") matter on the purchase side. Free quantity received should lower the effective unit cost in FIFO, which is a silent data-corruption risk if it is entered as a zero-cost separate line versus a cost-averaged batch. No source was found documenting how Indian kirana POS handle this.
- Customer-group price lists (wholesale vs retail rate) appear in ERP tools via party conditions. For a kirana this maps to "customer-wise rate list" for bulk/hotel buyers.

### Gaps
- No source found documenting happy-hour or time-based pricing in kirana POS. This is probably low value for grocery, and there was no evidence either way.
- No source found on coupon usage effectiveness in Indian kiranas.
- No verified source in this session for the Legal Metrology rule barring sale above MRP. Treat it as a known regulatory constraint needing legal citation.
- No source on distributor purchase-scheme (free goods) handling in Marg/GoFrugal/Vyapar was retrieved.

## Analytics: ABC, hour/day heatmap, basket analysis, category margin, retention/RFM, cash-flow forecast, credit ageing, staff performance, daily owner summary

### Takeaway
Credit ageing with WhatsApp reminders and a daily owner summary are the analytics most clearly productised for Indian SMBs. ABC and slow/fast-moving analysis appear in ERP-tier tools. No kirana-focused evidence was found on the value of basket analysis, RFM or hourly heatmaps.

### Cited Findings
- Zoho ERP retail analytics lists "ABC classification and slow/fast-moving item analysis". — [Zoho ERP retail analytics](https://www.zoho.com/erp/verticals/retail/retail-analytics-software/)
- TallyPrime receivables ageing uses default slabs of 0–45, 45–90, 90–180 and >180 days (customisable), with payment reminders. — [TallyPrime: track receivables, ageing, reminders](https://tallysolutions.com/business-guides/how-to-track-receivables-aging-and-send-payment-reminders-in-tallyprime/)
- Tally publishes a guide to "5 numbers every business owner should see every morning", the dashboard concept for a daily owner summary. — [TallyPrime morning dashboard](https://tallysolutions.com/business-guides/numbers-every-business-owner-should-see-every-morning-in-tallyprime-dashboard/)
- Accountune (India, 2026, vendor page) offers a customer outstanding report with ageing buckets (0–30 / 30–60 / 90+) and WhatsApp reminders sent from the report. — [Accountune business reports](https://accountune.com/business-reports-software)
- CredFlow integrates with Tally to deliver daily reports via WhatsApp. — [SoftwareOne: CredFlow](https://platform.softwareone.com/product/credflow-business-analytics/PCP-3245-6005)
- Petpooja's retail analytics guide recommends a daily sales report (total sales, number of bills, average bill value) and a separate customer-dues report. — [Petpooja retail analytics reports](https://blog.petpooja.com/procurement-cost-control/retail-analytics-reports/)
- Zoho POS has retail analytics and a receivables report, and logs WhatsApp notification status. — [Zoho POS retail analytics](https://www.zoho.com/en-gb/pos/features/retail-analytics.html); [Zoho POS reports help](https://www.zoho.com/en-in/pos/resources/help/reports.html)
- Lightspeed has interactive sales-trend visualisations and natural-language questions on sell-through and stockout risk (Edge 2026). — [Lightspeed Retail Insights](https://lightspeedhq.com/news/lightspeed-launches-retail-insights); [Lightspeed Edge 2026 recap](https://www.lightspeedhq.com/blog/edge-virtual-2026-product-showcase-recap/)
- Redseer (2024) lists capital raising, supplier payments and invoicing among kirana financial challenges. It sees an opportunity in integrated analytics, payment and inventory tools. — [Businessworld on Redseer](https://businessworld.in/article/indian-kirana-stores-rapidly-adopting-digital-solutions-redseer-533445); [Redseer: All roads lead to kirana](https://redseer.com/articles/all-roads-lead-to-kirana/)
- Inc42, citing Redseer, reports that three in four kiranas had no exposure to technology platforms (older article; date not confirmed). — [Inc42](https://inc42.com/buzz/with-tech-startups-on-its-side-kirana-store-inventory-gets-digitised/)

### Inferences
- **Priority for a kirana owner:** (1) credit (udhaar) ageing with one-tap WhatsApp reminder, since cash tied in credit is the main working-capital pain Redseer names; (2) a daily owner summary push covering sales, bills, average bill, gross profit (FIFO), cash vs UPI vs credit, new credit given, collections, low-stock count and near-expiry count; (3) dead/slow stock value; (4) margin by category. All are derivable from the existing day book, FIFO profit and ledger.
- Hour/day heatmaps and ABC are cheap to compute and help staffing and shelf decisions, but no kirana-specific evidence of value was found.
- A cash-flow forecast could combine supplier dues (purchases) and expected customer collections. No kirana product documenting this was found.

### Gaps
- No source found on basket analysis / "frequently bought together" in kirana POS, or on its measured value.
- No source found on RFM or customer-retention analytics in Indian kirana tools.
- No source found on staff/cashier performance reports in kirana POS (likely low priority for single-owner stores).
- No source found showing a single India kirana POS that natively sends a daily WhatsApp owner summary. CredFlow does this for Tally users.

## Customer: loyalty (points vs cashback), membership, home-delivery subscriptions (milk/bread), customer-wise rate lists

### Takeaway
Evidence for kirana loyalty programs is weak and mostly anecdotal. A small 2025 study found most kirana owners didn't know about rewards, and abstract points schemes engaged poorly. Daily milk/bread subscriptions are a proven consumer habit in India, served by dedicated apps rather than kirana POS. That is a possible gap, but kirana-routed subscription evidence was not found.

### Cited Findings
- A Ninjacart UX case study (2025, 15 Bengaluru kirana owners) found 86.67% (13/15) did not know rewards existed. Low engagement was attributed to "abstract" coin accumulation without a tangible payoff. This is about B2B supplier rewards to kiranas, not consumer loyalty, and is a small, non-peer-reviewed sample. — [Contra case study: milestone-driven rewards for kirana stores](https://contra.com/p/mU3omcQg-boosting-adoption-milestone-driven-rewards-for-kirana-stores)
- Billclap (practitioner advice) says free loyalty programs (points or cashback) suit small Indian retailers better than paid membership, because customers hesitate to pay upfront. — [Billclap loyalty guide](https://www.billclap.com/blog/loyalty-programs-101-a-beginners-guide-for-small-retailers-in-india)
- IIMA working paper (Vyas & Sinha, 2008, dated, organised grocery in Ahmedabad) gives an exploratory study of loyalty practices and consumer expectations. — [IIMA: Loyalty Programmes: Practices, Avenues and Challenges](https://www.iima.ac.in/publication/loyalty-programmes-practices-avenues-and-challenges)
- A vendor argues that UPI adoption, including among kiranas and rural consumers, removes the logistics barrier to cashback disbursement (marketing claim). — [VerifyApp blog](https://www.verifyapp.in/blogs/loyalty-programs-are-solving-fmcg-biggest-growth-challenge)
- Milk subscriptions: Milkbasket (20+ cities, 40+ milk brands, delivery by 7 AM), built on India's existing doorstep-milk habit after the founders studied local doodhwalas. Farm Direct 24 lets users set quantity and period and pause/modify until 10 pm for the next day. FTH Daily, DailyMoo, bbdaily, Ananda and Gramathupaal also exist. — [Milkbasket App Store](https://apps.apple.com/IN/app/id1088165798?mt=8); [YourStory 2019 on Milkbasket](https://yourstory.com/2019/02/milkbasket-corner-shop-online); [Farm Direct 24](https://apps.apple.com/ms/app/farm-direct-24/id1573926531); [FTH Daily](https://apps.apple.com/in/app/fth-daily/id1482479545)
- Customer-group pricing: ERPNext pricing rules can be restricted by party, and Promotional Schemes by parties/conditions. — [ERPNext Pricing Rule](https://docs.frappe.io/erpnext/pricing-rule); [ERPNext Promotional Scheme](https://docs.frappe.io/erpnext/user/manual/en/promotional-scheme)
- GoFrugal's kirana page markets customer data and loyalty as part of the kirana edition ("analyze sales data to win customers and promote loyalty"). — [GoFrugal kirana store software](https://www.gofrugal.com/retail/supermarket-pos/kirana-store-software)

### Inferences
- For a kirana, a simple, tangible scheme (e.g. instant cashback as a credit-ledger balance, or "₹X off at ₹Y spend") is likely to outperform abstract points, per the Ninjacart and Billclap signals. Any loyalty balance must be ledger-derived and treated as a liability so it cannot be lost under offline conflict resolution.
- A recurring daily-delivery ledger (milk/bread/newspaper "subscriptions" with pause/skip and month-end billing to the customer's khata) fits the kirana's existing credit-customer model. Dedicated apps prove consumer demand, but no source shows kiranas running it via their POS.
- Customer-wise rate lists (hotel/caterer buyers) are an existing ERP concept. They are worth adding if the shop has wholesale customers.

### Gaps
- No rigorous study found on kirana consumer-loyalty ROI, or on points vs cashback for kiranas.
- No source found on kirana POS products offering a daily-delivery subscription module.
- No source found on paid membership in Indian kiranas.

## AI features shipped 2025–2026: demand forecasting, AI insights, chat-with-data, purchase-bill OCR

### Takeaway
Two AI features are actually shipping to SMB retailers in 2025–2026. Indian billing apps (Vyapar, myBillBook, Munim, StockMitra) ship purchase-bill OCR that auto-creates purchase entries for review. Global POS vendors (Square, Lightspeed) ship conversational "ask your data" assistants. Fully agentic auto-purchase-ordering is announced but mostly beta or roadmap.

### Cited Findings
- Vyapar "AI-led auto purchase entry": upload a supplier bill (PDF/photo), and the app reads it and fills a purchase entry for review before saving. A phone can act as a scanner for the desktop app. — [Vyapar OCR scanner](https://vyaparapp.in/ocr-scanner-software)
- myBillBook "Scan and record bills": an AI assistant extracts bill data, the user reviews and edits, and stock levels, supplier ledger and purchase records update after saving. — [myBillBook scan & record bills](https://mybillbook.in/s/features/scan-and-record-bills/); [myBillBook help: auto-enter purchase bills](https://mybillbook.featurebase.app/en/help/articles/2564722-how-to-auto-enter-purchase-bills-and-update-stock-from); [myBillBook invoice scanning](https://mybillbook.in/free/invoicing-software/invoice-scanning-software/)
- Munim offers an AI purchase-bill scanner that syncs with party, item and GST records. StockMitra (kirana-focused) offers camera OCR of supplier bills on a higher paid tier. — [Munim AI purchase bill scanner](https://themunim.com/billing-software/ai-purchase-bill-scanner/); [StockMitra on GoodFirms](https://www.goodfirms.co/software/stockmitra)
- Lightspeed launched "AI-powered automation to help retailers eliminate manual inventory entry" (supplier invoice to inventory). — [Lightspeed AI inventory entry](https://www.lightspeedhq.com/news/lightspeed-commerce-launches-ai-powered-automation-to-help-retailers-eliminate-manual-inventory-entry/)
- Square AI: conversational assistant in the Square Dashboard, in US public beta in 2025. Its October 2025 update added local data (weather, events), pinned visualisations and mobile. Retailers can ask about top-sellers, excess inventory and best promotions. It launched in Canada in March 2026 at no extra cost. — [Square AI open beta](https://squareup.com/us/es/press/square-ai-open-beta); [Square AI new capabilities](https://squareup.com/us/en/press/square-releases-ai); [Square AI Canada](https://squareup.com/ca/fr/press/square-ai)
- A Square retailer (6 stores) says Square AI replaced CSV exports to Excel and estimates it saved "20 to 30 hours" (vendor-published testimonial). — [Square: Comfortably Chic](https://squareup.com/us/en/the-bottom-line/operating-your-business/square-ai-comfortably-chic)
- Lightspeed AI: natural-language questions on sell-through and stockout risk. Agentic features (e.g. auto-drafting POs for one-click approval) are in opt-in beta or stated as future direction (2026). — [Lightspeed AI agentic capabilities](https://www.lightspeedhq.com/news/lightspeed-ai-expands-from-insights-to-action-with-new-agentic-capabilities-for-retail/); [Lightspeed Edge 2026 recap](https://www.lightspeedhq.com/blog/edge-virtual-2026-product-showcase-recap/)
- Zoho ERP retail: Zia projects demand from historical sales patterns and current velocity. This is not confirmed for Zoho Inventory itself. — [Zoho ERP retail supply chain](https://www.zoho.com/erp/retail/retail-supply-chain-software/)
- GoFrugal "The Eye": rule-based and AI-driven reorder/PO generation (vendor claim). — [GoFrugal procurement](https://www.gofrugal.com/retail/features/procurement-software.html)
- G2's Vyapar listing says the product uses AI to input data from receipts and invoices. — [G2 Vyapar features](https://www.g2.com/products/vyapar/features)
- Redseer (2024) says eB2B platforms help kiranas with demand forecasting and formal credit. — [Business Standard on Redseer eB2B](https://business-standard.com/india-news/india-s-kirana-stores-turns-to-eb2b-innovation-udaan-leads-market-growth-124091900502_1.html)
- A third-party guide claims Square opened a "Managerbot" US beta on 2026-04-28. This is unverified against Square sources. — [TechnologyAdvice Square AI guide](https://technologyadvice.com/retail/square-ai-guide/)

### Inferences
- Purchase-bill OCR is the AI feature with the clearest kirana payoff: purchase entry is the most tedious data entry. It is also the main source of cost errors that corrupt FIFO profit. It must land as a draft that the owner confirms, never auto-posting to the immutable ledger (silent data-corruption risk if mis-read quantities or rates post directly). This should also be routed behind an adapter (provider-agnostic).
- "Chat with your data" is shipping globally, but the evidence is vendor testimonials from multi-store retailers. For a single kirana, a fixed daily summary plus a few canned questions may deliver most of the value at lower risk.
- Demand forecasting for a single store can start as simple velocity × lead time with seasonality and festival flags. Vendor "AI" forecasting claims are unverified.

### Gaps
- No independent accuracy data found for Indian purchase-bill OCR (handwritten or non-standard distributor bills).
- No measured outcome data found on AI forecasting for single-store kiranas. The 26% stockout reduction (Lightspeed) is a third-party summary of a vendor claim.
- No 2025 Vyapar AI release notes found. Vyapar AI claims come from its own OCR page and G2.
- Hosts gofrugal.com and community.gofrugal.com were blocked in this session's network, so GoFrugal page content is based on search summaries only.
