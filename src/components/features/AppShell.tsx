"use client";

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { AuthUserDTO } from "@/components/features/types";
import { IntentLink } from "@/components/ui/IntentLink";
import {
  MobileScrollHeaderProvider,
  MobileScrollHeaderTitle,
} from "@/components/ui/MobileScrollHeader";
import { PullToRefresh } from "@/components/ui/PullToRefresh";
import { festivalHomePath } from "@/domain/festival-routes";
import { syncAppBadge } from "@/domain/pwa-client";
import { useI18n } from "@/i18n/context";

interface SyncStats {
  total: number;
  done: number;
  pending: number;
  syncing: number;
  failed: number;
  missingPhotos: number;
}

interface SyncApiResponse {
  counts?: {
    total?: number;
    synced?: number;
    pending?: number;
    syncing?: number;
    failed?: number;
    missingPhotos?: number;
  };
}

function parseSyncStats(payload: SyncApiResponse): SyncStats | null {
  const counts = payload.counts;
  if (!counts || typeof counts.total !== "number") {
    return null;
  }
  return {
    total: counts.total,
    done: counts.synced ?? 0,
    pending: counts.pending ?? 0,
    syncing: counts.syncing ?? 0,
    failed: counts.failed ?? 0,
    missingPhotos: counts.missingPhotos ?? 0,
  };
}

/**
 * Dynamic views that benefit from an explicit refresh in installed PWAs,
 * where the browser chrome (and its reload button) is not available.
 */
function supportsPullToRefresh(pathname: string): boolean {
  if (
    pathname === "/" ||
    pathname === "/notifications" ||
    pathname === "/social" ||
    pathname === "/festival-mode"
  ) {
    return true;
  }
  return /^\/festivals\/[^/]+\/[^/]+\/agenda\/?$/.test(pathname);
}

export interface ShellUpcomingFestival {
  id: string;
  brandSlug: string;
  slug: string;
  name: string;
  year: number;
  location: string | null;
  datesLabel: string;
}

interface AppShellProps {
  currentUser: AuthUserDTO;
  upcomingFestivals: ShellUpcomingFestival[];
  unreadNotificationsCount: number;
  incomingRequestsCount: number;
  openFeedbackCount?: number;
  children: ReactNode;
}

function HomeIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      className="h-[18px] w-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
    >
      <path d="M2.5 11.5V6.5M6.25 14.5V3.5M10 12.5V5.5M13.75 15V2.5M16 10.5V7.5" />
    </svg>
  );
}

function FestivalsIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      className="h-[18px] w-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="miter"
    >
      <path d="M1.5 4.5H16.5V7.5L15 9L16.5 10.5V13.5H1.5V10.5L3 9L1.5 7.5V4.5Z" />
      <path d="M11.5 4.5V6.5M11.5 8V10M11.5 11.5V13.5" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="h-[17px] w-[17px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" />
    </svg>
  );
}

function SocialIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      className="h-[18px] w-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="miter"
    >
      <circle cx="6.5" cy="5.75" r="2.5" />
      <path d="M2 15V12.5L4 10.75H9L11 12.5V15" />
      <circle cx="12.5" cy="6.25" r="2" />
      <path d="M12.5 10.75H14.5L16.25 12.25V15" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      className="h-[18px] w-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="miter"
    >
      <path d="M9 2V3.5M5 7.5C5 5.29 6.79 3.5 9 3.5C11.21 3.5 13 5.29 13 7.5V11.5L15 13.5H3L5 11.5V7.5Z" />
      <path d="M7.25 13.5V14.5C7.25 15.46 8.04 16.25 9 16.25C9.96 16.25 10.75 15.46 10.75 14.5V13.5" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      className="h-[18px] w-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="M4.5 2V16M9 2V16M13.5 2V16" />
      <rect x="3" y="4.5" width="3" height="2.5" fill="currentColor" stroke="none" />
      <rect x="7.5" y="10.5" width="3" height="2.5" fill="currentColor" stroke="none" />
      <rect x="12" y="6.5" width="3" height="2.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

function AdminIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 18 18"
      className="h-[18px] w-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="miter"
    >
      <path d="M9 2L15 4.25V8.75C15 12.25 12.5 14.75 9 16C5.5 14.75 3 12.25 3 8.75V4.25L9 2Z" />
      <path d="M6.5 9L8.25 10.75L11.75 7.25" />
    </svg>
  );
}

export function AppShell({
  currentUser,
  upcomingFestivals,
  unreadNotificationsCount,
  incomingRequestsCount,
  openFeedbackCount = 0,
  children,
}: AppShellProps) {
  const { dict } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const mobileHeaderRef = useRef<HTMLElement>(null);
  const [syncStats, setSyncStats] = useState<SyncStats | null>(null);
  const [retryingSync, setRetryingSync] = useState(false);
  const [pendingNav, setPendingNav] = useState<{ href: string; fromPathname: string } | null>(null);
  const pendingTimerRef = useRef<number | null>(null);
  const isAdminUser = currentUser.role === "ADMIN";
  const shouldPollSync = syncStats !== null && (syncStats.pending > 0 || syncStats.syncing > 0);
  const pendingNavHref =
    pendingNav && pendingNav.fromPathname === pathname ? pendingNav.href : null;

  const lastSyncCheckRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
    };
  }, []);

  const markNavPending = (href: string) => {
    if (href === pathname) {
      return;
    }
    setPendingNav({ href, fromPathname: pathname });
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
    }
    pendingTimerRef.current = window.setTimeout(() => {
      setPendingNav(null);
      pendingTimerRef.current = null;
    }, 8000);
  };

  // Keep OS home-screen app icon badge in sync on iOS 16.4+ PWA & Android
  useEffect(() => {
    syncAppBadge(unreadNotificationsCount);
  }, [unreadNotificationsCount]);

  useEffect(() => {
    if (!isAdminUser || !pathname || pathname === "/login" || pathname === "/register") {
      return;
    }

    let cancelled = false;
    const fetchStats = async () => {
      if (document.hidden) {
        return;
      }
      lastSyncCheckRef.current = Date.now();
      try {
        const res = await fetch("/api/sync", { cache: "no-store" });
        if (res.ok) {
          const parsed = parseSyncStats((await res.json()) as SyncApiResponse);
          if (!cancelled && parsed) {
            setSyncStats(parsed);
          }
        }
      } catch {
        // Ignore transient network errors
      }
    };

    if (!shouldPollSync) {
      const elapsed = Date.now() - lastSyncCheckRef.current;
      if (elapsed < 20_000) {
        return;
      }
      const idleTimeout = setTimeout(() => {
        if (!cancelled) {
          void fetchStats();
        }
      }, 350);
      return () => {
        cancelled = true;
        clearTimeout(idleTimeout);
      };
    }

    void fetchStats();
    const timer = setInterval(() => {
      void fetchStats();
    }, 3000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pathname, shouldPollSync, isAdminUser]);

  const handleRetrySync = async (mode: "failed" | "missing-photos" = "failed") => {
    if (!isAdminUser) return;
    setRetryingSync(true);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      if (res.ok) {
        const parsed = parseSyncStats((await res.json()) as SyncApiResponse);
        if (parsed) {
          setSyncStats(parsed);
        }
        router.refresh();
      }
    } finally {
      setRetryingSync(false);
    }
  };

  const isAuthPage = pathname === "/login" || pathname === "/register";

  if (isAuthPage) {
    return <>{children}</>;
  }

  const isHome = pathname === "/";
  const isFestivalsRoot = pathname === "/festivals";
  const isInsideFestival =
    pathname.startsWith("/festivals/") ||
    pathname === "/lineup" ||
    pathname === "/festival-mode" ||
    pathname === "/manage" ||
    pathname === "/import";
  const isSearch = pathname === "/search";
  const isSocial = pathname === "/social" || pathname.startsWith("/u/");
  const isNotifications = pathname === "/notifications";
  const isSettings = pathname === "/settings";
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");

  const hasUnread = unreadNotificationsCount > 0;
  const hasIncomingRequests = incomingRequestsCount > 0;
  const hasOpenFeedback = isAdminUser && openFeedbackCount > 0;
  const isSyncingNow = syncStats !== null && (syncStats.pending > 0 || syncStats.syncing > 0);
  const showSyncStatus =
    syncStats !== null &&
    syncStats.total > 0 &&
    (isSyncingNow || (isAdminUser && (syncStats.failed > 0 || syncStats.missingPhotos > 0)));

  return (
    <MobileScrollHeaderProvider headerRef={mobileHeaderRef}>
      <div className="min-h-dvh w-full overflow-x-clip bg-bg text-ink wide:mx-auto wide:max-w-[1800px] wide:border-x wide:border-line">
        <div className="kue-shell-frame flex min-h-dvh w-full flex-col sm:flex-row">
          {/* TIER 1 (Phone V): Minimal TopBar with unified scroll title + Notifications bell */}
          <header
            ref={mobileHeaderRef}
            className="kue-top-bar kue-shell-mobile-bar sticky top-0 z-40 border-b border-line bg-bg"
          >
            <div className="flex h-12 items-stretch justify-between">
              <div className="flex min-w-0 flex-1 items-stretch">
                <IntentLink
                  href="/"
                  aria-label={dict.nav.logoAria}
                  className="relative flex shrink-0 select-none items-center border-r border-line px-3.5 font-display text-[1.25rem] font-extrabold uppercase leading-none tracking-[-0.04em] transition-colors hover:bg-acid hover:text-acid-ink"
                >
                  KUE
                </IntentLink>
                <MobileScrollHeaderTitle />
              </div>

              <IntentLink
                href="/notifications"
                prefetch
                showPendingBar
                onClick={() => markNavPending("/notifications")}
                aria-label={dict.nav.notifications}
                aria-current={isNotifications ? "page" : undefined}
                className={`relative flex w-12 shrink-0 items-center justify-center border-l border-line transition-colors active:bg-surface-elevated ${
                  pendingNavHref === "/notifications" || (!pendingNavHref && isNotifications)
                    ? "bg-surface text-ink"
                    : "text-ink hover:bg-surface"
                }`}
              >
                {isNotifications ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[3px] bg-acid"
                  />
                ) : null}
                <BellIcon />
                {hasUnread ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="absolute top-2.5 right-2.5 h-[7px] w-[7px] bg-acid"
                    />
                    <span className="sr-only"> ({unreadNotificationsCount})</span>
                  </>
                ) : null}
              </IntentLink>
            </div>
          </header>

          {/* TIER 2a (Phone H 56px) & TIER 2b (Tablet V 74px): Compact Left Rail */}
          <aside
            aria-label={dict.nav.mainAria}
            className="kue-shell-rail sticky top-0 h-dvh shrink-0 flex-col justify-between border-r border-line bg-bg"
          >
            <div>
              <IntentLink
                href="/"
                aria-label={dict.nav.logoAria}
                className="relative flex h-12 w-full items-center justify-center border-b border-line font-display text-[1.15rem] font-extrabold uppercase leading-none tracking-[-0.04em] transition-colors hover:bg-acid hover:text-acid-ink sm:h-14"
              >
                KUE
              </IntentLink>
              <nav className="flex flex-col">
                {[
                  { href: "/", label: dict.nav.home, active: isHome, icon: <HomeIcon /> },
                  {
                    href: "/festivals",
                    label: dict.nav.festivals,
                    active: isFestivalsRoot || isInsideFestival,
                    icon: <FestivalsIcon />,
                  },
                  {
                    href: "/search",
                    label: dict.nav.search,
                    active: isSearch,
                    icon: <SearchIcon />,
                  },
                  {
                    href: "/social",
                    label: dict.nav.social,
                    active: isSocial,
                    icon: <SocialIcon />,
                    dot: hasIncomingRequests,
                  },
                ].map((item) => {
                  const isHighlighted = pendingNavHref ? pendingNavHref === item.href : item.active;
                  return (
                    <IntentLink
                      key={item.href}
                      href={item.href}
                      prefetch
                      showPendingBar
                      onClick={() => markNavPending(item.href)}
                      title={item.label}
                      aria-label={item.label}
                      aria-current={item.active ? "page" : undefined}
                      className={`relative flex min-h-11 flex-col items-center justify-center gap-1 border-b border-line px-1 py-3 transition-colors active:bg-surface-elevated active:text-ink ${
                        isHighlighted
                          ? "bg-surface font-semibold text-ink"
                          : "text-ink-muted hover:bg-surface hover:text-ink"
                      }`}
                    >
                      {isHighlighted ? (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-0 left-0 w-[3px] bg-acid"
                        />
                      ) : null}
                      <span className="relative">
                        {item.icon}
                        {item.dot ? (
                          <>
                            <span
                              aria-hidden="true"
                              className="absolute -top-0.5 -right-1.5 h-[6px] w-[6px] bg-acid"
                            />
                            <span className="sr-only"> ({incomingRequestsCount})</span>
                          </>
                        ) : null}
                      </span>
                      <span className="kue-shell-rail-label max-w-full truncate font-mono text-[0.55rem] uppercase leading-none tracking-[0.04em]">
                        {item.label}
                      </span>
                    </IntentLink>
                  );
                })}
              </nav>
            </div>

            <div className="flex flex-col border-t border-line">
              <IntentLink
                href="/notifications"
                showPendingBar
                title={dict.nav.notifications}
                aria-label={dict.nav.notifications}
                aria-current={isNotifications ? "page" : undefined}
                className={`relative flex min-h-11 flex-col items-center justify-center gap-1 border-b border-line px-1 py-2.5 transition-colors ${
                  isNotifications
                    ? "bg-surface font-semibold text-ink"
                    : "text-ink-muted hover:bg-surface hover:text-ink"
                }`}
              >
                {isNotifications ? (
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-acid" />
                ) : null}
                <span className="relative">
                  <BellIcon />
                  {hasUnread ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-1.5 h-[6px] w-[6px] bg-acid"
                      />
                      <span className="sr-only"> ({unreadNotificationsCount})</span>
                    </>
                  ) : null}
                </span>
                <span className="kue-shell-rail-label max-w-full truncate font-mono text-[0.55rem] uppercase leading-none tracking-[0.04em]">
                  {dict.nav.notificationsShort}
                </span>
              </IntentLink>

              {currentUser.role === "ADMIN" ? (
                <IntentLink
                  href="/admin"
                  showPendingBar
                  title={dict.nav.admin}
                  aria-label={dict.nav.admin}
                  aria-current={isAdmin ? "page" : undefined}
                  className={`relative flex min-h-11 flex-col items-center justify-center gap-1 border-b border-line px-1 py-2.5 transition-colors ${
                    isAdmin
                      ? "bg-surface font-semibold text-ink"
                      : "text-ink-muted hover:bg-surface hover:text-ink"
                  }`}
                >
                  {isAdmin ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-[3px] bg-acid"
                    />
                  ) : null}
                  <span className="relative">
                    <AdminIcon />
                    {hasOpenFeedback ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="absolute -top-0.5 -right-1.5 h-[6px] w-[6px] bg-acid"
                        />
                        <span className="sr-only"> ({openFeedbackCount})</span>
                      </>
                    ) : null}
                  </span>
                  <span className="kue-shell-rail-label max-w-full truncate font-mono text-[0.55rem] uppercase leading-none tracking-[0.04em]">
                    {dict.nav.admin}
                  </span>
                </IntentLink>
              ) : null}

              <IntentLink
                href="/settings"
                showPendingBar
                title={dict.nav.settings}
                aria-label={dict.nav.settings}
                aria-current={isSettings ? "page" : undefined}
                className={`relative flex min-h-11 flex-col items-center justify-center gap-1 px-1 py-2.5 transition-colors ${
                  isSettings
                    ? "bg-surface font-semibold text-ink"
                    : "text-ink-muted hover:bg-surface hover:text-ink"
                }`}
              >
                {isSettings ? (
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-acid" />
                ) : null}
                <SettingsIcon />
                <span className="kue-shell-rail-label max-w-full truncate font-mono text-[0.55rem] uppercase leading-none tracking-[0.04em]">
                  {dict.nav.settings}
                </span>
              </IntentLink>
            </div>
          </aside>

          {/* TIER 3–5 (Tablet H / Desktop / Wide): Full Left Sidebar (228px) */}
          <aside
            aria-label={dict.nav.mainAria}
            className="kue-shell-sidebar sticky top-0 h-dvh shrink-0 flex-col justify-between border-r border-line bg-bg"
          >
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <IntentLink
                href="/"
                aria-label={dict.nav.logoAria}
                className="relative flex h-14 shrink-0 items-center border-b border-line px-5 font-display text-[1.45rem] font-extrabold uppercase leading-none tracking-[-0.04em] transition-colors hover:bg-acid hover:text-acid-ink"
              >
                KUE
              </IntentLink>

              <nav className="flex flex-col border-b border-line">
                {[
                  { href: "/", label: dict.nav.home, active: isHome, icon: <HomeIcon /> },
                  {
                    href: "/festivals",
                    label: dict.nav.festivals,
                    active: isFestivalsRoot,
                    icon: <FestivalsIcon />,
                  },
                  {
                    href: "/search",
                    label: dict.nav.search,
                    active: isSearch,
                    icon: <SearchIcon />,
                  },
                  {
                    href: "/social",
                    label: dict.nav.social,
                    active: isSocial,
                    icon: <SocialIcon />,
                    dot: hasIncomingRequests,
                  },
                ].map((item) => (
                  <IntentLink
                    key={item.href}
                    href={item.href}
                    showPendingBar
                    aria-current={item.active ? "page" : undefined}
                    className={`relative flex h-11 items-center justify-between border-b border-line px-5 font-mono text-[0.76rem] uppercase tracking-[0.08em] transition-colors last:border-b-0 ${
                      item.active
                        ? "bg-surface font-semibold text-ink"
                        : "text-ink-muted hover:bg-surface hover:text-ink"
                    }`}
                  >
                    {item.active ? (
                      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-acid" />
                    ) : null}
                    <span className="flex items-center gap-3">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.dot ? (
                      <>
                        <span aria-hidden="true" className="h-2 w-2 shrink-0 bg-acid" />
                        <span className="sr-only"> ({incomingRequestsCount})</span>
                      </>
                    ) : null}
                  </IntentLink>
                ))}
              </nav>

              {upcomingFestivals.length > 0 ? (
                <div className="flex flex-col">
                  <div className="border-b border-line bg-surface px-5 py-2.5 font-mono text-[0.64rem] uppercase tracking-[0.1em] text-ink-muted">
                    {dict.nav.upcomingFestivals}
                  </div>
                  {upcomingFestivals.map((fest) => {
                    const targetHref = festivalHomePath({
                      brandSlug: fest.brandSlug,
                      year: fest.year,
                    });
                    const isActiveHere =
                      pathname === targetHref || pathname.startsWith(`${targetHref}/`);
                    return (
                      <IntentLink
                        key={fest.id}
                        href={targetHref}
                        showPendingBar
                        aria-current={isActiveHere ? "page" : undefined}
                        className={`relative border-b border-line px-5 py-3 transition-colors hover:bg-surface ${
                          isActiveHere ? "bg-surface" : ""
                        }`}
                      >
                        {isActiveHere ? (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 w-1 bg-acid"
                          />
                        ) : null}
                        <div className="truncate font-display text-[0.88rem] font-extrabold uppercase leading-tight tracking-[-0.02em] text-ink">
                          {fest.name} {fest.year}
                        </div>
                        <div className="mt-0.5 truncate font-serif text-[0.82rem] italic text-ink-muted">
                          {fest.location ? `${fest.location} · ` : ""}
                          <span className="font-mono text-[0.64rem] not-italic uppercase">
                            {fest.datesLabel}
                          </span>
                        </div>
                      </IntentLink>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-col border-t border-line">
              {showSyncStatus ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-5 py-2.5 font-mono text-[0.66rem] uppercase tracking-[0.06em]">
                  {isSyncingNow ? (
                    <span className="text-ink">
                      {dict.nav.syncStatus(syncStats.done, syncStats.total)}
                    </span>
                  ) : null}
                  {isAdminUser && syncStats.failed > 0 ? (
                    <button
                      type="button"
                      disabled={retryingSync}
                      title={dict.nav.retrySyncTitle}
                      onClick={() => void handleRetrySync("failed")}
                      className="cursor-pointer border border-line bg-bg px-2 py-0.5 text-[0.62rem] text-ink transition-colors hover:border-acid hover:bg-acid hover:text-acid-ink disabled:opacity-50"
                    >
                      {retryingSync ? dict.nav.retryingSync : dict.nav.retrySync(syncStats.failed)}
                    </button>
                  ) : null}
                  {isAdminUser &&
                  !isSyncingNow &&
                  syncStats.failed === 0 &&
                  syncStats.missingPhotos > 0 ? (
                    <button
                      type="button"
                      disabled={retryingSync}
                      title={dict.nav.backfillPhotosTitle}
                      onClick={() => void handleRetrySync("missing-photos")}
                      className="cursor-pointer border border-line bg-bg px-2 py-0.5 text-[0.62rem] text-ink transition-colors hover:border-acid hover:bg-acid hover:text-acid-ink disabled:opacity-50"
                    >
                      {retryingSync
                        ? dict.nav.backfillingPhotos
                        : dict.nav.backfillPhotos(syncStats.missingPhotos)}
                    </button>
                  ) : null}
                </div>
              ) : null}

              <IntentLink
                href="/notifications"
                showPendingBar
                aria-current={isNotifications ? "page" : undefined}
                className={`relative flex h-11 items-center justify-between border-b border-line px-5 font-mono text-[0.76rem] uppercase tracking-[0.08em] transition-colors ${
                  isNotifications
                    ? "bg-surface font-semibold text-ink"
                    : "text-ink-muted hover:bg-surface hover:text-ink"
                }`}
              >
                {isNotifications ? (
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-acid" />
                ) : null}
                <span className="flex items-center gap-3">
                  <BellIcon />
                  <span>{dict.nav.notifications}</span>
                </span>
                {hasUnread ? (
                  <span className="bg-acid px-1.5 py-0.5 font-mono text-[0.64rem] font-semibold leading-none text-acid-ink">
                    {unreadNotificationsCount}
                  </span>
                ) : null}
              </IntentLink>

              {currentUser.role === "ADMIN" ? (
                <IntentLink
                  href="/admin"
                  showPendingBar
                  aria-current={isAdmin ? "page" : undefined}
                  className={`relative flex h-11 items-center justify-between border-b border-line px-5 font-mono text-[0.76rem] uppercase tracking-[0.08em] transition-colors ${
                    isAdmin
                      ? "bg-surface font-semibold text-ink"
                      : "text-ink-muted hover:bg-surface hover:text-ink"
                  }`}
                >
                  {isAdmin ? (
                    <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-acid" />
                  ) : null}
                  <span className="flex items-center gap-3">
                    <AdminIcon />
                    <span>{dict.nav.admin}</span>
                  </span>
                  {hasOpenFeedback ? (
                    <span className="bg-acid px-1.5 py-0.5 font-mono text-[0.64rem] font-semibold leading-none text-acid-ink">
                      {openFeedbackCount}
                    </span>
                  ) : null}
                </IntentLink>
              ) : null}

              <IntentLink
                href="/settings"
                showPendingBar
                aria-current={isSettings ? "page" : undefined}
                className={`relative flex h-12 items-center gap-3 px-5 font-mono text-[0.76rem] uppercase tracking-[0.08em] transition-colors ${
                  isSettings
                    ? "bg-surface font-semibold text-ink"
                    : "text-ink-muted hover:bg-surface hover:text-ink"
                }`}
              >
                {isSettings ? (
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-acid" />
                ) : null}
                <SettingsIcon />
                <span>{dict.nav.settings}</span>
              </IntentLink>
            </div>
          </aside>

          {/* Main Viewport Content */}
          <div className="kue-shell-content flex min-h-dvh min-w-0 flex-1 flex-col">
            <PullToRefresh enabled={supportsPullToRefresh(pathname)}>{children}</PullToRefresh>
          </div>
        </div>
      </div>

      {/* TIER 1 (Phone V): 5-column BottomNav kept outside overflow-x-clip to preserve viewport fixed anchoring on mobile scroll */}
      <nav
        aria-label={dict.nav.bottomAria}
        className="kue-bottom-nav kue-shell-bottom-nav fixed z-50 grid-cols-5 border-t border-line-strong bg-bg"
      >
        {[
          { href: "/", label: dict.nav.home, active: isHome, icon: <HomeIcon /> },
          {
            href: "/festivals",
            label: dict.nav.festivals,
            active: isFestivalsRoot || isInsideFestival,
            icon: <FestivalsIcon />,
          },
          { href: "/search", label: dict.nav.search, active: isSearch, icon: <SearchIcon /> },
          {
            href: "/social",
            label: dict.nav.social,
            active: isSocial,
            icon: <SocialIcon />,
            dot: hasIncomingRequests,
            dotCount: incomingRequestsCount,
          },
          {
            href: "/settings",
            label: dict.nav.settings,
            active: isSettings || isAdmin,
            icon: <SettingsIcon />,
            dot: hasOpenFeedback,
            dotCount: openFeedbackCount,
          },
        ].map((item, idx) => {
          const isPending = pendingNavHref === item.href;
          const isHighlighted = pendingNavHref ? isPending : item.active;
          return (
            <IntentLink
              key={item.href}
              href={item.href}
              prefetch
              onClick={() => markNavPending(item.href)}
              aria-current={item.active ? "page" : undefined}
              className={`relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 transition-colors active:bg-surface-elevated active:text-ink ${
                idx < 4 ? "border-r border-line" : ""
              } ${
                isHighlighted
                  ? "bg-surface font-semibold text-ink"
                  : "text-ink-muted hover:bg-surface hover:text-ink"
              }`}
            >
              {isPending ? (
                <span aria-hidden="true" className="kue-link-pending-bar-top" />
              ) : isHighlighted ? (
                <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px] bg-acid" />
              ) : null}
              <span className="relative">
                {item.icon}
                {item.dot ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-1.5 h-[6px] w-[6px] bg-acid"
                    />
                    <span className="sr-only"> ({item.dotCount})</span>
                  </>
                ) : null}
              </span>
              <span className="max-w-full truncate font-mono text-[0.58rem] uppercase leading-none tracking-[0.04em]">
                {item.label}
              </span>
            </IntentLink>
          );
        })}
      </nav>
    </MobileScrollHeaderProvider>
  );
}
