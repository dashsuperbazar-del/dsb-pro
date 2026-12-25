const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function appPath(path = '/') {
  if (!path.startsWith('/')) throw new Error('appPath expects an absolute app path');
  return basePath + path || '/';
}

export const appRoute = {
  home: appPath('/'),
  more: appPath('/more'),
  signup: appPath('/signup'),
  join: appPath('/join/:token?'),
  team: appPath('/team'),
  devices: appPath('/devices'),
  inventory: appPath('/inventory'),
  purchases: appPath('/purchases'),
  pos: appPath('/pos'),
  customers: appPath('/customers'),
  salesHistory: appPath('/sales-history'),
  sync: appPath('/sync'),
  reports: appPath('/reports'),
  daybook: appPath('/daybook'),
  profit: appPath('/profit'),
  returns: appPath('/returns'),
  settings: appPath('/settings'),
  suppliers: appPath('/suppliers'),
  expenses: appPath('/expenses'),
  stockAdjust: appPath('/stock-adjust'),
  stockClose: appPath('/stock-close'),
  stockManager: appPath('/stock-manager'),
  openings: appPath('/openings'),
  search: appPath('/search'),
  auditLog: appPath('/audit-log'),
  onlineShop: appPath('/online-shop'),
  orders: appPath('/orders'),
  quickBill: appPath('/quick'),
  priceDesk: appPath('/prices'),
  itemPrice: appPath('/prices/item'),
  calculator: appPath('/calc'),
};
