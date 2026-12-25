// K8: groups GSTR-1 source lines (from get_gstr1_lines) into the GSTR-1 tables. Pure; amounts in paise.
// Scope: a regular-scheme kirana selling at the counter. Unregistered buyers are treated as intra-state (B2CS);
// B2CL (inter-state B2C over ₹1 lakh), exports, nil-rated split and e-commerce are NOT produced.
export type Gstr1SourceLine = {
  kind: 'sale' | 'credit_note' | 'void_invoice' | 'void_credit_note';
  doc_id: string;
  doc_no: string | null;
  business_date: string;
  buyer_gstin: string | null;
  buyer_name: string | null;
  orig_doc_no: string | null;
  orig_date: string | null;
  hsn: string | null;
  unit_name: string | null;
  qty: number;
  rate_bp: number;
  taxable_paise: number;
  tax_paise: number;
  doc_total_paise: number;
};

type Tax = { taxable: number; igst: number; cgst: number; sgst: number };
export type Gstr1Report = {
  b2b: (Tax & {
    gstin: string;
    name: string;
    docNo: string;
    date: string;
    value: number;
    pos: string;
    rate: number;
  })[];
  b2cs: (Tax & { pos: string; rate: number })[];
  cdnr: (Tax & {
    gstin: string;
    name: string;
    noteNo: string;
    date: string;
    value: number;
    pos: string;
    rate: number;
  })[];
  hsnB2b: HsnRow[];
  hsnB2c: HsnRow[];
  docs: { nature: string; from: string; to: string; total: number; cancelled: number }[];
  totals: Tax;
  warnings: string[];
};
type HsnRow = Tax & { hsn: string; uqc: string; qty: number; rate: number };

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};
const pos = (code: string) => (STATES[code] ? `${code}-${STATES[code]}` : code);

const UQC: [RegExp, string][] = [
  [/^(kg|kgs|kilo|kilogram)s?$/, 'KGS'],
  [/^(g|gm|gms|gram)s?$/, 'GMS'],
  [/^(l|lt|ltr|litre|liter)s?$/, 'LTR'],
  [/^(ml|mls|millilitre|milliliter)s?$/, 'MLT'],
  [/^(pc|pcs|piece|nos|no|unit)s?$/, 'PCS'],
  [/^(dz|doz|dozen)s?$/, 'DOZ'],
  [/^(box|boxes)$/, 'BOX'],
  [/^(pkt|pkts|packet|pack|pac)s?$/, 'PAC'],
  [/^(bag)s?$/, 'BAG'],
  [/^(btl|bottle)s?$/, 'BTL'],
  [/^(bdl|bundle)s?$/, 'BDL'],
  [/^(can)s?$/, 'CAN'],
  [/^(ctn|carton)s?$/, 'CTN'],
  [/^(jar)s?$/, 'JAR'],
  [/^(roll)s?$/, 'ROL'],
  [/^(tin)s?$/, 'TIN'],
  [/^(set)s?$/, 'SET'],
  [/^(pair)s?$/, 'PRS'],
  [/^(m|mtr|metre|meter)s?$/, 'MTR'],
  [/^(quintal|qtl)s?$/, 'QTL'],
  [/^(tonne|ton)s?$/, 'TON'],
];
/** GST Unit Quantity Code for a shop unit name; OTH when unknown. */
export function uqcFor(unit: string | null): string {
  // "CTN of 144" (0109) is a carton like any other.
  const u = (unit ?? '')
    .trim()
    .toLowerCase()
    .replace(/ of [\d.]+$/, '')
    .replace(/\.$/, '');
  for (const [re, code] of UQC) if (re.test(u)) return code;
  return 'OTH';
}

/** Last date to report a credit note for an invoice (Sec 34: 30 Nov after the invoice's financial year). */
export function creditNoteDeadline(invoiceDate: string): string {
  const [y, m] = invoiceDate.split('-').map(Number);
  const fyEnd = m >= 4 ? y + 1 : y;
  return `${fyEnd}-11-30`;
}

function split(taxable: number, tax: number, inter: boolean): Tax {
  if (inter) return { taxable, igst: tax, cgst: 0, sgst: 0 };
  return { taxable, igst: 0, cgst: tax, sgst: 0 }; // intra tax held whole; halved once per row at the end
}
function add(a: Tax, b: Tax): Tax {
  return {
    taxable: a.taxable + b.taxable,
    igst: a.igst + b.igst,
    cgst: a.cgst + b.cgst,
    sgst: a.sgst + b.sgst,
  };
}
const zero = (): Tax => ({ taxable: 0, igst: 0, cgst: 0, sgst: 0 });
const neg = (t: Tax): Tax => ({ taxable: -t.taxable, igst: -t.igst, cgst: -t.cgst, sgst: -t.sgst });

function docRanges(nature: string, docs: Map<string, { no: string; void: boolean }>) {
  const byPrefix = new Map<string, { no: string; void: boolean }[]>();
  for (const d of docs.values()) {
    const prefix = d.no.replace(/\d+$/, '');
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), d]);
  }
  return [...byPrefix.values()].map((list) => {
    const sorted = list.sort((a, b) => a.no.localeCompare(b.no, 'en', { numeric: true }));
    return {
      nature,
      from: sorted[0].no,
      to: sorted[sorted.length - 1].no,
      total: sorted.length,
      cancelled: sorted.filter((d) => d.void).length,
    };
  });
}

export function buildGstr1(lines: Gstr1SourceLine[], shopGstin: string | null): Gstr1Report {
  const warnings: string[] = [];
  const shop = (shopGstin ?? '').trim().toUpperCase();
  if (!GSTIN_RE.test(shop))
    warnings.push('Shop GSTIN is missing or invalid (Settings). Place of supply cannot be set.');
  const home = shop.slice(0, 2);
  const b2b = new Map<string, Gstr1Report['b2b'][number]>();
  const cdnr = new Map<string, Gstr1Report['cdnr'][number]>();
  const b2cs = new Map<number, Gstr1Report['b2cs'][number]>();
  const hsnB2b = new Map<string, HsnRow>();
  const hsnB2c = new Map<string, HsnRow>();
  const invoices = new Map<string, { no: string; void: boolean }>();
  const notes = new Map<string, { no: string; void: boolean }>();
  const badGstin = new Set<string>();
  const late = new Set<string>();
  let noHsn = 0;
  let totals = zero();

  const gross = new Map<string, { total: number; lines: number; no: string }>();
  for (const l of lines)
    if (l.kind === 'sale') {
      const g = gross.get(l.doc_id) ?? { total: l.doc_total_paise, lines: 0, no: l.doc_no ?? '' };
      gross.set(l.doc_id, { ...g, lines: g.lines + l.taxable_paise + l.tax_paise });
    }
  const extra = [...gross.values()].filter((g) => g.total - g.lines > 100).map((g) => g.no);
  if (extra.length)
    warnings.push(
      `Bill(s) with delivery/packing charges not included in taxable value: ${extra.join(', ')}. Add tax on those charges with your CA.`,
    );
  for (const l of lines) {
    if (l.kind === 'void_invoice' || l.kind === 'void_credit_note') {
      if (l.doc_no)
        (l.kind === 'void_invoice' ? invoices : notes).set(l.doc_id, { no: l.doc_no, void: true });
      continue;
    }
    if (l.doc_no)
      (l.kind === 'sale' ? invoices : notes).set(l.doc_id, { no: l.doc_no, void: false });
    let gstin = (l.buyer_gstin ?? '').toUpperCase();
    if (gstin && !GSTIN_RE.test(gstin)) {
      badGstin.add(gstin);
      gstin = '';
    }
    const registered = !!gstin;
    const inter = registered && !!home && gstin.slice(0, 2) !== home;
    const rate = l.rate_bp / 100;
    const sign = l.kind === 'credit_note' ? -1 : 1;
    if (
      l.kind === 'credit_note' &&
      l.orig_date &&
      l.business_date > creditNoteDeadline(l.orig_date)
    ) {
      late.add(l.doc_no ?? l.doc_id); // Sec 34: too late to reduce tax; kept only in the document count
      continue;
    }
    const t = split(l.taxable_paise, l.tax_paise, inter);
    totals = add(totals, sign < 0 ? neg(t) : t);
    if (!l.hsn?.trim()) noHsn++;

    if (registered && l.kind === 'sale') {
      const k = `${l.doc_id}|${rate}`;
      const row = b2b.get(k) ?? {
        ...zero(),
        gstin,
        name: l.buyer_name ?? '',
        docNo: l.doc_no ?? '',
        date: l.business_date,
        value: l.doc_total_paise,
        pos: pos(gstin.slice(0, 2)),
        rate,
      };
      b2b.set(k, { ...row, ...add(row, t) });
    } else if (registered) {
      const k = `${l.doc_id}|${rate}`;
      const row = cdnr.get(k) ?? {
        ...zero(),
        gstin,
        name: l.buyer_name ?? '',
        noteNo: l.doc_no ?? '',
        date: l.business_date,
        value: l.doc_total_paise,
        pos: pos(gstin.slice(0, 2)),
        rate,
      };
      cdnr.set(k, { ...row, ...add(row, t) });
    } else {
      const row = b2cs.get(rate) ?? { ...zero(), pos: pos(home), rate };
      b2cs.set(rate, { ...row, ...add(row, sign < 0 ? neg(t) : t) });
    }
    const hsnMap = registered ? hsnB2b : hsnB2c;
    const uqc = uqcFor(l.unit_name);
    const hk = `${l.hsn ?? ''}|${uqc}|${rate}`;
    const h = hsnMap.get(hk) ?? { ...zero(), hsn: (l.hsn ?? '').trim(), uqc, qty: 0, rate };
    hsnMap.set(hk, { ...h, ...add(h, sign < 0 ? neg(t) : t), qty: h.qty + sign * l.qty });
  }
  const halve = <T extends Tax>(x: T): T => {
    const whole = x.cgst + x.sgst;
    const cgst = Math.round(whole / 2);
    return { ...x, cgst, sgst: whole - cgst };
  };
  for (const x of b2cs.values())
    if (x.taxable < 0)
      warnings.push(
        `B2C at ${x.rate}% is negative (returns exceed sales); the portal does not accept a negative B2CS row — ask your CA.`,
      );
  if (noHsn)
    warnings.push(
      `${noHsn} line(s) have no HSN code. The portal rejects HSN rows without one — set HSN on those items.`,
    );
  if (badGstin.size)
    warnings.push(`Invalid buyer GSTIN treated as B2C: ${[...badGstin].join(', ')}`);
  if (late.size)
    warnings.push(
      `Credit note(s) after the 30 Nov deadline for their invoice's year: ${[...late].join(', ')}. They are left out of the tax tables (tax cannot be reduced).`,
    );
  const r2 = (m: Map<string, HsnRow>) =>
    [...m.values()]
      .map(halve)
      .sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate)
      .map((h) => ({ ...h, qty: Math.round(h.qty * 1000) / 1000 }));
  return {
    b2b: [...b2b.values()]
      .map(halve)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.docNo.localeCompare(b.docNo, 'en', { numeric: true }),
      ),
    b2cs: [...b2cs.values()].map(halve).sort((a, b) => a.rate - b.rate),
    cdnr: [...cdnr.values()].map(halve).sort((a, b) => a.date.localeCompare(b.date)),
    hsnB2b: r2(hsnB2b),
    hsnB2c: r2(hsnB2c),
    docs: [
      ...docRanges('Invoices for outward supply', invoices),
      ...docRanges('Credit Note', notes),
    ],
    totals: halve(totals),
    warnings,
  };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const gstDate = (d: string) => {
  const [y, m, day] = d.split('-');
  return `${day}-${MON[Number(m) - 1]}-${y}`;
};
const amt = (p: number) => (p / 100).toFixed(2);
const FORMULA = /^(?:\s*[=+\-@]|[\t\r\n])/;
const esc = (v: string | number) => {
  let s = String(v);
  if (typeof v === 'string' && !/^-?\d+(\.\d+)?$/.test(s) && FORMULA.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (header: string[], rows: (string | number)[][]) =>
  [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
const HSN_HEAD = [
  'HSN',
  'Description',
  'UQC',
  'Total Quantity',
  'Total Value',
  'Rate',
  'Taxable Value',
  'Integrated Tax Amount',
  'Central Tax Amount',
  'State/UT Tax Amount',
  'Cess Amount',
];
const hsnRows = (rows: HsnRow[]) =>
  rows.map((h) => [
    h.hsn,
    '',
    h.uqc,
    h.qty,
    amt(h.taxable + h.igst + h.cgst + h.sgst),
    h.rate,
    amt(h.taxable),
    amt(h.igst),
    amt(h.cgst),
    amt(h.sgst),
    '0.00',
  ]);

/** One CSV per GSTR-1 offline-tool sheet (column headers as the tool's Excel template). */
export function gstr1CsvFiles(r: Gstr1Report): { name: string; text: string }[] {
  return [
    {
      name: 'b2b.csv',
      text: csv(
        [
          'GSTIN/UIN of Recipient',
          'Receiver Name',
          'Invoice Number',
          'Invoice date',
          'Invoice Value',
          'Place Of Supply',
          'Reverse Charge',
          'Applicable % of Tax Rate',
          'Invoice Type',
          'E-Commerce GSTIN',
          'Rate',
          'Taxable Value',
          'Cess Amount',
        ],
        r.b2b.map((x) => [
          x.gstin,
          x.name,
          x.docNo,
          gstDate(x.date),
          amt(x.value),
          x.pos,
          'N',
          '',
          'Regular B2B',
          '',
          x.rate,
          amt(x.taxable),
          '0.00',
        ]),
      ),
    },
    {
      name: 'b2cs.csv',
      text: csv(
        [
          'Type',
          'Place Of Supply',
          'Applicable % of Tax Rate',
          'Rate',
          'Taxable Value',
          'Cess Amount',
          'E-Commerce GSTIN',
        ],
        r.b2cs.map((x) => ['OE', x.pos, '', x.rate, amt(x.taxable), '0.00', '']),
      ),
    },
    {
      name: 'cdnr.csv',
      text: csv(
        [
          'GSTIN/UIN of Recipient',
          'Receiver Name',
          'Note Number',
          'Note Date',
          'Note Type',
          'Place Of Supply',
          'Reverse Charge',
          'Note Supply Type',
          'Note Value',
          'Applicable % of Tax Rate',
          'Rate',
          'Taxable Value',
          'Cess Amount',
        ],
        r.cdnr.map((x) => [
          x.gstin,
          x.name,
          x.noteNo,
          gstDate(x.date),
          'C',
          x.pos,
          'N',
          'Regular B2B',
          amt(x.value),
          '',
          x.rate,
          amt(x.taxable),
          '0.00',
        ]),
      ),
    },
    { name: 'hsn_b2b.csv', text: csv(HSN_HEAD, hsnRows(r.hsnB2b)) },
    { name: 'hsn_b2c.csv', text: csv(HSN_HEAD, hsnRows(r.hsnB2c)) },
    {
      name: 'docs.csv',
      text: csv(
        ['Nature of Document', 'Sr. No. From', 'Sr. No. To', 'Total Number', 'Cancelled'],
        r.docs.map((d) => [d.nature, d.from, d.to, d.total, d.cancelled]),
      ),
    },
  ];
}
