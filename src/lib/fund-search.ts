import { normalizeManager } from "./purchase-platform";
import { DCA_SHARE_CLASSES } from "./dca";

type SearchFund = { symbol: string; manager?: string | null; name?: string | null; shareClass?: string | null };
const shareClasses = new Set(DCA_SHARE_CLASSES.map(value => value.toLowerCase()));

/** Space-separated terms must all match the same fund, in any order. */
export function matchFundQuery(query: string) {
  const terms = query.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return () => true;
  return (fund: SearchFund) => {
    const name = (fund.name ?? "").normalize("NFKC").toLowerCase().trim();
    const manager = fund.manager?.normalize("NFKC").trim().toLowerCase();
    // Non-catalog holdings may only have a name. Avoid treating ETF or QDII as F or I.
    const share = fund.shareClass?.toLowerCase() ?? name.match(/(?:^|[^a-z])([a-z])类?(?:\(?(?:人民币|美元(?:现汇|现钞)?)\)?)?$/)?.[1];
    return terms.every(term => {
      if (/^\d{6}$/.test(term)) return fund.symbol === term;
      if (shareClasses.has(term)) return share === term;
      if (manager && (manager.includes(term) || normalizeManager(manager).includes(term) || normalizeManager(manager) === normalizeManager(term))) return true;
      return fund.symbol.includes(term) || name.includes(term) ||
        name.replaceAll("纳斯达克", "纳指").includes(term.replaceAll("纳斯达克", "纳指"));
    });
  };
}
