import { AiKeyPanel } from '../components/AiKeyPanel';
import { ShopResetPanel } from '../components/ShopResetPanel';
import { useEffect, useState } from 'preact/hooks';
import {
  getCurrentMembership,
  getDefaultShopId,
  getShopSettings,
  updateShopSettings,
  getShopContact,
  updateShopContact,
  type PrinterWidth,
} from '@dsb-pro/adapters';
import { BuildVersion } from '../components/BuildVersion';
import { appRoute } from '../lib/paths';
import { useDirtyGuard } from '../lib/dirtyGuard';
import { rememberShopSettings } from '../lib/shopProfile';
import { errorText } from '../lib/friendlyError';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

// D2b: suggestions for the timezone field (the server accepts only known IANA names). Browsers
// without Intl.supportedValuesOf get a short list of common zones.
const FALLBACK_TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Kathmandu', 'Asia/Dhaka', 'UTC'];
const TIMEZONES: string[] = (() => {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  try {
    const all = intl.supportedValuesOf?.('timeZone');
    return all && all.length ? all : FALLBACK_TIMEZONES;
  } catch {
    return FALLBACK_TIMEZONES;
  }
})();

export function SettingsScreen() {
  const [shopId, setShopId] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('');
  const [timezone, setTimezone] = useState('');
  const [printerWidth, setPrinterWidth] = useState<PrinterWidth>('80mm');
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState(4);
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState('');
  const [footer, setFooter] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  // What the server holds, so unsaved typing can be flagged (and guarded when leaving the page).
  const [savedJson, setSavedJson] = useState('');
  const currentJson = JSON.stringify([
    name,
    address,
    gstin,
    invoicePrefix,
    timezone,
    printerWidth,
    fiscalYearStartMonth,
    allowNegativeStock,
  ]);
  const unsaved = loaded && currentJson !== savedJson;
  useDirtyGuard(unsaved);
  // Shown as a hint only: the server decides what it accepts (some valid IDs are not 15-character GSTINs).
  const gstinOdd =
    gstin.trim() !== '' && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/i.test(gstin.trim());

  async function refresh() {
    const membership = await getCurrentMembership();
    if (!membership) throw new Error('No tenant membership.');
    setIsOwner(membership.role === 'owner');
    const shop = await getDefaultShopId();
    setShopId(shop);
    const [s, contact] = await Promise.all([getShopSettings(shop), getShopContact(shop)]);
    void rememberShopSettings(shop, { ...s, ...contact });
    setPhone(contact.phone ?? '');
    setFooter(contact.receiptFooter ?? '');
    setName(s.name);
    setAddress(s.address ?? '');
    setGstin(s.gstin ?? '');
    setInvoicePrefix(s.invoicePrefix ?? '');
    setTimezone(s.timezone);
    setPrinterWidth(s.printerWidth);
    setFiscalYearStartMonth(s.fiscalYearStartMonth);
    setAllowNegativeStock(s.allowNegativeStock);
    setSavedJson(
      JSON.stringify([
        s.name,
        s.address ?? '',
        s.gstin ?? '',
        s.invoicePrefix ?? '',
        s.timezone,
        s.printerWidth,
        s.fiscalYearStartMonth,
        s.allowNegativeStock,
      ]),
    );
    setLoaded(true);
  }
  useEffect(() => {
    void refresh().catch((e) => setError(String(e)));
  }, []);

  async function saveContact(ev: Event) {
    ev.preventDefault();
    if (busy || !shopId) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await updateShopContact({ shopId, phone, receiptFooter: footer });
      void rememberShopSettings(shopId, {
        name,
        address: address || null,
        gstin: gstin || null,
        printerWidth,
        phone: phone.trim() || null,
        receiptFooter: footer.trim() || null,
      });
      setMessage('Receipt contact saved.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function saveProfile(ev: Event) {
    ev.preventDefault();
    if (busy) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await updateShopSettings({
        shopId,
        name,
        address: address || undefined,
        gstin: gstin || undefined,
        invoicePrefix: invoicePrefix || undefined,
        timezone,
        printerWidth,
        fiscalYearStartMonth,
        allowNegativeStock,
      });
      setSavedJson(currentJson);
      void rememberShopSettings(shopId, {
        name,
        address: address || null,
        gstin: gstin || null,
        printerWidth,
      });
      setMessage('Shop settings saved.');
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!loaded)
    return (
      <main>
        <p>
          <a class="back-home" href={appRoute.home}>
            ← Home
          </a>
        </p>
        <h1>Settings</h1>
        {error ? <p role="alert">{error}</p> : <p>Loading…</p>}
        <BuildVersion />
      </main>
    );
  return (
    <main>
      <p>
        <a class="back-home" href={appRoute.home}>
          ← Home
        </a>
      </p>
      <h1>Settings</h1>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <section>
        <h2>Shop profile</h2>
        <form onSubmit={saveProfile} class="settings-form">
          <fieldset class="form-group">
            <legend>Shop details</legend>
            <label>
              Shop name{' '}
              <input
                value={name}
                onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
                required
              />
            </label>{' '}
            <label>
              Address{' '}
              <input
                value={address}
                onInput={(e) => setAddress((e.currentTarget as HTMLInputElement).value)}
              />
            </label>{' '}
            <label>
              GSTIN{' '}
              <input
                value={gstin}
                onInput={(e) => setGstin((e.currentTarget as HTMLInputElement).value)}
                placeholder="27ABCDE1234F1Z5"
                aria-describedby="gstin-hint"
              />
            </label>
            {gstinOdd && (
              <small id="gstin-hint" class="muted">
                {' '}
                This does not look like a 15-character GSTIN. Check it before saving.
              </small>
            )}
          </fieldset>
          <fieldset class="form-group">
            <legend>Invoices & printing</legend>
            <label>
              Invoice prefix{' '}
              <input
                value={invoicePrefix}
                onInput={(e) => setInvoicePrefix((e.currentTarget as HTMLInputElement).value)}
                placeholder="INV"
              />
            </label>{' '}
            <label>
              Timezone{' '}
              <input
                value={timezone}
                list="timezone-options"
                onInput={(e) => setTimezone((e.currentTarget as HTMLInputElement).value)}
                required
              />
              <datalist id="timezone-options">
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
            </label>
            <label>
              Printer width{' '}
              <select
                value={printerWidth}
                onChange={(e) =>
                  setPrinterWidth((e.currentTarget as HTMLSelectElement).value as PrinterWidth)
                }
              >
                <option value="58mm">58mm thermal</option>
                <option value="80mm">80mm thermal</option>
              </select>
            </label>
            <label>
              Fiscal year starts{' '}
              <select
                value={String(fiscalYearStartMonth)}
                disabled
                title="Fixed until fiscal-year invoice numbering is added"
                onChange={(e) =>
                  setFiscalYearStartMonth(Number((e.currentTarget as HTMLSelectElement).value))
                }
              >
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
          <fieldset class="form-group">
            <legend>Stock policy</legend>
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={allowNegativeStock}
                  disabled={!isOwner}
                  onChange={(e) =>
                    setAllowNegativeStock((e.currentTarget as HTMLInputElement).checked)
                  }
                />{' '}
                Allow selling below zero stock
              </label>
              {!isOwner && <span class="muted"> (owner only)</span>}
            </p>
            <p class="hint">
              On: a sale never blocks on stock — it posts, the item's stock can go negative, and you
              reconcile it at the next physical count. Off (default): a sale is blocked if it would
              take an item below zero.
            </p>
          </fieldset>
          <p class="form-actions">
            <button class="primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save shop profile'}
            </button>
            {unsaved && !busy && <span class="muted"> Unsaved changes</span>}
          </p>
        </form>
        <form onSubmit={saveContact} class="settings-form" data-testid="shop-contact-form">
          <fieldset>
            <legend>Receipt contact</legend>
            <label>
              Shop phone{' '}
              <input
                type="tel"
                inputMode="tel"
                maxLength={20}
                value={phone}
                onInput={(e) => setPhone((e.currentTarget as HTMLInputElement).value)}
              />
            </label>{' '}
            <label>
              Receipt footer{' '}
              <input
                maxLength={200}
                value={footer}
                placeholder="Thank you, visit again"
                onInput={(e) => setFooter((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
            <p class="hint field">Printed on receipts and shared invoice images.</p>
            <button type="submit" disabled={busy || !shopId}>
              Save receipt contact
            </button>
          </fieldset>
        </form>
      </section>
      <p class="muted">
        Cashier offline-finalization policy moved to <a href={appRoute.sync}>Sync & offline</a>,
        where it already lived.
      </p>
      {isOwner && shopId && <AiKeyPanel shopId={shopId} />}
      {isOwner && <ShopResetPanel />}
      <section>
        <h2>About</h2>
        <BuildVersion />
      </section>
    </main>
  );
}
