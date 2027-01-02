"use client";

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { Icon } from "@/components/opaline/icon";

type View = "company" | "flat";
const ViewContext = createContext<View>("company");
const storageKey = "quota-radar-view";

function readView(): View {
  try { return localStorage.getItem(storageKey) === "flat" ? "flat" : "company"; }
  catch { return "company"; }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function RadarResults({ filters, info, children }: {
  filters: ReactNode; info: ReactNode; children: ReactNode;
}) {
  const saved = useSyncExternalStore(subscribe, readView, () => "company" as const);
  const [choice, setChoice] = useState<View>();
  const [search, setSearch] = useState(0);
  const view = choice ?? saved;
  function select(value: View) {
    setChoice(value);
    try { localStorage.setItem(storageKey, value); }
    catch { /* The current page still works when storage is blocked or full. */ }
  }

  return <section id="quota-results" className="radar-results" onSubmitCapture={() => setSearch(value => value + 1)}>
    {filters}
    <div className="radar-info">
      <div role="group" aria-label="额度列表视图" className="op-segments radar-view">
        <button type="button" aria-pressed={view === "company"} onClick={() => select("company")}>按基金公司</button>
        <button type="button" aria-pressed={view === "flat"} onClick={() => select("flat")}>平铺列表</button>
      </div>
      {info}
    </div>
    {/* A repeated search for the same code must also reopen a collapsed match. */}
    <ViewContext key={search} value={view}>{children}</ViewContext>
  </section>;
}

type Group = { summary: ReactNode; codes: string[] };

// Only reorder server-rendered slots. Each fund and its drawer travel once.
export function RadarRows({ groups, rows, flatOrder }: {
  groups: Group[]; rows: ReadonlyMap<string, ReactNode>; flatOrder: string[];
}) {
  const view = useContext(ViewContext);
  if (view === "flat") return flatOrder.map(code => rows.get(code));
  return groups.map(({ summary, codes }) =>
    <details className="radar-company" key={codes[0]} open>
      <summary>{summary}<Icon name="down" /></summary>
      {codes.map(code => rows.get(code))}
    </details>);
}
