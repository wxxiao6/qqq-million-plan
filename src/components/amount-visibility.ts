"use client";

import { useSyncExternalStore } from "react";

// Reuse the holdings preference so an existing choice survives this update.
const STORAGE_KEY = "holdings-overview-show-numbers";
const CHANGE_EVENT = "holdings-overview-visibility-change";
let fallback = true;

function readVisibility() {
  try { return window.localStorage.getItem(STORAGE_KEY) !== "hidden"; }
  catch { return fallback; }
}

function subscribe(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === STORAGE_KEY || event.key === null) onChange();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export function setAmountVisibility(visible: boolean) {
  fallback = visible;
  try { window.localStorage.setItem(STORAGE_KEY, visible ? "visible" : "hidden"); }
  catch { /* Keep the preference for the current tab when storage is unavailable. */ }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// Avoid rendering amounts before the saved browser preference is known.
const serverVisibility = () => false;
export function useAmountVisibility() {
  return useSyncExternalStore(subscribe, readVisibility, serverVisibility);
}
