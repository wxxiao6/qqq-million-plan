import { FilterPanel } from "@/components/filter-panel";
import { PageForm as Form } from "@/components/site-navigation";
import { FundSearch } from "@/components/fund-search";
import Link from "@/components/site-navigation";
import { ChevronDown, Download } from "lucide-react";
import { ACCOUNT_LABELS, PLATFORM_ORDER } from "@/components/labels";
import { PageHeader } from "@/components/region";
import { PendingSubscriptionForm } from "@/components/holdings/pending-forms";
import { MobileRecordList, MobileRecordSummary } from "./record-list";
import { VerificationFilters } from "@/components/records/verification-filters";
import { ReconciliationDialog } from "@/components/records/reconciliation-dialog";
import { rawAccountForPlatform } from "@/lib/purchase-platform";
import { formatBeijingDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RECORD_STATE_LABELS, recordsHref, type RecordSearch } from "@/lib/record-filters";
import { loadRecordsPage, PC_RECORD_TABS } from "@/server/pages/records";

const selectClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground";

export default async function RecordsPage({ searchParams }: { searchParams: Promise<RecordSearch> }) {
  const { filters, rows, totals, names, managers, plans, batches, named, namedSelected, namedExists, companyOptions, pageCount, month, previous } = await loadRecordsPage("mobile", searchParams);
  return <div className="records-desk space-y-4">
    <PageHeader title="投资记录"
      aside={<div>
        <PendingSubscriptionForm names={names} plans={plans} managers={managers}
          initialAccount={namedSelected ? namedExists ? namedSelected : undefined : rawAccountForPlatform(filters.account) ?? undefined} initialSymbol={filters.fund} />
      </div>}
    />
    <div className="workspace-panel record-filters">
      <nav aria-label="按记录状态快速筛选" className="choice-strip record-tabs">
        {PC_RECORD_TABS.map(status => <Link key={status} aria-current={filters.status === status ? "page" : undefined} scroll={false}
          href={recordsHref({ ...filters, status, page:1 })}>{status ? RECORD_STATE_LABELS[status] : "全部记录"}</Link>)}
      </nav>
      {filters.status && !PC_RECORD_TABS.includes(filters.status) && <p className="text-sm text-muted-foreground">
        当前筛选 · {RECORD_STATE_LABELS[filters.status]}
      </p>}
      <details className="op-record-options" open={!!(filters.fund || filters.account || filters.month || filters.debit || filters.shares)}>
        <summary>筛选与汇总 · 实扣与份额 · {totals.count} 笔</summary>
    <MobileRecordSummary totals={totals} />
      <Form action="/records" scroll={false} role="search" key={recordsHref({ ...filters, fund: "", page: 1 })}
        className="mobile-filters" aria-label="投资记录筛选">
        {filters.batch && <input type="hidden" name="batch" value={filters.batch} />}
        <div className="min-w-0"><FundSearch name="fund" query={filters.fund} /></div>
        <FilterPanel label="平台与月份" active={!!(filters.account || filters.month)}>
          <div className="col-span-2 flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="按申购月份快速筛选" className="choice-strip">
              {[["", "全部月份"], [month, "本月"], [previous, "上月"]].map(([value, label]) => <Link key={value} scroll={false} aria-current={filters.month === value ? "page" : undefined}
                href={recordsHref({ ...filters, month:value, page:1 })}>{label}</Link>)}
            </nav>
          </div>
          <label className="grid min-w-0 gap-1.5 text-xs text-muted-foreground">购买平台
            <select name="account" defaultValue={filters.account} className={selectClass}>
              <option value="">全部平台</option>
              {PLATFORM_ORDER.map((value) => <option key={value} value={value}>{value === "gf_direct" ? "全部基金公司直销" : value === "other" ? "其他（未归类）" : ACCOUNT_LABELS[value]}</option>)}
              {named.length ? <optgroup label="自定义代销平台">
                {named.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}
              </optgroup> : null}
              {namedSelected && !namedExists ? <option value={namedSelected}>未识别购买平台</option> : null}
              {companyOptions.length > 0 ? <optgroup label="基金公司直销">
                {companyOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </optgroup> : null}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-xs text-muted-foreground">申购月份
            <Input type="month" name="month" defaultValue={filters.month} className="h-10 bg-card text-foreground" />
          </label>
        </FilterPanel>
        <VerificationFilters filters={filters} />
        <input type="hidden" name="status" value={filters.status} />
        <Button type="submit" className="h-10 px-5">查询</Button>
        {(filters.account || filters.month || filters.fund || filters.status || filters.batch || filters.debit || filters.shares) &&
          <Link href="/records" scroll={false} className="inline-flex h-10 items-center text-sm text-primary hover:underline">重置筛选</Link>}
        <span role="status" className="ml-auto inline-flex h-10 items-center text-sm text-muted-foreground">共 {totals.count} 笔</span>
      </Form>
      </details>
    </div>
    {filters.batch && <p className="text-sm text-muted-foreground">当前仅查看本批已更新的记录。<Link className="ml-2 text-copper underline" href={recordsHref({ ...filters, batch: undefined, page: 1 })}>清除批次筛选</Link></p>}
    <details className="mobile-disclosure"><summary>对账与导出<ChevronDown size={16} /></summary>
      <div className="flex flex-wrap items-center gap-2 pb-3">
        {totals.count > 0 ? <Button asChild variant="outline" size="sm">
          <a href={recordsHref(filters, "/records/export")} download title="导出当前筛选范围内所有页，文件包含金额及份额">
            <Download aria-hidden="true" />导出筛选结果
          </a>
        </Button> : <Button type="button" variant="outline" size="sm" disabled><Download aria-hidden="true" />导出筛选结果</Button>}
        <ReconciliationDialog />
      </div>
    </details>
    <MobileRecordList rows={rows} />
    {batches.length > 0 && <section className="space-y-2 rounded-xl border border-border bg-card p-4" aria-label="最近核对批次">
      <h2 className="text-sm font-medium">最近核对批次</h2>
      <ul className="divide-y divide-border/70">
        {batches.map((batch) => <li key={batch.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs text-muted-foreground">
          <span>{formatBeijingDateTime(batch.createdAt) ?? batch.createdAt} · 更新 {batch.matched} / {batch.total} 行 · 重复 {batch.duplicate} · 冲突 {batch.conflict} · 未匹配 {batch.unmatched} · 无效 {batch.invalid}</span>
          <Link href={`/records?batch=${batch.id}`} className="text-copper hover:underline">查看本批记录</Link>
        </li>)}
      </ul>
    </section>}
    {pageCount > 1 && <nav aria-label="投资记录分页" className="flex items-center justify-end gap-2 text-sm">
      <span className="mr-2 text-muted-foreground">第 {filters.page} / {pageCount} 页</span>
      {filters.page > 1 && <Button variant="outline" size="sm" asChild>
        <Link href={recordsHref({ ...filters, page: filters.page - 1 })} prefetch={false}>上一页</Link>
      </Button>}
      {filters.page < pageCount && <Button variant="outline" size="sm" asChild>
        <Link href={recordsHref({ ...filters, page: filters.page + 1 })} prefetch={false}>下一页</Link>
      </Button>}
    </nav>}
  </div>;
}
