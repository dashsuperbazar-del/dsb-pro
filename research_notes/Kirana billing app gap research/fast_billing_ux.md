# Fast counter-billing (checkout) UX patterns for a phone-first kirana "Quick Bill" PWA

Research date: 2026-12-05. Method: web search (snippets from official help centres, Chromium/W3C/MDN, GS1, NPCI-derived docs, vendor pages). Note: direct page fetches to zoho.com, help.loyverse.com, odoo.com and labnol.org failed in this sandbox (host not resolvable), so some findings rest on search-result extracts of those official pages rather than full-page reads. Vendor marketing claims are flagged as such.

Target screen baseline (for gap mapping): 3 held bills; smart text entry ("kurkure 12 5dz, sugar 2kg", Hindi quantity words, "₹20 of rice"); usage-ranked item tiles; −/+ per line; amount-only line; retail/wholesale switch; hand-off to a separate POS checkout for payment.

## Q1. Global POS patterns (Square, Loyverse, Shopify POS, Lightspeed, Toast, Zoho POS, Odoo POS)

### Takeaway
Mature POS apps converge on: a user-curated item grid (item / variation / category / shortcut tiles) plus an always-available custom-amount keypad; one-tap "parking" of multiple open orders; a payment screen with preset/suggested cash amounts and instant change-due; split tender that is only complete when balance is zero; receipt choice (print / SMS / email) offered after payment; embedded weight/price barcodes for loose goods; and an offline mode that keeps cash sales working and syncs later. The target screen already covers the grid, custom amount and parking; its biggest gaps versus these products are the in-screen tender (suggested cash notes + change due), embedded-barcode parsing, and post-payment receipt choice.

### Cited Findings
Item grid / favourites / categories
- Square's item grid is available on Square POS for iOS and Android, Square Register, Terminal and Handheld; tiles are added via "+" on an empty tile, rearranged by drag in Edit mode, and removed per tile — [Square: Set up item grid](https://squareup.com/help/article/8334-set-up-item-grid)
- Square tile types include item, variation, category and shortcut tiles; tapping a variation tile adds it to the cart immediately without opening item details (i.e. one-tap for a specific size/unit) — [Square: Set up item grid](https://squareup.com/help/article/8334-set-up-item-grid)
- Square on Android/hardware syncs the grid layout to all devices within the same location only; iOS Standard Mode can sync to other locations — [Square: Set up item grid](https://api.squareup.com/help/au/en/article/8334-set-up-item-grid)
- Lightspeed Retail (X-Series) "quick keys": named layouts of product keys grouped into one level of folders (no sub-folders), assignable per register; a layout cannot be deleted while assigned — [Lightspeed X-Series support](https://x-series-support.lightspeedhq.com/hc/articles/212186378)
- Toast Retail Mode uses a shared "speed menu" across all Retail Mode terminals at a location, an on-screen keypad that can be shown/hidden per terminal, and an optional physical 24-key PLU keypad showing all 24 items on one screen — [Toast: Get Started With Retail POS Mode](https://support.toasttab.com/en/article/Get-Started-With-Retail-POS-Mode); [Toast: Order POS Buttons](https://support.toasttab.com/en/article/Toast-for-Restaurant-Retail-Ordering-of-POS-Buttons)
- Lightspeed Retail documents dedicated keyboard shortcuts for the register — [Lightspeed Retail: Keyboard shortcuts](https://retail-support.lightspeedhq.com/hc/en-us/articles/228839547-Keyboard-shortcuts)

Custom amount / open-price items
- Square: custom amounts are entered from the Keypad (in the Menu applet's Keypad tab in the current US app); older flows let you tap "+" to add multiple amounts to one sale — [Square: Process custom sale amounts](https://squareup.com/help/ca/en/article/5429-process-custom-sale-amounts)
- Square lets owners restrict custom amounts via Permissions > Checkout; staff without permission must enter a manager passcode (a fraud/error control on open-price lines) — [Square: Process custom sale amounts](https://square.com/help/us/en/article/5429)
- Shopify POS: an "Add custom sale" tile on the smart grid adds an item not in the catalogue; custom sales report differently from regular product sales — [Shopify: Make a custom sale](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/order-management/custom-sales)
- Shopify's separate "Quick Sale" (Shopify app) is a minimal custom-amount + payment flow that lacks cash tracking, so it is not a substitute for full POS checkout — [Shopify: Create a Quick Sale](https://help.shopify.com/en/manual/shopify-admin/shopify-app/quick-sale/create-quick-sale); [Shopify: Accept payments for Quick Sales](https://help.shopify.com/en/manual/shopify-admin/shopify-app/quick-sale/accept-payment)

Park / recall (multiple open orders)
- Odoo POS: click "+" to put the current order aside and start a new one; click the order numbers to switch between ongoing orders — [Odoo 19 docs: POS use](https://www.odoo.com/documentation/19.0/applications/sales/point_of_sale/use.html)
- Loyverse "open tickets" with optional predefined tickets (Back Office > Settings > Open tickets > "Use predefined tickets") — [Loyverse: predefined open tickets](https://help.loyverse.com/help/how-use-predefined-open-tickets); [Loyverse: open tickets](https://help.loyverse.com/help/m-open-tickets)
- Example hold/recall hotkeys in a desktop POS: F6 = hold invoice, Ctrl+I = open held invoice, reassignable per register (Nama ERP, not one of the target products, given as pattern evidence) — [Nama ERP shortcuts](https://docs.namasoft.com/platform/shortcuts.html)

Tender: quick buttons, change, split
- Shopify POS cash: from Checkout, staff tap one of the suggested amounts below the Cash field or type the amount; by default the exact order amount is pre-entered; POS calculates change — [Shopify: Accepting a cash payment](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/payment-management/cash-payments)
- Shopify changelog (Jan 2026): enter amount handed over and instantly see change due; change amount appears on receipt/order confirmation (described for Quick Sale) — [Shopify changelog: change due calculator](https://changelog.shopify.com/posts/change-due-calculator-for-cash-payments)
- Shopify cash rounding: suggestions show rounded options (e.g. total ending .33 suggests .35/.00/.50); rounding applies only to cash and is printed on the receipt — [Shopify: Cash rounding on POS](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/cash-rounding-on-pos)
- Square cash tender: select a preset amount or tap Custom, then Tender; a connected cash drawer opens on Tender — [Square: Accept cash, cheques and other tender](https://squareup.com/help/gb/article/5177)
- Square split tender: set a custom amount per tender and charge each in turn; the sale is not complete until there is no remaining balance; an incomplete split may time out after five minutes and void prior partial payments (regional article) — [Square: Process split tender payments](https://squareup.com/help/us/en/article/5097-process-split-tender-payments-with-square); [Square AU split tender](https://squareup.com/help/au/en/article/5097-process-split-tender-payments-with-square)
- Odoo "One-click Payment" skips the payment screen with shortcut buttons for previously used methods, but Odoo warns it assumes exact amount received; use the normal Payment screen when change is due — [Odoo: Payment methods](https://www.odoo.com/documentation/master/applications/sales/point_of_sale/payment_methods.html)
- Preset cash-note buttons (e.g. 5, 50, 100, 200) in Odoo come from third-party modules, not core — [Odoo Apps: eg_pos_quick_payment](https://apps.odoo.com/apps/modules/18.0/eg_pos_quick_payment)

Receipts
- Shopify "customer receipt selection": after payment, the device is turned to the customer to choose how to receive the receipt (email, SMS text); also selectable on a customer-facing display — [Shopify: Customer receipt selection](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/receipt-management/customer-receipt-selection)

Weight / embedded barcodes
- Loyverse embedded-weight format: YYCCCCCWWWWWX — prefix "20" or "02" (EAN-13) or "2" (UPC-A), 5-digit item SKU zero-padded, 5-digit weight in grams ("01750" = 1.750 kg), checksum — [Loyverse: How to scan barcodes with embedded weight](https://help.loyverse.com/help/barcodes-with-embedded-weight)
- Loyverse sells items by piece or by weight with a price per weight unit set in Back Office — [Loyverse: How to sell items by weight](https://help.loyverse.com/help/how-sell-items-weight)
- Odoo default nomenclature: Weighted Product = EAN-13 `21.....{NNDDD}` (weight, 3 decimals); Priced Product = `23.....{NNNDD}` (price, 2 decimals); first matching rule wins; product barcode stores zeros in the variable positions — [Odoo 17 docs: Default barcode nomenclature](https://www.odoo.com/documentation/17.0/applications/inventory_and_mrp/barcode/operations/barcode_nomenclature.html); [Odoo 13 docs](https://www.odoo.com/documentation/user/13.0/inventory/barcode/operations/barcode_nomenclature.html)
- Zoho POS embedded barcode configuration has Prefix (optional if only one config), SKU, Weight and Amount fields; configs can be marked inactive or deleted — [Zoho POS: Embedded barcode](https://www.zoho.com/en-in/pos/resources/help/embedded-barcode.html)
- Zoho POS October 2026 release: option to override item default price and compute selling price from the barcode amount field; currently Windows app only — [Zoho community: What's New Oct 2026](https://help.zoho.com/portal/en/community/topic/whats-new-in-zoho-pos-oct-2026)
- Toast also supports configurable embedded barcodes (prefix, product number, optional check digit, amount, check digit) — [Toast: Configure Embedded Barcodes](https://support.toasttab.com/en/article/Configure-Embedded-Barcodes)

Offline
- Shopify POS offline: cash and custom payment methods still accepted; orders/inventory sync automatically on reconnect — [Shopify: POS offline features](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/selling-offline/offline-features)
- Square offline: pending offline card payments on Register/Terminal expire after 72 hours if not uploaded and cannot be recovered; 24-hour upload is recommended; per-transaction max can be set; no decline notifications while offline — [Square: Offline payments time limits](https://squareup.com/help/us/en/article/8106-offline-payments-time-limits); [Square: Process payments with offline mode](https://squareup.com/help/article/5095-process-payments-with-offline-mode)
- Odoo POS runs in any browser and keeps working while temporarily offline; offline orders sync on reconnect — [Odoo 16 docs: Point of Sale](https://odoo.com/documentation/16.0/applications/sales/point_of_sale.html); [Odoo POS features](https://ODOO.com/app/point-of-sale-features)

### Inferences
- Catalogue of patterns the Quick Bill screen lacks (ranked by expected speed/accuracy gain for a kirana counter):
  1. In-screen tender: "Exact", then next-higher Indian note suggestions (e.g. bill ₹347 → ₹350/₹400/₹500/₹2000) with live change-due, rather than handing off to a separate checkout (Shopify/Square pattern). Removing the hand-off removes at least one screen transition per bill.
  2. Split tender "cash + UPI + udhaar" that refuses to close until balance = 0 (Square rule) — maps to the confirmed shop policy "cash up to actual receipts, remainder against balance".
  3. Variation-level tiles (Square): a tile for "Sugar 1kg" or "Kurkure ₹10" that adds without a picker.
  4. Permissioned open-price/amount-only lines (Square manager passcode) to curb the amount-only line becoming an error/fraud channel.
  5. Embedded weight/price barcode parsing with a configurable prefix (Loyverse/Odoo/Zoho) — even if the shop has no scale printer today, it is cheap to add and future-proofs loose-item billing.
  6. Post-payment receipt choice (WhatsApp / print / none), customer-facing.
  7. Shared/synced tile layout per shop (Square/Toast) rather than per device.
- Odoo's warning about one-click exact payment supports keeping a visible "change due" step whenever cash tendered differs from total.

### Gaps
- Square/Shopify quick-tender button algorithms (which notes are suggested) are not documented in what I found; Shopify's rounding example is the only concrete rule.
- Could not retrieve Zoho POS, Loyverse or Odoo pages in full (host blocked in sandbox); details come from search extracts of the official pages.
- No information found on customer-attach UX specifics (phone-number lookup speed) in these products within the call budget.

## Q2. Indian quick billing (Vyapar, myBillBook, GoFrugal, QueueBuster, Petpooja, voice billing, photo-of-list, loose items by weight)

### Takeaway
Indian billing apps compete on keyboard shortcuts, barcode billing, multiple simultaneous bills, scale integration, and WhatsApp PDF bills. Voice billing in Hindi/Hinglish exists mostly in newer AI-first entrants (Pilloo AI, DesiQR, Khata Bhai, BillZap, Udyog Maya); I found no evidence that Vyapar, myBillBook or Khatabook ship Hindi voice billing in their main apps. Photo/OCR features in the established apps target purchase bills (supplier invoices), not customer order lists — photo-of-shopping-list-to-bill is an open gap in the market.

### Cited Findings
- myBillBook launched POS Billing at no extra cost; every option on the POS screen has a keyboard shortcut (search/add items, add customer, save & print); barcode scan populates invoice details — [ThePrint/ANI release](https://theprint.in/ani-press-releases/mybillbook-launches-pos-billing-a-complete-billing-and-inventory-solution-for-retailers-and-franchises/789737); [myBillBook POS](https://mybillbook.in/pos)
- myBillBook cloud-POS page lists keyboard shortcuts, item-first billing, counter printing, and recommends multiple active bills during rush hours (vendor marketing) — [myBillBook cloud POS](https://mybillbook.in/s/cloud-pos)
- myBillBook POS billing is usable in a web browser — [myBillBook help: POS billing on web](https://mybillbook.featurebase.app/en/help/articles/2795950-how-to-use-pos-billing-and-barcode-printing-on-web)
- Vyapar markets "fast counter billing with barcode scanning and shortcut retail billing"; no published POS key map found — [Vyapar llms.txt](https://vyaparapp.in/llms.txt)
- Vyapar's OCR feature is "AI-led auto purchase entry" from supplier bills, not customer lists — [Vyapar OCR scanner](https://vyaparapp.in/ocr-scanner-software)
- Vyapar supports a Hindi interface (UI language, not voice) — [Digital Terminal](https://digitalterminal.in/news/16527.html)
- A 2026 IJERT paper describes a research prototype "Vyapar AI" (voice-first, offline, Hindi/English) and classifies the commercial Vyapar app as GUI-first, not voice-first — [IJERT paper](https://www.ijert.org/vyapar-ai-voice-first-business-assistant-for-small-enterprises-ijertv15is061078)
- Pilloo AI, launched by the Andhra Pradesh CM, billed as India's first voice-based billing & accounting AI agent for SMBs; first release supports Hindi, Telugu, Tamil, Kannada, English — [The Wire/PTI](https://m.thewire.in/article/ptiprnews/pilloo-ai-launched-as-indias-first-voice-based-billing-accounting-ai-agent-for-small-and-medium-businesses-launched-by-andhra-pradesh-cm); [NewsBytes](https://www.newsbytesapp.com/news/science/andhra-pradesh-launches-pilloo-ai-indias-1st-voice-based-billing-app/tldr)
- DesiQR pipeline: speak order in any Indian language → Sarvam AI transcribes → Gemini matches catalogue → invoice fills (maker's description on Product Hunt) — [Product Hunt: DesiQR](https://www.producthunt.com/p/desiqr)
- Khata Bhai: WhatsApp-based tool with voice billing in Hindi/English/Hinglish (directory listing) — [Capterra: Khata Bhai](https://www.capterra.com/p/10039639/Khata-Bhai/)
- BillZap (self-published, promotional) claims voice billing in 12 Indian languages and marks Vyapar as lacking voice billing — [BillZap blog](https://billzap.netlify.app/blog/billzap-free-gst-billing-app-india/)
- No evidence found of a Khatabook Hindi voice-billing launch; Khatabook coverage found was bookkeeping/reminders — [VARINDIA: Khatabook bot call reminders](https://varindia.com/news/khatabook-launches-automated-bot-call-reminder-feature)
- Vendor claim: Indian kirana customers expect bills as WhatsApp PDFs rather than email or printed slips — [Dukaan AI review (dev.to, promotional)](https://dev.to/humeshdeshmukh/best-ai-khata-app-for-kirana-stores-in-india-2026-dukaan-ai-review-408a)
- Small businesses routinely receive handwritten notes and images over WhatsApp — [YourStory: OCR and MSME bookkeeping](https://yourstory.com/smbstory/ocr-and-the-future-of-msme-bookkeeping-in-india); Tally's "Docs by Ira" handles handwritten bills and WhatsApp photos (purchase side) — [Tally Solutions](https://tallysolutions.com/tally/tallyprime-ai-invoice-processing-indian-smes/)
- Vendor claim of 93–99% field accuracy for handwritten Indian invoice OCR, dependent on validation workflow — [AI Accountant](https://www.aiaccountant.com/blog/handwritten-invoice-processing-india)
- GoFrugal: direct scale integration for barcode + weight billing; mixed carts (scan packaged item and weigh loose item on the same screen) on mobile POS — [GoFrugal: barcode and weight-based billing](https://www.gofrugal.com/billing-software/barcode-weight-based-billing-pos.html)
- GoFrugal describes two methods for weighed F&V items: scale prints a label that the POS scans, or scale is wired directly to the POS — [GoFrugal community: GoBill F&V](https://community.gofrugal.com/portal/en/community/topic/gobill-takes-a-big-stride-towards-perfecting-the-f-v-tech)
- QueueBuster connects to compatible weighing scales so weight is captured automatically during billing — [QueueBuster: kirana POS](https://queuebuster.co/grocery/kirana-stores-pos-billing-software); [QueueBuster: grocery](https://queuebuster.co/Industries/grocery-pos-billing-software)
- Petpooja defines a "quick billing shortcut" concept in its glossary — [Petpooja glossary](https://blog.petpooja.com/glossary/quick-billing-shortcut/)
- GS1: variable-measure items use restricted-circulation prefixes; in-store retailer-assigned codes begin with 02 (GS1 UK) or 02/20–27 (GS1 Belgium-Luxembourg), always in EAN-13; price-embedded formats are national (GS1 UK's 20/28 format encodes sterling and is UK-only); GS1 leaves the in-store label design to the retailer — [GS1 UK: variable measure items](https://www.gs1uk.org/how-to-barcode-variable-measure-items); [GS1 BeLu](https://www.gs1belu.org/fr/media/1601/download); [GS1 summary of prefixes 20–29](https://www.gs1.org/docs/barcodes/SummaryOfGS1MOPrefixes20-29.pdf)
- GS1 is moving variable-measure items towards 2D (GS1 DataMatrix / Digital Link with AIs for weight/price) at POS — [GS1 BeLu: DataMatrix for variable measure](https://gs1belu.org/nl/media/1442/download); [GS1 GSCN 18-346 2D at POS](https://www.gs1.org/docs/barcodes/GSCN_18_346_2d_at_POS.pdf)

### Inferences
- The target screen's smart text bar ("kurkure 12 5dz", "₹20 of rice") is already ahead of mainstream Indian apps, which rely on search + keyboard shortcuts. Voice on top of the same parser is the natural next step and is where AI-first entrants are differentiating.
- "Photo of customer's list / WhatsApp order" → draft bill is not offered by the incumbents found (their OCR is purchase-side). It is a plausible differentiator but accuracy on handwritten Hindi/Hinglish lists is unproven; it should always land as an editable draft with per-line confidence, never auto-finalised.
- For loose items, the India-relevant design is: support 2x/02 prefix in-store EAN-13 with a shop-configurable layout (Loyverse/Odoo/Zoho all make it configurable) because there is no single India-wide price-embedded format in the sources found.
- Multiple concurrent bills during rush (myBillBook) validate the existing "3 held bills"; whether 3 is enough is unverified.

### Gaps
- No GS1 India-specific variable-measure document was found; India practice (prefix, weight vs price, rupee decimals) is unconfirmed.
- No published key maps for Vyapar POS or myBillBook POS.
- No independent (non-vendor) accuracy data for Hindi voice billing or handwritten-list OCR.
- Petpooja retail and QueueBuster specifics (hold bills, quick tender) not retrieved.

## Q3. Speed metrics and checkout-error usability research

### Takeaway
Hard public data is thin and mostly from scanner-equipped grocery lanes: roughly 7–9 items/min in field observation versus ~48 items/min in a vendor scan test. Items-per-minute is the standard front-end KPI. Usability evidence (mostly practitioner or a small academic study) says fewer key presses and stable layouts cut time and errors, and one error can multiply per-customer time.

### Cited Findings
- Zebra/Digimarc vendor test (3 cashiers, 21-item basket): traditional barcodes 48 items/min vs 74 items/min with Digimarc (sponsored, treat cautiously) — [Zebra blog 2019](https://prod-www.zebra.com/ap/en/blog/posts/2019/wish-your-grocery-store-checkout-could-move-faster.html)
- NIOSH/CDC field study: items scanned per cashier per 15 min ranged 48–199 (mean 107.3, ≈7 items/min) — [CDC stacks](https://stacks.cdc.gov/view/cdc/204117/cdc_204117_DS1.pdf)
- Patent background claims an average 550 items/hour (≈9/min) per cashier, unsourced — [USPTO patent 8960549](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8960549)
- Items-per-minute is "one of the most commonly used KPIs" for front-end productivity, but may matter less as checkout options diversify — [Logile](https://www.logile.com/resources/blog/keeping-watch-key-metrics-in-measuring-cashier-performance)
- ASU 2016 applied project on restaurant POS menu organisation: time and number of key presses significantly reduced with the treatment interface; measured selection time, total time and selection accuracy — [ASU repository PDF](https://keep.lib.asu.edu/system/files/c265/WangC_201605_HSE_RestaurantPOSInterfacesMenuOrganizationEfficiency.pdf)
- Practitioner claims: an error can increase per-customer time by a factor of 10; cashiers adapt to an old layout so layout "fixes" can cause more errors — [UX Journal: 16 UX factors of POS](https://medium.com/uxjournal/pos-ux-design-part-one-the-16-ux-factors-in-point-of-sale-b94661936eea); [UXmatters: Designing POS systems](https://uxmatters.com/mt/archives/2018/04/designing-point-of-sale-systems.php)

### Inferences
- Layout stability vs "ranked by use": the evidence that cashiers memorise positions (UX Journal) suggests usage-ranked tiles should re-rank rarely (e.g. pinned positions + a separate "recent/suggested" strip) rather than reshuffle continuously, otherwise muscle memory breaks and mis-taps rise.
- A practical internal metric set: taps per line item, seconds per bill (start to tender), correction rate (− taps / deletes per bill), and amount-only line share. Instrument these before/after each change since no kirana-specific benchmark exists.

### Gaps
- No published taps-per-item or seconds-per-bill benchmark for phone-based or Indian kirana billing.
- No NN/g or Baymard study specific to POS (their checkout research is e-commerce); no peer-reviewed cashier error-rate study on touchscreen POS found.

## Q4. Phone-web technical options (Android PWA first; iOS limits)

### Takeaway
On Android Chrome a PWA can: scan barcodes natively (BarcodeDetector), do Hindi voice input (cloud by default; on-device packs now exist), share PDFs to WhatsApp via Web Share Level 2, deep-link wa.me with prefilled text, and generate UPI intent links/QR. Bluetooth printing works only for BLE printers (many cheap ESC/POS printers are Classic SPP). Web Serial reached Android in Chrome 148 but wired USB ports mostly return empty lists. iOS lacks BarcodeDetector (default) and Web Bluetooth entirely, and speech recognition is not available in Home-Screen web apps.

### Cited Findings
Camera barcode
- BarcodeDetector is supported in Chrome for Android from v83 (requires Google Play Services); Safari iOS has it only behind a flag (disabled by default); Firefox Android unsupported — [caniuse: BarcodeDetector](https://caniuse.com/mdn-api_barcodedetector); [MDN: Barcode Detection API](https://developer.mozilla.org/docs/Web/API/Barcode_Detection_API); [Chrome: Shape detection](https://developer.chrome.com/articles/shape-detection/)
- Chromium expects sites to supply a polyfill where the API is unavailable — [blink-dev Intent to Ship: Barcode Detection](https://groups.google.com/a/chromium.org/g/blink-dev/c/j-PLtssE5fo/m/budv_U6fCwAJ)

Voice (Web Speech API)
- Chrome's webkitSpeechRecognition streams audio to Google's cloud service by default — [MDN: Using the Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API); [AssemblyAI explainer](https://assemblyai.com/blog/speech-recognition-javascript-web-speech-api)
- On-device mode: set `SpeechRecognition.processLocally = true`; `SpeechRecognition.available({langs, processLocally:true})` and `install()` manage language packs (~60 MB each on desktop Chrome); installing packs not matching the user's preferred language needs permission — [MDN: processLocally](https://developer.mozilla.org/docs/Web/API/SpeechRecognition/processLocally); [blink-dev Intent to Ship: On-device Web Speech](https://groups.google.com/a/chromium.org/g/blink-dev/c/VNOok2dbmHM)
- A May 2026 proposal adds a quality hint because processLocally currently treats all on-device models as equivalent — [blink-dev Intent to Ship: On-device Recognition Quality](https://groups.google.com/a/chromium.org/g/blink-dev/c/P8P-x7AnC6I)
- iOS Safari: partial support from 14.5; not available in SFSafariViewController or Home-Screen web apps; not enabled for other WKWebView embedders (affects Chrome on iOS) — [caniuse: speech recognition](https://caniuse.com/speech-recognition); [WebKit bug 225298](https://bugs.webkit.org/show_bug.cgi?id=225298)
- Hindi ASR accuracy (2023 Vistaar benchmark): IndicWhisper avg 13.6% WER; Google STT avg 23.9% WER (14.3% Kathbath → 59.9% on telephone-quality GramVaani); Azure 20%; Nvidia-large 18.6% — [Vistaar (arXiv 2305.15386)](https://arxiv.org/pdf/2305.15386); [AI4Bharat/vistaar GitHub](https://github.com/AI4Bharat/vistaar)

Printing (Web Bluetooth / ESC/POS)
- Web Bluetooth: supported in Chrome Android; not supported in Safari iOS, with no implementation planned for Chromium on iOS (WKWebView) — [caniuse: Web Bluetooth](https://caniuse.com/web-bluetooth); [Web Bluetooth implementation status](https://raw.githubusercontent.com/whatwg/bluetooth/main/implementation-status.md)
- Raw ESC/POS printing over Bluetooth often needs SPP (Classic) support — [DEV: thermal printing from Android web](https://dev.to/arshidkv12/direct-thermal-printing-from-android-web-using-php-escpos-guide-9kl); field reports of BT thermal printers failing from Android Chrome with native print-service workaround — [Odoo forum](https://odoo.com/forum/help-1/bluetooth-thermal-printer-for-android-116961)
- Chrome added "Serial over Bluetooth" (RFCOMM/SPP via Web Serial), shipped on Android in a separate intent — [Chrome blog: Serial over Bluetooth](https://developer.chrome.com/blog/serial-over-bluetooth); [blink-dev: Web serial over Bluetooth on Android](https://groups.google.com/a/chromium.org/g/blink-dev/c/BqUGCcurReE)

Weighing scale (Web Serial)
- Web Serial on Android arrived in Chrome 148 (Beta 8 Apr 2026); only devices configured to expose wired serial ports return non-empty lists; USB serial policy deferred until Android has system-level support — [blink-dev: Web Serial API on Android](https://groups.google.com/a/chromium.org/g/blink-dev/c/HBJ-uYFvkpM); [Notebookcheck](https://www.notebookcheck.net/Chrome-148-Beta-for-Android-adds-Web-Serial-SharedWorker-support.1269721.0.html)
- web-serial-polyfill implements Web Serial over WebUSB but must support each USB-serial chip individually — [blink-dev thread](https://groups.google.com/a/chromium.org/g/blink-dev/c/HBJ-uYFvkpM); [Chrome: Read from and write to a serial port](https://developer.chrome.com/docs/capabilities/serial)

WhatsApp / sharing
- wa.me format: `https://wa.me/<full intl number without 0, +, brackets, dashes>?text=<URL-encoded>`; text only pre-fills, user must press send; `wa.me/?text=` opens a contact picker — [WhatsApp FAQ: click to chat](https://whatsapp.com/faq/en/general/26000030); [Unipile](https://www.unipile.com/fr/?p=275019)
- Web Share Level 2: check `navigator.canShare({files})` then `navigator.share()`; PDFs are in Chromium's permitted types; must be triggered by a user gesture; on Android the promise resolves once data reaches the share target (not proof of delivery) — [web.dev: Web Share](https://web.dev/articles/web-share); [MDN: Navigator.share](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share)

UPI
- Deep link form `upi://pay?pa=<VPA>&pn=<name>&am=<amount>&tr=<ref>&tn=<note>&cu=INR`; pa and pn mandatory per NPCI linking spec copy (Paytm help says pn optional — conflict) — [NPCI linking spec copy (labnol)](https://www.labnol.org/files/linking.pdf); [Paytm: UPI payment link](https://paytm.com/faqs/upi/how-to-make-a-upi-payment-link); [PayU: UPI intent](https://docs.payu.in/docs/pacb-upi-intent-with-s2s-integration)
- NPCI Circular 18: merchant intent calls must include key parameters; mandatory parameters in dynamic QR must be non-editable — [NPCI Circular 18 (2017)](https://www.npci.org.in/PDF/npci/upi/circular/2017/Circular18_BankCompliances_to_enbaleUPIMerchantecosystem_0.pdf)
- NPCI Circular 37: many apps failed to comply with deep-linking spec 1.5.1; developer reports inconsistent parameter handling across bank apps — [NPCI Circular 37](https://www.npci.org.in/PDF/npci/upi/circular/2017/Circular%20on%20Non-compliance%20of%20UPI%20apps%20to%20Deeplinking%20specs%20Circular%2037-%201.11.2017.pdf); [Medium: UPI deep-linking inconsistency](https://medium.com/@thinksantosh/upi-deep-linking-specification-app-developers-mustnt-expect-consistency-of-implementation-across-90b919e077cb)
- Google Pay India documents UPI intent for Android and iOS in-app payments — [Google Pay India: Android in-app](https://developers.google.com/pay/india/api/android/in-app-payments); [iOS](https://developers.google.com/pay/india/api/ios/in-app-payments)

### Inferences
- Camera scan: use BarcodeDetector on Android with a ZXing-family JS/WASM fallback for iOS (fallback library behaviour not verified in this research).
- Voice: Web Speech hi-IN on Android is viable as a convenience layer feeding the existing text parser, with the transcript shown editable before lines commit; cloud dependency means it fails offline unless the on-device hi-IN pack is installed (hi-IN pack availability unverified). Expect WER in the ~14–24% range on clean-to-noisy speech based on 2023 cloud baselines — numbers and units ("dhai kilo", "sawa") must be confirmed visually.
- Printing: plan for (a) BLE printers via Web Bluetooth, (b) Classic SPP printers via Web Serial over Bluetooth on Android Chrome, (c) a share-as-PDF/WhatsApp fallback; iOS has no direct path.
- UPI: a dynamic QR with `am` fixed per bill (non-editable per NPCI) is shown on screen; a static payee QR plus amount is error-prone. A UPI intent link only helps when the customer's phone, not the shop's, opens it — so for counter use, QR display matters more than `upi://` intents. Payment confirmation cannot be read from a QR alone without a PSP/bank callback; the screen should record "UPI claimed" as provisional.
- Financial-integrity note for the target system: voice/OCR/barcode inputs must create the same validated line items as manual entry; amount-from-barcode and amount-only lines change money and should be auditable per line.

### Gaps
- Whether Chrome Android currently offers an on-device hi-IN pack, and its accuracy, was not confirmed.
- No direct confirmation that WhatsApp appears as a Web Share target for PDF files on Android.
- Full NPCI parameter list (`mc`, `tid`, `mam`, `url`) and the current spec version were not retrieved (official spec not public; copies are draft v1.6).
- iOS PWA camera behaviour in standalone mode, and ZXing fallback performance, not researched within budget.
