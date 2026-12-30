// Rarely used screens, loaded on demand as ONE chunk (D2): one chunk compresses better than many, and
// the service worker precaches it (dist/precache.json) so these screens still open offline.
import './d6.css';
export { TeamScreen } from './screens/TeamScreen';
export { DevicesScreen } from './screens/DevicesScreen';
export { CustomersScreen } from './screens/CustomersScreen';
export { SalesHistoryScreen } from './screens/SalesHistoryScreen';
export { SyncScreen } from './screens/SyncScreen';
export { ReportsScreen } from './screens/ReportsScreen';
export { ReturnsScreen } from './screens/ReturnsScreen';
export { SettingsScreen } from './screens/SettingsScreen';
export { ExpensesScreen } from './screens/ExpensesScreen';
export { StockAdjustScreen } from './screens/StockAdjustScreen';
export { StockCloseScreen } from './screens/StockCloseScreen';
export { StockManagerScreen } from './screens/StockManagerScreen';
export { OpeningsScreen } from './screens/OpeningsScreen';
export { SearchScreen } from './screens/SearchScreen';
export { AuditLogScreen } from './screens/AuditLogScreen';
export { OnlineShopScreen } from './screens/OnlineShopScreen';
export { OrdersScreen } from './screens/OrdersScreen';
export { DayBookScreen, ProfitScreen } from './screens/DayBookScreen';
export { SignupScreen } from './screens/SignupScreen';
export { JoinInviteScreen } from './screens/JoinInviteScreen';
// Not a page: it sends the crash reports (0115). A file of its own would make the first download 2 KB bigger.
export { startCrashReports } from './lib/crashSend';
