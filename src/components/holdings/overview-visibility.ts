"use client";

import { useSyncExternalStore } from "react";

const KEY = "holdings-overview-show-numbers";
const EVENT = "holdings-overview-visibility-change";
let fallback = true;

function read(): boolean {
  try { return window.localStorage.getItem(KEY) !== "hidden"; }
  catch { return fallback; }
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, onChange);
  };
}

export function useOverviewVisibility() {
  return useSyncExternalStore(subscribe, read, () => false);
}

export function setOverviewVisibility(visible: boolean) {
  fallback = visible;
  try { window.localStorage.setItem(KEY, visible ? "visible" : "hidden"); }
  catch { /* Keep the control usable if browser storage is unavailable. */ }
  window.dispatchEvent(new Event(EVENT));
}
