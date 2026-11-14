"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { namedPlatformNames, type NamedPlatform } from "@/lib/named-platform";

type Registry = { platforms: NamedPlatform[]; names: Record<string, string>; remember: (platform: NamedPlatform) => void };
const PlatformRegistry = createContext<Registry>({ platforms: [], names: {}, remember: () => {} });

export function NamedPlatformsProvider({ initialPlatforms, children }: { initialPlatforms: NamedPlatform[]; children: ReactNode }) {
  const [created, setCreated] = useState<NamedPlatform[]>([]);
  const registry = useMemo(() => {
    const platforms = [...new Map([...initialPlatforms, ...created].map((platform) => [platform.key, platform])).values()]
      .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    return { platforms, names: namedPlatformNames(platforms), remember: (platform: NamedPlatform) => setCreated((old) => [...old, platform]) };
  }, [initialPlatforms, created]);
  return <PlatformRegistry.Provider value={registry}>{children}</PlatformRegistry.Provider>;
}

export function useNamedPlatforms() {
  return useContext(PlatformRegistry);
}
