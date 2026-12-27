export type NavIdentity = { code?: string; currency?: string; shareClass?: string };
type CatalogIdentity = { currency: string; shareClass: string | null };

/** The share code identifies its catalog currency and class. Reject any contradictory metadata. */
export function matchesNavIdentity(row: NavIdentity, code: string, fund?: CatalogIdentity) {
  return (row.code == null || row.code === code)
    && (row.currency == null || row.currency === fund?.currency)
    && (row.shareClass == null || row.shareClass === fund?.shareClass);
}

export type FundNavRecord = NavIdentity & {
  code: string;
  navDate: string;
  nav: number;
  dailyChangePct: number | null;
  sourceUrl: string;
  recentHistory?: Array<NavIdentity & { navDate: string; nav: number; dailyChangePct: number | null }>;
};

export type FundNavSource = {
  name: string;
  fetchNav: (code: string, fetcher?: typeof fetch) => Promise<FundNavRecord>;
};
