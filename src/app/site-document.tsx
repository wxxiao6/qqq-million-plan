import type { Metadata, Viewport } from "next";
import type { ComponentType, ReactNode } from "react";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import { NamedPlatformsProvider } from "@/components/platforms/platform-provider";
import { loadNamedPlatforms } from "@/server/platforms/read";
import { SiteContext } from "@/components/site-navigation";
import type { Site } from "@/lib/site-path";
import { MarketAssistant } from "@/components/market-assistant";
import { getCurrentUser } from "@/server/auth/context";
import { UiProviders } from "@/components/ui-providers";
import "./globals.css";
import "./theme.css";

const display = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
  display: "swap",
});

const sans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-sans",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "百万纳指计划",
  description: "个人财务工作台：资产、持仓、纳指额度与市场关注度。",
  applicationName: "百万纳指计划",
  appleWebApp: { capable: true, title: "百万纳指", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/nasdaq-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/nasdaq-16.png", sizes: "16x16", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: "/icons/nasdaq-apple-touch.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f5f6f8",
};

export async function SiteDocument({ children, site, Nav }: {
  children: ReactNode;
  site: Site;
  Nav: ComponentType<{ user: { email: string } | null }>;
}) {
  const user = await getCurrentUser();
  const platforms = user ? await loadNamedPlatforms(user.id) : [];
  return (
    <html
      lang="zh-CN"
      data-site={site}
      className={`${display.variable} ${sans.variable} ${mono.variable} h-full`}
      suppressHydrationWarning
    >
      <body className="min-h-full bg-background text-foreground" suppressHydrationWarning>
        <SiteContext value={site}>
          <UiProviders>
            <NamedPlatformsProvider key={user?.id ?? "guest"} initialPlatforms={platforms}>
              <Nav user={user ? { email: user.email } : null} />
              <main className="app-main">{children}</main>
              {site === "pc" && <MarketAssistant />}
            </NamedPlatformsProvider>
          </UiProviders>
        </SiteContext>
      </body>
    </html>
  );
}
