/** K5: owner's day summary for WhatsApp-to-self. Uses exactly the Day Book figures, so it always reconciles. */
export type DayFigures = {
  sold: string;
  purchased: string;
  received: string;
  paidOut: string;
  expenses: string;
  netCash: string;
};
export function daySummaryText(shopName: string, dayLabel: string, f: DayFigures): string {
  return [
    `${shopName} — ${dayLabel}`,
    `Sold: ${f.sold}`,
    `Received (khata/other): ${f.received}`,
    `Purchased: ${f.purchased}`,
    `Paid out: ${f.paidOut}`,
    `Expenses: ${f.expenses}`,
    `Net cash: ${f.netCash}`,
  ].join('\n');
}
