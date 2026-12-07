import type { Metadata, Viewport } from "next";
import { Archivo, IBM_Plex_Mono, Instrument_Serif, Syne } from "next/font/google";
import { headers } from "next/headers";
import { type ReactNode, Suspense } from "react";
import { AppShell, type ShellUpcomingFestival } from "@/components/features/AppShell";
import { MusicServicesProvider } from "@/components/features/MusicServicesContext";
import { ServiceWorkerRegistrar } from "@/components/features/ServiceWorkerRegistrar";
import { formatCompactDateRange } from "@/domain/date-format";
import { buildIosSplashLinks } from "@/domain/ios-splash";
import { ICON_ASSET_VERSION } from "@/domain/manifest";
import { DEFAULT_MUSIC_SERVICES, type MusicServiceId } from "@/domain/music-services";
import { DARK_THEME_COLOR, LIGHT_THEME_COLOR } from "@/domain/theme";
import { I18nProvider } from "@/i18n/context";
import { getServerDictionary } from "@/i18n/server";
import { getCurrentUser } from "@/server/auth/dal";
import {
  getCachedShellBadgeCounts,
  getCachedUserEditionsWithCounts,
} from "@/server/services/cached-queries";
import { getUserMusicServices } from "@/server/services/music-services";
import "./globals.css";

const syne = Syne({
  subsets: ["latin"],
  weight: ["700", "800"],
  variable: "--font-syne",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-instrument-serif",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
});

const archivo = Archivo({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-archivo",
});

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getServerDictionary();
  return {
    title: "KUE",
    applicationName: "KUE",
    description: dict.meta.description,
    appleWebApp: {
      capable: true,
      title: "KUE",
      statusBarStyle: "default",
    },
    formatDetection: {
      telephone: false,
    },
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "any" },
        { url: `/icons/icon-192.png?v=${ICON_ASSET_VERSION}`, sizes: "192x192", type: "image/png" },
        { url: `/icons/icon-512.png?v=${ICON_ASSET_VERSION}`, sizes: "512x512", type: "image/png" },
        { url: `/icons/icon.svg?v=${ICON_ASSET_VERSION}`, type: "image/svg+xml" },
      ],
      shortcut: [{ url: "/favicon.ico" }],
      apple: [
        {
          url: `/apple-touch-icon.png?v=${ICON_ASSET_VERSION}`,
          sizes: "180x180",
          type: "image/png",
        },
      ],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f4ef" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

const IOS_SPLASH_LINKS = buildIosSplashLinks();

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("kue-theme");var p=t==="light"||t==="dark"?t:"system";var m=document.querySelector('meta[name="color-scheme"]');if(m)m.setAttribute("content",p==="system"?"light dark":p);var metas=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<metas.length;i++){var el=metas[i];if(el.parentNode)el.parentNode.removeChild(el);}var add=function(content,media){var meta=document.createElement("meta");meta.setAttribute("name","theme-color");meta.setAttribute("content",content);if(media)meta.setAttribute("media",media);document.head.appendChild(meta);};if(p==="system"){add("${LIGHT_THEME_COLOR}","(prefers-color-scheme: light)");add("${DARK_THEME_COLOR}","(prefers-color-scheme: dark)");}else{add(p==="light"?"${LIGHT_THEME_COLOR}":"${DARK_THEME_COLOR}");}var resolved=p==="system"?(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p;var sb=document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');if(sb)sb.setAttribute("content",resolved==="dark"?"black":"default");}catch(e){}})();`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const [{ locale }, currentUser, nonce] = await Promise.all([
    getServerDictionary(),
    getCurrentUser(),
    headers().then((h) => h.get("x-nonce") ?? undefined),
  ]);

  let upcomingFestivals: ShellUpcomingFestival[] = [];
  let unreadNotificationsCount = 0;
  let incomingRequestsCount = 0;
  let userMusicServices: MusicServiceId[] = [...DEFAULT_MUSIC_SERVICES];

  if (currentUser) {
    const [editions, badges, savedMusicServices] = await Promise.all([
      getCachedUserEditionsWithCounts(currentUser.id).catch(() => []),
      getCachedShellBadgeCounts(currentUser.id).catch(() => ({
        unreadNotifications: 0,
        incomingRequests: 0,
      })),
      getUserMusicServices(currentUser.id).catch(() => [...DEFAULT_MUSIC_SERVICES]),
    ]);

    unreadNotificationsCount = badges.unreadNotifications;
    incomingRequestsCount = badges.incomingRequests;
    userMusicServices = savedMusicServices;

    const todayIso = new Date().toISOString().slice(0, 10);
    upcomingFestivals = editions
      .filter((ed) => {
        const endIso = ed.endDate ? ed.endDate.toISOString().slice(0, 10) : null;
        const startIso = ed.startDate ? ed.startDate.toISOString().slice(0, 10) : null;
        if (endIso) return endIso >= todayIso;
        if (startIso) return startIso >= todayIso;
        return ed.year >= Number(todayIso.slice(0, 4));
      })
      .sort((a, b) => {
        const aKey = a.startDate ? a.startDate.toISOString().slice(0, 10) : `${a.year}-99-99`;
        const bKey = b.startDate ? b.startDate.toISOString().slice(0, 10) : `${b.year}-99-99`;
        return aKey.localeCompare(bKey);
      })
      .slice(0, 3)
      .map((ed) => ({
        id: ed.id,
        brandSlug: ed.festival.slug,
        slug: ed.slug,
        name: ed.festival.name,
        year: ed.year,
        location: ed.location,
        datesLabel: formatCompactDateRange(ed.startDate, ed.endDate, ed.year),
      }));
  }

  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${syne.variable} ${instrumentSerif.variable} ${ibmPlexMono.variable} ${archivo.variable}`}
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
        {IOS_SPLASH_LINKS.map((link) => (
          <link
            key={`${link.href}:${link.media}`}
            rel="apple-touch-startup-image"
            href={link.href}
            media={link.media}
          />
        ))}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: Inline theme bootstrap prevents FOUC before hydration */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <I18nProvider initialLocale={locale}>
          <MusicServicesProvider
            key={currentUser?.id ?? "anon"}
            initialServices={userMusicServices}
          >
            <ServiceWorkerRegistrar />
            {currentUser ? (
              <Suspense fallback={children}>
                <AppShell
                  currentUser={currentUser}
                  upcomingFestivals={upcomingFestivals}
                  unreadNotificationsCount={unreadNotificationsCount}
                  incomingRequestsCount={incomingRequestsCount}
                >
                  {children}
                </AppShell>
              </Suspense>
            ) : (
              children
            )}
          </MusicServicesProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
