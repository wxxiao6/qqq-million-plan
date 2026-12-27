import { redirect } from "next/navigation";
import { isNamedPlatformKey } from "@/lib/named-platform";
import { loadNamedPlatforms } from "@/server/platforms/read";
import { parseDirectPlatformKey, salesPlatform } from "@/lib/purchase-platform";
import { beijingTodayISO, shiftISO } from "@/lib/format";
import { readRecentReconciliations } from "@/server/records/reconciliation";
import { loginHref } from "@/lib/auth-navigation";
import { parseRecordFilters, recordsHref, type RecordFilters, type RecordSearch } from "@/lib/record-filters";
import { getCurrentUser } from "@/server/auth/context";
import { investmentRecordsD1, readInvestmentRecords, RECORDS_PAGE_SIZE } from "@/server/records/read";
import { siteHref, type Site } from "@/lib/site-path";

export const PC_RECORD_TABS: readonly RecordFilters["status"][] = ["", "pending", "settled"];

export async function loadRecordsPage(site: Site, searchParams: Promise<RecordSearch>) {
  const search = await searchParams;
  const filters = parseRecordFilters(search);
  if (search.status === "estimated" || (site === "pc" && !PC_RECORD_TABS.includes(filters.status))) {
    redirect(siteHref(site, recordsHref({ ...filters, status: "", page: 1 })));
  }
  const user = await getCurrentUser();
  if (!user) redirect(siteHref(site, loginHref(recordsHref(filters))));

  const db = await investmentRecordsD1();
  const [{ rows, totals, names, managers, plans, directPlatforms }, batches, named] = await Promise.all([
    readInvestmentRecords(user.id, filters, db),
    readRecentReconciliations(user.id, db),
    loadNamedPlatforms(user.id),
  ]);
  const selectedCompany = parseDirectPlatformKey(filters.account);
  const companyOptions = selectedCompany && !directPlatforms.some(({ value }) => value === selectedCompany)
    ? [...directPlatforms, { value: selectedCompany, label: salesPlatform("direct", selectedCompany).label }]
    : directPlatforms;
  const namedSelected = isNamedPlatformKey(filters.account) ? filters.account : null;
  const namedExists = namedSelected && named.some(({ key }) => key === namedSelected);
  const pageCount = Math.max(1, Math.ceil(totals.count / RECORDS_PAGE_SIZE));
  if (filters.page > pageCount) redirect(siteHref(site, recordsHref({ ...filters, page: pageCount })));

  const month = beijingTodayISO().slice(0, 7);
  const previous = shiftISO(`${month}-01`, -1).slice(0, 7);
  return { filters, rows, totals, names, managers, plans, batches, named, namedSelected, namedExists, companyOptions, pageCount, month, previous };
}
