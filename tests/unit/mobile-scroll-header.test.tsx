// @vitest-environment jsdom

import { act, render } from "@testing-library/react";
import { type ReactNode, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MobileScrollHeaderProvider,
  MobileScrollHeaderTitle,
  PageHeading,
  useMobileScrollHeading,
} from "@/components/ui/MobileScrollHeader";

interface MockObserverInstance {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit | undefined;
  observed: Set<Element>;
  observe: (target: Element) => void;
  unobserve: (target: Element) => void;
  disconnect: () => void;
  trigger: (entry: { isIntersecting: boolean; bottom: number; target?: Element }) => void;
}

const observerInstances: MockObserverInstance[] = [];

class MockIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin: string;
  readonly thresholds: ReadonlyArray<number> = [0];
  readonly observed = new Set<Element>();
  readonly callback: IntersectionObserverCallback;
  readonly options: IntersectionObserverInit | undefined;

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.callback = callback;
    this.options = options;
    this.rootMargin = options?.rootMargin ?? "0px";
    observerInstances.push(this);
  }

  observe = (target: Element) => {
    this.observed.add(target);
  };

  unobserve = (target: Element) => {
    this.observed.delete(target);
  };

  disconnect = () => {
    this.observed.clear();
  };

  takeRecords = (): IntersectionObserverEntry[] => [];

  trigger = ({
    isIntersecting,
    bottom,
    target,
  }: {
    isIntersecting: boolean;
    bottom: number;
    target?: Element;
  }) => {
    const resolvedTarget = target ?? Array.from(this.observed)[0];
    if (!resolvedTarget) {
      return;
    }
    const rect = {
      x: 0,
      y: bottom - 32,
      top: bottom - 32,
      bottom,
      left: 0,
      right: 320,
      width: 320,
      height: 32,
      toJSON: () => ({}),
    } as DOMRectReadOnly;

    this.callback(
      [
        {
          boundingClientRect: rect,
          intersectionRatio: isIntersecting ? 1 : 0,
          intersectionRect: rect,
          isIntersecting,
          rootBounds: null,
          target: resolvedTarget,
          time: Date.now(),
        },
      ],
      this,
    );
  };
}

let resizeCallbacks: ResizeObserverCallback[] = [];

class MockResizeObserver implements ResizeObserver {
  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    resizeCallbacks.push(callback);
  }

  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn(() => {
    resizeCallbacks = resizeCallbacks.filter((cb) => cb !== this.callback);
  });
}

function ShellHarness({
  headerHeight = 48,
  children,
}: {
  headerHeight?: number;
  children: ReactNode;
}) {
  const headerRef = useRef<HTMLElement>(null);

  return (
    <MobileScrollHeaderProvider headerRef={headerRef}>
      <header
        ref={(el) => {
          headerRef.current = el;
          if (el) {
            el.getBoundingClientRect = () =>
              ({
                x: 0,
                y: 0,
                top: 0,
                bottom: headerHeight,
                left: 0,
                right: 390,
                width: 390,
                height: headerHeight,
                toJSON: () => ({}),
              }) as DOMRect;
          }
        }}
      >
        <MobileScrollHeaderTitle />
      </header>
      <main>{children}</main>
    </MobileScrollHeaderProvider>
  );
}

function CustomAnchorPage({ label }: { label: string }) {
  const anchorRef = useMobileScrollHeading<HTMLDivElement>(label);
  return <div ref={anchorRef}>Top strip</div>;
}

describe("MobileScrollHeader", () => {
  const originalIntersectionObserver = globalThis.IntersectionObserver;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    observerInstances.length = 0;
    resizeCallbacks = [];
    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver;
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    globalThis.IntersectionObserver = originalIntersectionObserver;
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it("reveals the page title when PageHeading scrolls past the mobile header and hides it back", () => {
    const { container } = render(
      <ShellHarness>
        <PageHeading>Festivales</PageHeading>
      </ShellHarness>,
    );

    const slot = container.querySelector<HTMLElement>("[data-mobile-scroll-title]");
    expect(slot).not.toBeNull();
    expect(slot?.textContent).toBe("Festivales");
    expect(slot?.dataset.visible).toBe("false");

    const observer = observerInstances.at(-1);
    expect(observer?.options?.rootMargin).toBe("-48px 0px 0px 0px");

    act(() => {
      observer?.trigger({ isIntersecting: false, bottom: 20 });
    });
    expect(slot?.dataset.visible).toBe("true");

    act(() => {
      observer?.trigger({ isIntersecting: true, bottom: 80 });
    });
    expect(slot?.dataset.visible).toBe("false");
  });

  it("handles delayed PageHeading mount after a loading skeleton", () => {
    const { container, rerender } = render(
      <ShellHarness>
        <div>Loading skeleton...</div>
      </ShellHarness>,
    );

    const slot = container.querySelector<HTMLElement>("[data-mobile-scroll-title]");
    expect(slot?.textContent).toBe("");
    expect(slot?.dataset.visible).toBe("false");
    expect(observerInstances).toHaveLength(0);

    rerender(
      <ShellHarness>
        <PageHeading>Resurrection Fest 2026</PageHeading>
      </ShellHarness>,
    );

    expect(slot?.textContent).toBe("Resurrection Fest 2026");
    expect(observerInstances).toHaveLength(1);

    act(() => {
      observerInstances[0]?.trigger({ isIntersecting: false, bottom: 10 });
    });
    expect(slot?.dataset.visible).toBe("true");
  });

  it("updates the header title dynamically without recreating the IntersectionObserver", () => {
    const { container, rerender } = render(
      <ShellHarness>
        <PageHeading>Ajustes</PageHeading>
      </ShellHarness>,
    );

    const slot = container.querySelector<HTMLElement>("[data-mobile-scroll-title]");
    expect(observerInstances).toHaveLength(1);
    expect(slot?.textContent).toBe("Ajustes");

    act(() => {
      observerInstances[0]?.trigger({ isIntersecting: false, bottom: 0 });
    });
    expect(slot?.dataset.visible).toBe("true");

    rerender(
      <ShellHarness>
        <PageHeading>Axustes</PageHeading>
      </ShellHarness>,
    );

    expect(slot?.textContent).toBe("Axustes");
    expect(slot?.dataset.visible).toBe("true");
    expect(observerInstances).toHaveLength(1);
  });

  it("supports custom scroll anchors with explicit titles via useMobileScrollHeading", () => {
    const { container } = render(
      <ShellHarness>
        <CustomAnchorPage label="Inicio" />
      </ShellHarness>,
    );

    const slot = container.querySelector<HTMLElement>("[data-mobile-scroll-title]");
    expect(slot?.textContent).toBe("Inicio");

    act(() => {
      observerInstances.at(-1)?.trigger({ isIntersecting: false, bottom: 44 });
    });
    expect(slot?.dataset.visible).toBe("true");
  });

  it("clears the title when the page heading unmounts", () => {
    const { container, rerender } = render(
      <ShellHarness>
        <PageHeading>Buscar</PageHeading>
      </ShellHarness>,
    );

    const slot = container.querySelector<HTMLElement>("[data-mobile-scroll-title]");
    act(() => {
      observerInstances.at(-1)?.trigger({ isIntersecting: false, bottom: 0 });
    });
    expect(slot?.dataset.visible).toBe("true");

    rerender(<ShellHarness>{null}</ShellHarness>);
    expect(slot?.textContent).toBe("");
    expect(slot?.dataset.visible).toBe("false");
  });

  it("falls back to 48px when the header is hidden (height 0) and reacts to ResizeObserver", () => {
    const { rerender } = render(
      <ShellHarness headerHeight={0}>
        <PageHeading>Social</PageHeading>
      </ShellHarness>,
    );

    expect(observerInstances.at(-1)?.options?.rootMargin).toBe("-48px 0px 0px 0px");

    rerender(
      <ShellHarness headerHeight={64}>
        <PageHeading>Social</PageHeading>
      </ShellHarness>,
    );

    act(() => {
      for (const cb of resizeCallbacks) {
        cb([], {} as ResizeObserver);
      }
    });

    expect(observerInstances.at(-1)?.options?.rootMargin).toBe("-64px 0px 0px 0px");
  });

  it("renders PageHeading safely outside MobileScrollHeaderProvider", () => {
    const { getByRole } = render(<PageHeading>Standalone</PageHeading>);
    expect(getByRole("heading", { level: 1, name: "Standalone" })).toBeInTheDocument();
  });
});
