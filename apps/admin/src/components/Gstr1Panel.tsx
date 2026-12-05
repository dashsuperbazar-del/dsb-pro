import { useEffect, useState } from 'preact/hooks';
import {
  getGstr1Filings,
  getGstr1Lines,
  getShopSettings,
  markGstr1Filed,
  type Gstr1Filing,
} from '@dsb-pro/adapters';
import { buildGstr1, buildStoreZip, gstr1CsvFiles, type Gstr1Report } from '@dsb-pro/core';
import { rupees } from '../lib/money';

// K8: GSTR-1 for one month, built from immutable sale/credit-note snapshots. The owner marks a month filed; a later
// change to that month is shown (never blocked) so it can be corrected in GSTR-1A or the next return.
function monthEnd(period: string) {
  const [y, m] = period.split('-').map(Number);
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}
function prevMonth(date: string) {
  const [y, m] = date.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function Gstr1Panel(props: { shop: string; businessDate: string; isOwner: boolean }) {
  const [period, setPeriod] = useState(() => prevMonth(props.businessDate));
  const [report, setReport] = useState<Gstr1Report | null>(null);
  const [filings, setFilings] = useState<Gstr1Filing[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function refreshFilings() {
    try {
      setFilings(await getGstr1Filings(props.shop));
    } catch {
      setFilings([]);
    }
  }
  useEffect(() => {
    void refreshFilings();
  }, [props.shop]);

  async function build() {
    setBusy(true);
    setMsg('');
    try {
      const [lines, s] = await Promise.all([
        getGstr1Lines(props.shop, `${period}-01`, monthEnd(period)),
        getShopSettings(props.shop),
      ]);
      setReport(buildGstr1(lines, s.gstin));
    } catch (e) {
      setReport(null);
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!report) return;
    const enc = new TextEncoder();
    const zip = buildStoreZip(
      gstr1CsvFiles(report).map((f) => ({ name: f.name, bytes: enc.encode(f.text) })),
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([zip.slice().buffer as ArrayBuffer], { type: 'application/zip' }),
    );
    a.download = `gstr1-${period}.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function markFiled() {
    if (!window.confirm(`Mark GSTR-1 for ${period} as filed on the GST portal?`)) return;
    try {
      await markGstr1Filed(props.shop, period);
      setMsg(`${period} marked filed. Any later change to that month will be flagged here.`);
      await refreshFilings();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }

  const filed = filings.find((f) => f.period === period);
  const changed = filings.filter((f) => f.changed);
  const tax = (t: { igst: number; cgst: number; sgst: number }) => rupees(t.igst + t.cgst + t.sgst);
  return (
    <section class="card gstr1">
      <h2>GSTR-1</h2>
      <p class="hint">
        Monthly outward supplies for the GST portal: B2B by invoice, B2C by rate, credit notes, HSN
        (B2B and B2C) and document series. Check with your CA before filing. Not built: inter-state
        B2C over ₹1 lakh, exports, composition scheme.
      </p>
      {changed.length > 0 && (
        <p class="alert" role="alert">
          Changed after filing: {changed.map((f) => f.period).join(', ')}. Correct these in GSTR-1A
          or the next return.
        </p>
      )}
      <div class="row">
        <label>
          Month
          <input
            type="month"
            value={period}
            max={props.businessDate.slice(0, 7)}
            onInput={(e) => {
              setPeriod((e.target as HTMLInputElement).value);
              setReport(null);
            }}
          />
        </label>
        <button type="button" disabled={busy || !period} onClick={() => void build()}>
          {busy ? 'Preparing…' : 'Prepare GSTR-1'}
        </button>
      </div>
      {filed && (
        <p class={filed.changed ? 'alert' : 'hint'}>
          Marked filed {filed.filed_at.slice(0, 10)}
          {filed.changed
            ? ` — changed since: tax then ${rupees(Number(filed.tax_paise))}, now ${rupees(Number(filed.now_tax_paise))}`
            : ' — unchanged since'}
        </p>
      )}
      {msg && <p role="status">{msg}</p>}
      {report && (
        <>
          {report.warnings.map((w) => (
            <p class="alert">{w}</p>
          ))}
          <table>
            <tbody>
              <tr>
                <td>B2B invoices</td>
                <td class="num">{new Set(report.b2b.map((x) => x.docNo)).size}</td>
                <td class="num">{rupees(report.b2b.reduce((s, x) => s + x.taxable, 0))}</td>
              </tr>
              <tr>
                <td>B2C (by rate)</td>
                <td class="num">{report.b2cs.length}</td>
                <td class="num">{rupees(report.b2cs.reduce((s, x) => s + x.taxable, 0))}</td>
              </tr>
              <tr>
                <td>Credit notes to registered buyers</td>
                <td class="num">{new Set(report.cdnr.map((x) => x.noteNo)).size}</td>
                <td class="num">{rupees(-report.cdnr.reduce((s, x) => s + x.taxable, 0))}</td>
              </tr>
              <tr>
                <td>
                  <strong>Net taxable / tax</strong>
                </td>
                <td class="num">{rupees(report.totals.taxable)}</td>
                <td class="num">{tax(report.totals)}</td>
              </tr>
            </tbody>
          </table>
          {report.docs.map((d) => (
            <p class="hint">
              {d.nature}: {d.from} to {d.to}, {d.total} issued, {d.cancelled} cancelled
            </p>
          ))}
          <div class="row">
            <button type="button" onClick={download}>
              Download GSTR-1 files (ZIP of CSV)
            </button>
            {props.isOwner && (
              <button type="button" class="secondary" onClick={() => void markFiled()}>
                {filed ? 'Mark filed again' : 'Mark as filed'}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
