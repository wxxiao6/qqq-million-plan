export type NamedPlatformKey = `named:${string}`;

export function isNamedPlatformKey(value: unknown): value is NamedPlatformKey {
  return typeof value === "string" && /^named:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

export function effectivePlatformKey<T extends string | null>(account: T, platformKey?: string | null): T | string {
  return platformKey ?? account;
}

export type NamedPlatform = { key: string; name: string };

export function normalizeNamedPlatformName(name: string): string {
  return name.normalize("NFKC").replace(/\s+/gu, "").toLocaleLowerCase("zh-CN");
}

export function namedPlatformNames(platforms: readonly NamedPlatform[]): Record<string, string> {
  return Object.fromEntries(platforms.map(({ key, name }) => [key, name]));
}

export function findNamedPlatform(value: string, platforms: readonly NamedPlatform[]) {
  const canonical = normalizeNamedPlatformName(value);
  return platforms.find(({ key, name }) => key === value || normalizeNamedPlatformName(name) === canonical);
}
