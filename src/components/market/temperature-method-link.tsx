"use client";

import { CircleHelp } from "lucide-react";

export function TemperatureMethodLink() {
  return (
    <a
      className="inline-flex items-center gap-1"
      href="#heat-method"
      onClick={() => {
        const method = document.getElementById("heat-method");
        if (method instanceof HTMLDetailsElement) method.open = true;
      }}
    >
      <CircleHelp size={14} />
      如何计算
    </a>
  );
}
