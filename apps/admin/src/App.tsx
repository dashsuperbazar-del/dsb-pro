import { useEffect, useRef, useState } from 'preact/hooks';
import { Router, Route } from 'preact-router';
import { SignOutButton } from './components/SignOutButton';
import { useSession } from './lib/useSession';
import { HealthPanel } from './HealthPanel';
import { LoginScreen } from './screens/LoginScreen';
import { NoTenantScreen } from './screens/NoTenantScreen';
import { PosScreen } from './screens/PosScreen';
import { DayBookTile } from './components/DayBookTile';
import { AttentionTile } from './components/AttentionTile';
import { OpenRemarksTile } from './components/OpenRemarksTile';
import { QuickEntry } from './components/QuickEntry';
import { HomeRow } from './components/HomeRow';
import { HomeOverview } from './components/HomeOverview';
import { BottomNav } from './components/BottomNav';
import { useOrderAlerts } from './lib/orderAlerts';
import { useKeyboardOpen } from './lib/keyboardOpen';
import { useInfoNotes } from './lib/infoNotes';
import { useSearchSelects } from './lib/searchSelect';
import { useResetCleanup } from './lib/resetCleanup';
import { t } from './lib/i18n';
import { UpdateNotice } from './components/UpdateNotice';
import { VerificationBanner } from './components/VerificationBanner';
import { MoreScreen } from './screens/MoreScreen';
import { NoPricePanel } from './components/NoPricePanel';
import { NearExpiryPanel } from './components/NearExpiryPanel';
import { PriceFlagsPanel } from './components/PriceFlagsPanel';
import { Icon } from './components/Icon';
import { applyTheme, readTheme } from './components/ThemeToggle';
import { SyncRuntime } from './components/SyncRuntime';
import { SyncIndicator } from './components/SyncIndicator';
import { Awning } from './components/Logo';
import { loadShopProfile, readCachedShopName } from './lib/shopProfile';
import { appRoute } from './lib/paths';
import { lazyScreen } from './lib/lazyScreen';
import { CRASHES, crashesHere } from './lib/crash';

// Rarely used screens load on demand (D2 bundle room); the service worker precaches their chunks.
const CalculatorScreen = lazyScreen(() =>
  import('./screens/CalculatorScreen').then((m) => m.CalculatorScreen),
);
const PriceDeskScreen = lazyScreen(() =>
  import('./screens/PriceDeskScreen').then((m) => m.PriceDeskScreen),
);
const ItemPriceScreen = lazyScreen(() =>
  import('./screens/ItemPriceScreen').then((m) => m.ItemPriceScreen),
);
const QuickBillScreen = lazyScreen(() =>
  import('./screens/QuickBillScreen').then((m) => m.QuickBillScreen),
);
const InventoryScreen = lazyScreen(() => import('./workScreens').then((m) => m.InventoryScreen));
const SuppliersScreen = lazyScreen(() => import('./workScreens').then((m) => m.SuppliersScreen));
const PurchasesScreen = lazyScreen(() => import('./workScreens').then((m) => m.PurchasesScreen));
const SignupScreen = lazyScreen(() => import('./rareScreens').then((m) => m.SignupScreen));
const JoinInviteScreen = lazyScreen(() => import('./rareScreens').then((m) => m.JoinInviteScreen));
const TeamScreen = lazyScreen(() => import('./rareScreens').then((m) => m.TeamScreen));
const DevicesScreen = lazyScreen(() => import('./rareScreens').then((m) => m.DevicesScreen));
const CustomersScreen = lazyScreen(() => import('./rareScreens').then((m) => m.CustomersScreen));
const DayBookScreen = lazyScreen(() => import('./rareScreens').then((m) => m.DayBookScreen));
const ProfitScreen = lazyScreen(() => import('./rareScreens').then((m) => m.ProfitScreen));
const SalesHistoryScreen = lazyScreen(() =>
  import('./rareScreens').then((m) => m.SalesHistoryScreen),
);
const SyncScreen = lazyScreen(() => import('./rareScreens').then((m) => m.SyncScreen));
const ReportsScreen = lazyScreen(() => import('./rareScreens').then((m) => m.ReportsScreen));
const ReturnsScreen = lazyScreen(() => import('./rareScreens').then((m) => m.ReturnsScreen));
const SettingsScreen = lazyScreen(() => import('./rareScreens').then((m) => m.SettingsScreen));
const ExpensesScreen = lazyScreen(() => import('./rareScreens').then((m) => m.ExpensesScreen));
const StockCloseScreen = lazyScreen(() => import('./rareScreens').then((m) => m.StockCloseScreen));
const StockManagerScreen = lazyScreen(() =>
  import('./rareScreens').then((m) => m.StockManagerScreen),
);
const StockAdjustScreen = lazyScreen(() =>
  import('./rareScreens').then((m) => m.StockAdjustScreen),
);
const OpeningsScreen = lazyScreen(() => import('./rareScreens').then((m) => m.OpeningsScreen));
const SearchScreen = lazyScreen(() => import('./rareScreens').then((m) => m.SearchScreen));
const AuditLogScreen = lazyScreen(() => import('./rareScreens').then((m) => m.AuditLogScreen));
const OrdersScreen = lazyScreen(() => import('./rareScreens').then((m) => m.OrdersScreen));
const OnlineShopScreen = lazyScreen(() => import('./rareScreens').then((m) => m.OnlineShopScreen));

// POS, purchase entry and the ledger keep the money first: the health pill stays on Home/Settings (D4).
const onPath = (path: string, route: string) => path === route || path.startsWith(route + '/');
export const isCounterEntryPath = (path: string) =>
  [appRoute.pos, appRoute.purchases, appRoute.suppliers, appRoute.customers].some((r) =>
    onPath(path, r),
  );

// D7: an unknown address used to show Home silently, so a stale or mistyped link looked like it worked.
// Home itself (and the install/start addresses that always meant Home) still open Home.
const trimSlash = (p: string) => p.replace(/\/+$/, '');
const HOME_ALIASES = ['/index.html', '/login'].map((a) => trimSlash(appRoute.home) + a);
const isHomePath = (path: string) =>
  trimSlash(path) === trimSlash(appRoute.home) || HOME_ALIASES.includes(trimSlash(path));

function NotFound() {
  return (
    <main class="not-found" data-testid="not-found">
      <h1>Page not found</h1>
      <p>This address does not exist in DSB Pro. Nothing was changed.</p>
      <div class="not-found-actions">
        <a class="button primary" href={appRoute.home}>
          Go to Home
        </a>
        <a class="button" href={appRoute.search}>
          Search
        </a>
      </div>
    </main>
  );
}

export function App() {
  useKeyboardOpen();
  useInfoNotes();
  useSearchSelects();
  const session = useSession();
  useEffect(() => {
    applyTheme(readTheme());
  }, []);
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  // Speed: load the rarely used screens in the background once signed in, so their first open is instant.
  const active = session.status === 'active';
  useEffect(() => {
    if (!active) return;
    const idle = (cb: () => void) =>
      'requestIdleCallback' in window ? window.requestIdleCallback(cb) : setTimeout(cb, 1500);
    idle(() => {
      void import('./workScreens').catch(() => undefined);
      // With them comes what sends the crash reports: those of the last visit go now (0115).
      void import('./rareScreens')
        .then((m) => m.startCrashReports(CRASHES, crashesHere))
        .catch(() => undefined);
    });
  }, [active]);
  const testMode = import.meta.env.VITE_TEST_MODE === 'phase4-shop-test';
  useResetCleanup(session.status === 'active' ? session.membership.tenantId : null);
  const orderPulse = useOrderAlerts(
    session.status === 'active' &&
      ['owner', 'manager', 'cashier'].includes(session.membership.role),
  );
  return (
    <>
      <SyncRuntime session={session} />
      <header class="app-bar no-print">
        <a href={appRoute.home} class="app-brand" aria-label="DSB Pro home">
          <span class="brand-lockup">
            <Awning />
            <span class="brand-word">
              DSB <span class="brand-pro">Pro</span>
            </span>
            <ShopName session={session} />
          </span>
        </a>
        {session.status === 'active' && <SyncIndicator />}
        {session.status === 'active' && ['owner', 'manager'].includes(session.membership.role) && (
          <>
            <a href={appRoute.calculator} class="toolbar-action" aria-label="Calculator">
              <Icon name="calc" />
            </a>
            <a href={appRoute.quickBill} class="toolbar-action" aria-label="Quick Bill">
              <Icon name="quick" />
            </a>
          </>
        )}
        {session.status === 'active' && (
          <a href={appRoute.more} class="toolbar-action" aria-label="Shop tools">
            <Icon name="settings" />
          </a>
        )}
      </header>
      <UpdateNotice />
      {(orderPulse.fresh > 0 || orderPulse.expiring > 0) && currentPath !== appRoute.orders && (
        <a
          class="order-alert no-print"
          href={appRoute.orders}
          role="status"
          data-testid="order-alert"
        >
          {orderPulse.fresh > 0 &&
            `${orderPulse.fresh} new online order${orderPulse.fresh === 1 ? '' : 's'}`}
          {orderPulse.fresh > 0 && orderPulse.expiring > 0 && ' · '}
          {orderPulse.expiring > 0 && `${orderPulse.expiring} expiring in 10 min`}
          <strong> View ›</strong>
        </a>
      )}
      {testMode && (
        <div class="shop-test-banner" role="status">
          <strong>PHASE 4 SHOP TEST</strong> — Use legacy DSB as the official record today. Enter
          the same transactions here only for comparison.
        </div>
      )}
      {session.status === 'active' && session.membership.role !== 'cashier' && (
        <div class="health-container no-print">
          <HealthPanel
            canAdjustStock={
              ['owner', 'manager'].includes(session.membership.role) &&
              (session.verified || session.offline)
            }
            quiet={isCounterEntryPath(currentPath)}
          />
        </div>
      )}
      <Router onChange={(event) => setCurrentPath(event.url.split(/[?#]/)[0])}>
        <Route path={appRoute.more} component={MoreRoute} session={session} />
        <Route path={appRoute.signup} component={SignupScreen} />
        <Route path={appRoute.join} component={JoinInviteScreen} />
        <Route path={appRoute.team} component={TeamScreen} />
        <Route path={appRoute.devices} component={DevicesScreen} />
        <Route path={appRoute.purchases} component={PurchasesScreen} />
        <Route path={appRoute.inventory} component={InventoryScreen} />
        <Route path={appRoute.pos} component={PosScreen} />
        <Route path={appRoute.customers} component={CustomersScreen} />
        <Route path={appRoute.salesHistory} component={SalesHistoryScreen} />
        <Route path={appRoute.sync} component={SyncScreen} />
        <Route path={appRoute.reports} component={ReportsScreen} />
        <Route path={appRoute.daybook} component={DayBookScreen} />
        <Route path={appRoute.profit} component={ProfitScreen} />
        <Route path={appRoute.returns} component={ReturnsScreen} />
        <Route path={appRoute.settings} component={SettingsScreen} />
        <Route path={appRoute.suppliers} component={SuppliersScreen} />
        <Route path={appRoute.expenses} component={ExpensesScreen} />
        <Route path={appRoute.stockAdjust} component={StockAdjustRoute} session={session} />
        <Route path={appRoute.stockClose} component={StockCloseRoute} session={session} />
        <Route path={appRoute.stockManager} component={StockManagerRoute} session={session} />
        <Route path={appRoute.openings} component={OpeningsScreen} />
        <Route path={appRoute.search} component={SearchScreen} />
        <Route path={appRoute.auditLog} component={AuditLogScreen} />
        <Route path={appRoute.onlineShop} component={OnlineShopScreen} />
        <Route path={appRoute.orders} component={OrdersScreen} />
        <Route path={appRoute.quickBill} component={QuickBillScreen} />
        <Route path={appRoute.priceDesk} component={PriceDeskScreen} />
        <Route path={appRoute.itemPrice} component={ItemPriceScreen} />
        <Route path={appRoute.calculator} component={CalculatorScreen} />
        <Route
          default
          component={HomeOrNotFound}
          session={session}
          home={isHomePath(currentPath)}
        />
      </Router>
      {session.status === 'active' && (
        <BottomNav
          role={session.membership.role}
          currentPath={currentPath}
          moreBadge={orderPulse.open}
        />
      )}
    </>
  );
}

// The header's shop name comes from the receipt-profile cache; when nothing usable is cached yet (new
// device, or only a placeholder), read it once so the line shows the real name instead of staying empty.
// It owns its refresh state: updating the name must NOT re-render App (that would remount Home and
// re-fetch every tile just after the first screen).
function ShopName({ session }: { session: ReturnType<typeof useSession> }) {
  const [, refreshName] = useState(0);
  const activeUser = session.status === 'active' ? session.session.user.id : '';
  const firstShop = session.status === 'active' ? session.membership.shopIds[0] : undefined;
  useEffect(() => {
    if (!activeUser || !firstShop) return;
    if (readCachedShopName(activeUser, [firstShop])) return;
    void loadShopProfile(firstShop)
      .then(() => refreshName((n) => n + 1))
      .catch(() => undefined);
  }, [activeUser, firstShop]);
  return (
    <small>
      {(session.status === 'active' &&
        readCachedShopName(session.session.user.id, session.membership.shopIds)) ||
        'Your shop workspace'}
    </small>
  );
}

// Fixed components, never inline ones: App renders again on every order poll (30 s), and an inline component would be
// rebuilt each time. That dropped a search being typed, and would drop a stock count or its chosen item.
type SessionProps = { session: ReturnType<typeof useSession> };
function MoreRoute({ session }: SessionProps) {
  const active = session.status === 'active';
  return (
    <MoreScreen
      role={active ? session.membership.role : null}
      stockAdjustReady={active && (session.verified || session.offline)}
    />
  );
}
function StockAdjustRoute({ session }: SessionProps) {
  return session.status === 'active' && !(session.verified || session.offline) ? (
    <p>Loading…</p>
  ) : (
    <StockAdjustScreen />
  );
}
function StockCloseRoute({ session }: SessionProps) {
  return session.status === 'active' && ['owner', 'manager'].includes(session.membership.role) ? (
    <StockCloseScreen />
  ) : (
    <p>Owner or manager only.</p>
  );
}
function StockManagerRoute({ session }: SessionProps) {
  return session.status === 'active' && ['owner', 'manager'].includes(session.membership.role) ? (
    <StockManagerScreen />
  ) : (
    <p>Owner or manager only.</p>
  );
}
function HomeOrNotFound(props: { session: ReturnType<typeof useSession>; home: boolean }) {
  return props.home ? <Home session={props.session} /> : <NotFound />;
}

function Home({ session }: { session: ReturnType<typeof useSession> }) {
  const [rev, setRev] = useState(0);
  const [searching, setSearching] = useState(false);
  // The figures are read again when the app comes back to the front, and every 2 minutes while it stays there.
  const quiet = useRef(false);
  quiet.current = searching;
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && !quiet.current)
        setRev((n) => n + 1);
    };
    const t = setInterval(again, 120000);
    document.addEventListener('visibilitychange', again);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', again);
    };
  }, []);
  if (session.status === 'loading') return <p>Loading…</p>;
  if (session.status === 'error')
    return (
      <main>
        <p role="alert">Unable to load your session: {session.message}</p>
        <p>Please refresh and try again.</p>
      </main>
    );
  if (session.status === 'signed-out') return <LoginScreen />;
  if (session.status === 'no-tenant')
    return (
      <>
        <VerificationBanner session={session.session} />
        <NoTenantScreen />
      </>
    );
  return (
    <>
      <VerificationBanner session={session.session} />
      <main class={`dashboard${searching ? ' searching' : ''}`}>
        <div class="dashboard-heading">
          <h1>Overview</h1>
          <span class="muted">
            {new Date().toLocaleDateString('en-IN', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </span>
          {/* Everyone else has these in Tools, one row below. */}
          {session.membership.role === 'cashier' && (
            <>
              <a class="quiet-link" href={appRoute.search}>
                Search
              </a>
              <a class="quiet-link" href={appRoute.sync}>
                Sync status
              </a>
            </>
          )}
        </div>
        {['owner', 'manager'].includes(session.membership.role) && <PriceFlagsPanel />}
        {['owner', 'manager'].includes(session.membership.role) && <NoPricePanel />}
        {['owner', 'manager'].includes(session.membership.role) && <NearExpiryPanel />}
        {session.offline && (
          <p class="banner warning" role="status">
            Offline: showing the last saved shop data. Sales can be queued safely and will sync
            later.
          </p>
        )}
        {session.membership.role !== 'cashier' && (
          <HomeOverview rev={rev} onSearch={setSearching} />
        )}
        {session.membership.role !== 'cashier' && (
          <DayBookTile rev={rev} onRefresh={() => setRev((n) => n + 1)} />
        )}
        {session.membership.role !== 'cashier' && (
          <AttentionTile key={rev} userId={session.session.user.id} />
        )}
        <OpenRemarksTile userId={session.session.user.id} />
        <h2 class="section-label">Quick entry</h2>
        <QuickEntry role={session.membership.role} />
        <HomeRow
          name="all-screens"
          title="All screens"
          userId={session.session.user.id}
          count={null}
          tone="neutral"
          summary="Sales, purchases, ledger, reports"
        >
          <nav class="workspace-list" aria-label="Shop actions">
            <a href={appRoute.pos}>
              <Icon name="bill" />
              <strong>Sales POS</strong>
              <Icon name="arrow" />
            </a>
            {session.membership.role !== 'cashier' && (
              <a href={appRoute.purchases}>
                <Icon name="purchase" />
                <strong>Purchase bills</strong>
                <Icon name="arrow" />
              </a>
            )}
            <a href={appRoute.customers}>
              <Icon name="people" />
              <strong>Customers & ledger</strong>
              <Icon name="arrow" />
            </a>
            {session.membership.role !== 'cashier' && (
              <>
                <a href={appRoute.suppliers}>
                  <Icon name="people" />
                  <strong>{t('suppliers')}</strong>
                  <Icon name="arrow" />
                </a>
                <a href={appRoute.expenses} aria-label="Expenses">
                  <Icon name="expense" />
                  <strong>Expenses</strong>
                  <Icon name="arrow" />
                </a>
                <a href={appRoute.reports}>
                  <Icon name="report" />
                  <strong>Reports & recovery</strong>
                  <Icon name="arrow" />
                </a>
              </>
            )}
            <a href={appRoute.salesHistory}>
              <Icon name="bill" />
              <strong>Sales history</strong>
              <Icon name="arrow" />
            </a>
            <a href={appRoute.returns}>
              <Icon name="bill" />
              <strong>Returns</strong>
              <Icon name="arrow" />
            </a>
            <a href={appRoute.sync}>
              <Icon name="sync" />
              <strong>Sync & offline</strong>
              <Icon name="arrow" />
            </a>
          </nav>
        </HomeRow>
        <details class="card shop-tools">
          <summary>Shop management</summary>
          <nav class="management-links" aria-label="Shop management">
            {['owner', 'manager'].includes(session.membership.role) &&
              (session.verified || session.offline) && (
                <a href={appRoute.stockAdjust}>Stock adjust</a>
              )}
            {['owner', 'manager'].includes(session.membership.role) && session.verified && (
              <>
                <a href={appRoute.stockManager}>Stock Manager</a>
                <a href={appRoute.stockClose}>Stock close</a>
              </>
            )}
            <a href={appRoute.team}>Team</a>
            <a href={appRoute.devices}>Devices</a>
            <a href={appRoute.settings}>Settings</a>
          </nav>
        </details>
        <div class="account-row">
          <span class="muted">Signed in · {session.membership.role}</span>
          <SignOutButton />
        </div>
      </main>
    </>
  );
}
