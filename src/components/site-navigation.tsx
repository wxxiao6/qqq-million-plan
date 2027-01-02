"use client";

import NextForm from "next/form";
import NextLink from "next/link";
import { createContext, useContext, type ComponentProps } from "react";
import { siteHref, type Site } from "@/lib/site-path";

export const SiteContext = createContext<Site>("pc");

export function useSiteHref() {
  const site = useContext(SiteContext);
  return (href: string) => siteHref(site, href);
}

export default function Link({ href, ...props }: Omit<ComponentProps<typeof NextLink>, "href"> & { href: string }) {
  const resolve = useSiteHref();
  return <NextLink prefetch={false} {...props} href={resolve(href)} />;
}

export function PageForm({ action, ...props }: Omit<ComponentProps<typeof NextForm>, "action"> & { action: string }) {
  const resolve = useSiteHref();
  return <NextForm prefetch={false} {...props} action={resolve(action)} />;
}
