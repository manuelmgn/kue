// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { FilterBar } from "@/components/features/FilterBar";
import { I18nProvider } from "@/i18n/context";

function renderFilterBar(overrides: Partial<Parameters<typeof FilterBar>[0]> = {}) {
  const props = {
    searchInputRef: createRef<HTMLInputElement>(),
    query: "",
    status: "ALL" as const,
    rating: "ALL" as const,
    view: "grid" as const,
    onQueryChange: vi.fn(),
    onStatusChange: vi.fn(),
    onRatingChange: vi.fn(),
    onViewChange: vi.fn(),
    ...overrides,
  };
  const result = render(
    <I18nProvider initialLocale="es-ES">
      <FilterBar {...props} />
    </I18nProvider>,
  );
  return { props, ...result };
}

function renderFilterBarWithWrapper(children: ReactNode) {
  return render(<I18nProvider initialLocale="es-ES">{children}</I18nProvider>);
}

describe("FilterBar", () => {
  it("calls onQueryChange when typing in the search input", () => {
    const { props } = renderFilterBar();

    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "radiohead" } });
    expect(props.onQueryChange).toHaveBeenCalledWith("radiohead");
  });

  it("calls onStatusChange when a status option is selected", () => {
    const { props } = renderFilterBar();

    const statusSelect = screen.getByLabelText("Filtrar por estado");
    fireEvent.change(statusSelect, { target: { value: "PENDING" } });
    expect(props.onStatusChange).toHaveBeenCalledWith("PENDING");
  });

  it("calls onRatingChange when a rating option is selected", () => {
    const { props } = renderFilterBar();

    const ratingSelect = screen.getByLabelText("Filtrar por nota");
    fireEvent.change(ratingSelect, { target: { value: "MUST" } });
    expect(props.onRatingChange).toHaveBeenCalledWith("MUST");
  });

  it("renders mobile and desktop view toggles with coherent aria-pressed state", () => {
    renderFilterBar({ view: "index" });

    const gridButtons = screen.getAllByRole("button", { name: /grid/i });
    const indexButtons = screen.getAllByRole("button", { name: /[íi]ndice|index/i });
    expect(gridButtons.length).toBeGreaterThanOrEqual(2);
    expect(indexButtons.length).toBeGreaterThanOrEqual(2);
    for (const button of gridButtons) {
      expect(button).toHaveAttribute("aria-pressed", "false");
    }
    for (const button of indexButtons) {
      expect(button).toHaveAttribute("aria-pressed", "true");
    }
  });

  it("calls onViewChange from both toggle pairs", () => {
    const { props } = renderFilterBar({ view: "grid" });

    const indexButtons = screen.getAllByRole("button", { name: /[íi]ndice|index/i });
    for (const button of indexButtons) {
      fireEvent.click(button);
    }
    expect(props.onViewChange).toHaveBeenCalledTimes(indexButtons.length);
    expect(props.onViewChange).toHaveBeenCalledWith("index");
  });

  it("binds the search input to the provided ref", () => {
    const searchInputRef = createRef<HTMLInputElement>();
    renderFilterBarWithWrapper(
      <FilterBar
        searchInputRef={searchInputRef}
        query=""
        status="ALL"
        rating="ALL"
        view="grid"
        onQueryChange={vi.fn()}
        onStatusChange={vi.fn()}
        onRatingChange={vi.fn()}
        onViewChange={vi.fn()}
      />,
    );

    expect(searchInputRef.current).not.toBeNull();
    expect(searchInputRef.current?.type).toBe("search");
  });
});
