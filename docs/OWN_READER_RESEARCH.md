# Own bill reader — research and trial (27 Dec 2026; option 1 built, `docs/AI_ENTRIES_DESIGN.md` §14)

Owner's question: can DSB Pro read bills itself, without Claude or Gemini, and get better as it learns the items?

## Trial (4 real bills cut out of small screenshots: 2 handwritten, 2 printed; nothing left the machine)

| Reader                             | Where                  | Printed         | Handwritten line amounts | Handwritten names                   | Time              |
| ---------------------------------- | ---------------------- | --------------- | ------------------------ | ----------------------------------- | ----------------- |
| PP-OCRv6 small (Apache-2.0, 31 MB) | phone browser, offline | all lines right | 16 of 17                 | weak                                | ~2 s (server CPU) |
| Qwen3-VL 4B, Q4 (3.4 GB)           | a PC, no graphics card | not tried       | 15 of 17                 | good on one bill, poor on the other | 54 to 72 s        |

- Every wrong line amount broke the bill's sum, so arithmetic finds it. One bill total was misread by both (a 4 written like a y).
- The reader's own angle step turns numbers upside down (an HSN code came out reversed): leave it off, turn the photo first.
- `onnxruntime-web` (MIT) runs both PP-OCRv6 files in Chromium: 1.0 s to find the text, 0.8 s per 6 pieces, one thread. Download
  about 30 MB packed, once. `@paddleocr/paddleocr-js` (Apache-2.0) wraps it; its docs name PP-OCRv5. Not tried on a phone.

## Options

1. **In the app**: PP-OCRv6 + the bill's arithmetic + memory per supplier (what was read → what the owner chose, usual rate and size;
   `ai_learned` holds part of it). Free, offline, private. Names in new handwriting are asked once.
2. **Open models on Cloudflare Workers AI** (the host we already use): 10,000 units a day free, inputs not kept and not used for
   training. By price list, about 5,000 tokens in and 2,000 out per bill: `gemma-4-26b-a4b-it` ~100 bills a day, `qwen3.8-27b` ~12, fewer
   if it thinks longer; neither is on the paid-only list. Not tried.
3. **A shop PC** with an open model: private, but must be on; 1 to 2 minutes a bill.
4. **Retraining** PP-OCR on the shop's bills: its guide asks for 5,000 samples for reading. Keep confirmed strips from the first day.
5. Not useful: Chrome's built-in model (Android support unclear), ML Kit (needs a native app), invoice projects on GitHub (they call a
   model like 2 or 3), the e-invoice QR (header only, big suppliers only; a cheap extra for supplier, number, date and total).

Proposed order: 1, then 2 for names, Claude as the last resort. Silent-corruption risks to design for: a wrong digit that still adds
up (rate against the last cost), a remembered name for a look-alike item (rate must fit too), a size taken as a quantity. Drafts only.
