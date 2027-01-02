"use client";

import { SiteContext } from "./site-navigation";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";

type Props = {
  query: string; includeManager?: boolean;
  controls?: string;
} & ({ onQueryChange: (value: string) => void; name?: never } | { name: "q" | "fund"; onQueryChange?: never });

/** Local lists filter immediately. GET forms keep a draft until the user submits. */
export function FundSearch({ query, controls, name, onQueryChange, includeManager }: Props) {
  const mobile = useContext(SiteContext) === "mobile";
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const id = useId();
  const [draft, setDraft] = useState(query);
  const [applied, setApplied] = useState(query);
  if (query !== applied) {
    setApplied(query);
    setDraft(query);
  }

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"]')) return;
      event.preventDefault();
      const panel = input.current?.closest("details");
      if (panel) panel.open = true;
      input.current?.focus();
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  function clear() {
    const field = input.current;
    if (!field) return;
    setDraft("");
    field.focus();
    if (onQueryChange) onQueryChange("");
    else if (query) {
      // FormData is read synchronously, before React commits the cleared draft.
      field.value = "";
      field.form?.requestSubmit();
    }
  }

  return <div className="grid min-w-0 gap-1.5">
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <label htmlFor={id} className="font-medium text-foreground">基金搜索</label>
      <span aria-hidden className="h-2.5 w-px bg-border" />
      <span id={`${id}-hint`} className={name && draft.trim() !== query ? "text-primary" : undefined}>
        {name ? draft.trim() !== query ? "按回车应用搜索" : "回车查询" : "输入即筛选"}
      </span>
    </div>
    <div className="group flex h-10 min-w-0 items-center gap-2 rounded-[9px] border border-input bg-card px-3 transition-shadow focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/10">
      <Search aria-hidden className="size-4 shrink-0 text-muted-foreground group-focus-within:text-primary" />
      <input ref={input} id={id} name={name} type="search" value={draft} maxLength={100}
        aria-label={includeManager ? "搜索基金名称、公司或代码" : "搜索基金名称或代码"} aria-controls={controls} aria-describedby={`${id}-hint`} aria-keyshortcuts="Meta+k Control+k"
        autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="search" placeholder={includeManager ? "基金名称、公司或代码" : mobile ? "基金名称或代码" : "基金名称或代码，如 南方 100 A"}
        className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/80 [&::-webkit-search-cancel-button]:appearance-none"
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={event => { composing.current = false; onQueryChange?.(event.currentTarget.value); }}
        onChange={event => {
          setDraft(event.target.value);
          if (!composing.current) onQueryChange?.(event.target.value);
        }}
        onKeyDown={event => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing && !composing.current && (draft || query)) {
            event.preventDefault();
            event.stopPropagation();
            clear();
          }
        }} />
      {draft || query ? <button type="button" aria-label="清空搜索" title="清空搜索（Esc）" onClick={clear}
        className="-mr-2 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring">
        <X aria-hidden className="size-4" />
      </button> : <kbd aria-hidden title="按 Command 或 Ctrl + K 聚焦搜索" className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground">⌘ / Ctrl K</kbd>}
    </div>
  </div>;
}
