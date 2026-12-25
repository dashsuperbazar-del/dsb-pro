import { describe, expect, it } from 'vitest';
import {
  buildGstr1,
  creditNoteDeadline,
  gstr1CsvFiles,
  uqcFor,
  type Gstr1SourceLine,
} from './gstr1';

const base: Gstr1SourceLine = {
  kind: 'sale',
  doc_id: 'i1',
  doc_no: 'DSB-000001',
  business_date: '2026-09-10',
  buyer_gstin: null,
  buyer_name: null,
  orig_doc_no: null,
  orig_date: null,
  hsn: '1512',
  unit_name: 'ltr',
  qty: 1,
  rate_bp: 500,
  taxable_paise: 10000,
  tax_paise: 500,
  doc_total_paise: 10500,
};
const SHOP = '21AAAAA1111A1Z5';

describe('buildGstr1', () => {
  it('splits B2B by invoice and B2C into B2CS by rate, CGST/SGST intra-state', () => {
    const r = buildGstr1(
      [
        {
          ...base,
          doc_id: 'i1',
          doc_no: 'DSB-000001',
          buyer_gstin: '21ABCDE1234F1Z5',
          buyer_name: 'Hotel',
          qty: 2,
          taxable_paise: 20000,
          tax_paise: 1000,
          doc_total_paise: 21000,
        },
        { ...base, doc_id: 'i2', doc_no: 'DSB-000002' },
        {
          ...base,
          doc_id: 'i3',
          doc_no: 'DSB-000003',
          rate_bp: 1800,
          taxable_paise: 1000,
          tax_paise: 181,
          doc_total_paise: 1181,
        },
      ],
      SHOP,
    );
    expect(r.b2b).toHaveLength(1);
    expect(r.b2b[0]).toMatchObject({
      gstin: '21ABCDE1234F1Z5',
      taxable: 20000,
      cgst: 500,
      sgst: 500,
      igst: 0,
      pos: '21-Odisha',
    });
    expect(r.b2cs.map((x) => [x.rate, x.taxable, x.cgst + x.sgst])).toEqual([
      [5, 10000, 500],
      [18, 1000, 181],
    ]);
    expect(r.hsnB2b).toHaveLength(1);
    expect(r.hsnB2c.map((h) => h.uqc)).toEqual(['LTR', 'LTR']);
    expect(r.totals.taxable).toBe(31000);
    expect(r.warnings).toEqual([]);
  });

  it('inter-state registered buyer is IGST', () => {
    const r = buildGstr1([{ ...base, buyer_gstin: '27ABCDE1234F1Z5' }], SHOP);
    expect(r.b2b[0]).toMatchObject({ igst: 500, cgst: 0, sgst: 0, pos: '27-Maharashtra' });
  });

  it('B2B credit note goes to CDNR; B2C credit note nets B2CS and HSN', () => {
    const r = buildGstr1(
      [
        { ...base, doc_id: 'i1' },
        {
          ...base,
          kind: 'credit_note',
          doc_id: 'c1',
          doc_no: 'CN-1',
          orig_doc_no: 'DSB-000001',
          orig_date: '2026-09-10',
          taxable_paise: 4000,
          tax_paise: 200,
        },
        {
          ...base,
          kind: 'credit_note',
          doc_id: 'c2',
          doc_no: 'CN-2',
          buyer_gstin: '21ABCDE1234F1Z5',
          orig_date: '2026-09-01',
          taxable_paise: 3000,
          tax_paise: 150,
        },
      ],
      SHOP,
    );
    expect(r.b2cs[0].taxable).toBe(6000);
    expect(r.hsnB2c[0]).toMatchObject({ qty: 0, taxable: 6000 });
    expect(r.cdnr[0]).toMatchObject({ noteNo: 'CN-2', taxable: 3000 });
    expect(r.hsnB2b[0]).toMatchObject({ qty: -1, taxable: -3000 });
  });

  it('document summary keeps voided numbers in the series', () => {
    const r = buildGstr1(
      [
        { ...base, doc_id: 'a', doc_no: 'DSB-000009' },
        { ...base, doc_id: 'a', doc_no: 'DSB-000009', hsn: '0401' },
        { ...base, kind: 'void_invoice', doc_id: 'b', doc_no: 'DSB-000010' },
        { ...base, doc_id: 'c', doc_no: 'DSB-000011' },
      ],
      SHOP,
    );
    expect(r.docs).toEqual([
      {
        nature: 'Invoices for outward supply',
        from: 'DSB-000009',
        to: 'DSB-000011',
        total: 3,
        cancelled: 1,
      },
    ]);
  });

  it('warns: missing shop GSTIN, missing HSN, invalid buyer GSTIN (to B2C), late credit note', () => {
    const r = buildGstr1(
      [
        { ...base, hsn: null, buyer_gstin: 'BADGSTIN' },
        {
          ...base,
          kind: 'credit_note',
          doc_id: 'c',
          doc_no: 'CN-9',
          orig_date: '2024-05-01',
          business_date: '2026-09-10',
        },
      ],
      null,
    );
    expect(r.b2b).toHaveLength(0);
    expect(r.warnings.join('\n')).toMatch(/Shop GSTIN/);
    expect(r.warnings.join('\n')).toMatch(/no HSN/);
    expect(r.warnings.join('\n')).toMatch(/BADGSTIN/);
    expect(r.warnings.join('\n')).toMatch(/CN-9/);
    expect(r.b2cs[0].taxable).toBe(10000);
    expect(r.docs.find((d) => d.nature === 'Credit Note')?.total).toBe(1);
  });
});

describe('rounding and signs', () => {
  it('splits CGST/SGST once per row, not per line', () => {
    const l = { ...base, tax_paise: 1 };
    const r = buildGstr1(
      [l, { ...l, doc_id: 'x' }, { ...l, doc_id: 'y' }, { ...l, doc_id: 'z' }],
      SHOP,
    );
    expect([r.b2cs[0].cgst, r.b2cs[0].sgst]).toEqual([2, 2]);
  });
  it('negative amounts stay numeric in CSV', () => {
    const r = buildGstr1(
      [{ ...base, kind: 'credit_note', doc_id: 'c', doc_no: 'CN-1', orig_date: '2026-09-01' }],
      SHOP,
    );
    expect(gstr1CsvFiles(r).find((f) => f.name === 'b2cs.csv')!.text).toContain(',5,-100.00,');
    expect(r.warnings.join()).toMatch(/negative/);
  });
});

describe('extra charges', () => {
  it('warns when bill total exceeds its taxed lines', () => {
    const r = buildGstr1([{ ...base, doc_total_paise: 13500 }], SHOP);
    expect(r.warnings.join()).toMatch(/DSB-000001/);
  });
});

describe('helpers', () => {
  it('maps units to UQC', () => {
    expect(['kg', 'Gm', 'ltr', 'ml', 'pcs', 'dozen', 'pkt', 'xyz', null].map(uqcFor)).toEqual([
      'KGS',
      'GMS',
      'LTR',
      'MLT',
      'PCS',
      'DOZ',
      'PAC',
      'OTH',
      'OTH',
    ]);
  });
  it('a carton of another size is a carton (0109), and a name with "of" in it is not cut', () => {
    expect(['CTN of 144', 'Pkt. of 12', 'ctn of 7.5', 'box of soap'].map(uqcFor)).toEqual([
      'CTN',
      'PAC',
      'CTN',
      'OTH',
    ]);
  });
  it('credit-note deadline is 30 Nov after the FY', () => {
    expect(creditNoteDeadline('2026-03-31')).toBe('2026-11-30');
    expect(creditNoteDeadline('2026-04-01')).toBe('2027-11-30');
  });
  it('CSV uses offline-tool dates and rupees', () => {
    const files = gstr1CsvFiles(
      buildGstr1([{ ...base, buyer_gstin: '21ABCDE1234F1Z5', buyer_name: '=evil' }], SHOP),
    );
    const b2b = files.find((f) => f.name === 'b2b.csv')!.text;
    expect(b2b).toContain(
      "21ABCDE1234F1Z5,'=evil,DSB-000001,10-Sep-2026,105.00,21-Odisha,N,,Regular B2B,,5,100.00,0.00",
    );
    expect(files.map((f) => f.name)).toEqual([
      'b2b.csv',
      'b2cs.csv',
      'cdnr.csv',
      'hsn_b2b.csv',
      'hsn_b2c.csv',
      'docs.csv',
    ]);
  });
});
