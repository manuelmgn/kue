"use client";

import {
  type ComponentPropsWithRef,
  createContext,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

const DEFAULT_MOBILE_HEADER_HEIGHT = 48;

interface MobileScrollHeaderContextValue {
  title: string;
  visible: boolean;
  registerHeading: (element: HTMLElement, title: string) => void;
  unregisterHeading: (element: HTMLElement) => void;
}

const MobileScrollHeaderContext = createContext<MobileScrollHeaderContextValue | null>(null);

function measureHeaderHeight(header: HTMLElement | null): number {
  if (!header) {
    return DEFAULT_MOBILE_HEADER_HEIGHT;
  }
  const measured = Math.round(header.getBoundingClientRect().height);
  return measured > 0 ? measured : DEFAULT_MOBILE_HEADER_HEIGHT;
}

function resolveHeadingTitle(element: HTMLElement, explicitTitle?: string): string {
  const override = explicitTitle?.trim();
  if (override) {
    return override;
  }
  return element.textContent?.trim() ?? "";
}

interface MobileScrollHeaderProviderProps {
  headerRef: RefObject<HTMLElement | null>;
  children: ReactNode;
}

interface RegisteredHeading {
  element: HTMLElement;
  title: string;
}

/**
 * Coordinates the sticky mobile top bar title with whichever page heading is
 * currently mounted. Using registration via context instead of a one-shot
 * `document.querySelector` on pathname changes ensures compatibility with
 * Suspense/loading boundaries, dynamic/localized titles, and viewport resizes.
 */
export function MobileScrollHeaderProvider({
  headerRef,
  children,
}: MobileScrollHeaderProviderProps) {
  const [heading, setHeading] = useState<RegisteredHeading | null>(null);
  const [visible, setVisible] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(DEFAULT_MOBILE_HEADER_HEIGHT);
  const headingElement = heading?.element ?? null;
  const title = heading?.title ?? "";

  useEffect(() => {
    const header = headerRef.current;
    if (!header) {
      return;
    }

    const updateHeight = () => {
      const next = measureHeaderHeight(header);
      setHeaderHeight((prev) => (prev === next ? prev : next));
    };

    updateHeight();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const resizeObserver = new ResizeObserver(updateHeight);
    resizeObserver.observe(header);
    return () => resizeObserver.disconnect();
  }, [headerRef]);

  useEffect(() => {
    setVisible(false);

    if (!headingElement || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) {
          return;
        }
        const scrolledPast =
          !entry.isIntersecting && entry.boundingClientRect.bottom <= headerHeight + 2;
        setVisible(scrolledPast);
      },
      {
        rootMargin: `-${headerHeight}px 0px 0px 0px`,
        threshold: 0,
      },
    );

    observer.observe(headingElement);
    return () => observer.disconnect();
  }, [headingElement, headerHeight]);

  const registerHeading = useCallback((element: HTMLElement, nextTitle: string) => {
    setHeading((prev) => {
      if (prev && prev.element === element && prev.title === nextTitle) {
        return prev;
      }
      return { element, title: nextTitle };
    });
  }, []);

  const unregisterHeading = useCallback((element: HTMLElement) => {
    setHeading((prev) => (prev?.element === element ? null : prev));
  }, []);

  const contextValue = useMemo<MobileScrollHeaderContextValue>(
    () => ({
      title,
      visible,
      registerHeading,
      unregisterHeading,
    }),
    [title, visible, registerHeading, unregisterHeading],
  );

  return (
    <MobileScrollHeaderContext.Provider value={contextValue}>
      {children}
    </MobileScrollHeaderContext.Provider>
  );
}

/**
 * Reads the current sticky mobile header title and visibility state.
 */
export function useMobileScrollHeader(): { title: string; visible: boolean } {
  const context = useContext(MobileScrollHeaderContext);
  if (!context) {
    return { title: "", visible: false };
  }
  return { title: context.title, visible: context.visible };
}

/**
 * Registers any DOM element as the scroll-observed page heading for the
 * unified mobile top bar. Safe to call outside `MobileScrollHeaderProvider`.
 */
export function useMobileScrollHeading<T extends HTMLElement = HTMLHeadingElement>(
  explicitTitle?: string,
): (node: T | null) => void {
  const context = useContext(MobileScrollHeaderContext);
  const [node, setNode] = useState<T | null>(null);

  useEffect(() => {
    if (!context || !node) {
      return;
    }
    const resolvedTitle = resolveHeadingTitle(node, explicitTitle);
    context.registerHeading(node, resolvedTitle);
  });

  useEffect(() => {
    if (!context || !node) {
      return;
    }
    return () => {
      context.unregisterHeading(node);
    };
  }, [context, node]);

  return setNode;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (typeof ref === "function") {
    ref(value);
  } else if (ref && typeof ref === "object") {
    ref.current = value;
  }
}

export interface PageHeadingProps extends ComponentPropsWithRef<"h1"> {
  /** Optional override for the title shown in the sticky mobile header on scroll. */
  scrollTitle?: string;
}

/**
 * Unified primary page heading (`<h1>`) that automatically syncs with the
 * sticky mobile top bar when scrolled out of view.
 */
export function PageHeading({ scrollTitle, ref, children, ...props }: PageHeadingProps) {
  const headingRef = useMobileScrollHeading<HTMLHeadingElement>(scrollTitle);
  const mergedRef = useCallback(
    (node: HTMLHeadingElement | null) => {
      headingRef(node);
      assignRef(ref, node);
    },
    [headingRef, ref],
  );

  return (
    <h1 ref={mergedRef} data-page-heading {...props}>
      {children}
    </h1>
  );
}

/**
 * Renders the animated title slot inside the sticky mobile top bar.
 */
export function MobileScrollHeaderTitle() {
  const { title, visible } = useMobileScrollHeader();
  const isVisible = visible && Boolean(title);

  return (
    <div
      aria-hidden="true"
      data-mobile-scroll-title
      data-visible={isVisible ? "true" : "false"}
      className={`flex min-w-0 flex-1 items-center overflow-hidden px-3 transition-all duration-200 motion-reduce:transition-none ${
        isVisible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-1 opacity-0"
      }`}
    >
      <span className="truncate font-display text-[0.9rem] font-extrabold uppercase leading-none tracking-[-0.02em] text-ink">
        {title}
      </span>
    </div>
  );
}
