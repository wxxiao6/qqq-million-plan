import type { ReactNode } from "react";
import { SiteDocument } from "@/app/site-document";
import { AppNav } from "./nav";
import "./styles.css";

export default function Layout({ children }: { children: ReactNode }) {
  return <SiteDocument site="mobile" Nav={AppNav}>{children}</SiteDocument>;
}
