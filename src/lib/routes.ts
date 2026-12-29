/** Detail page paths (level 3 of Overzicht → list → detail). */
export const INCOME_PATH = "/posten/inkomsten";
export const EXPENSE_PATH = "/posten/vaste-lasten";
export const TRANSFER_PATH = "/posten/overboekingen";

export const incomeHref = (id: number) => `${INCOME_PATH}/${id}`;
export const expenseHref = (id: number) => `${EXPENSE_PATH}/${id}`;
/** Transfers are linked by their (unique) name in the settings. */
export const transferHref = (name: string) => `${TRANSFER_PATH}/${encodeURIComponent(name)}`;
export const potHref = (id: number) => `/potjes/${id}`;
export const DEBTS_PATH = "/uitgaven/schuldig";
export const debtHref = (id: number) => `${DEBTS_PATH}/${id}`;
export const spendingHref = (id: number) => `/uitgaven/${id}`;
