// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PwaInstallSettings } from "@/components/features/PwaInstallSettings";
import { I18nProvider } from "@/i18n/context";

const ORIGINAL_USER_AGENT = navigator.userAgent;

const IOS_SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IOS_CHROME_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1";
const DESKTOP_CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36";

function setUserAgent(value: string) {
  Object.defineProperty(navigator, "userAgent", { configurable: true, value });
}

function renderSettings() {
  render(
    <I18nProvider initialLocale="es-ES">
      <PwaInstallSettings />
    </I18nProvider>,
  );
}

afterEach(() => {
  setUserAgent(ORIGINAL_USER_AGENT);
  Reflect.deleteProperty(navigator as Navigator & { install?: unknown }, "install");
  Reflect.deleteProperty(navigator as Navigator & { clipboard?: unknown }, "clipboard");
});

describe("PwaInstallSettings", () => {
  it("shows the manual guide and a local QR code on desktop", () => {
    setUserAgent(DESKTOP_CHROME_UA);
    renderSettings();

    expect(screen.getByRole("heading", { name: "Aplicación (PWA)" })).toBeInTheDocument();
    expect(screen.getByText("INSTALACIÓN MANUAL")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Ver pasos para" })).toBeInTheDocument();
    expect(screen.getByText("Instalar en el móvil")).toBeInTheDocument();
    expect(screen.getByTitle("Código QR con el enlace a KUE")).toBeInTheDocument();
  });

  it("warns iOS users in non-Safari browsers and copies the install link", async () => {
    setUserAgent(IOS_CHROME_UA);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    renderSettings();

    expect(
      screen.getByText("iPhone / iPad con Chrome, Firefox u otro navegador"),
    ).toBeInTheDocument();
    expect(screen.getByText("iPhone / iPad con Safari")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copiar enlace" }));

    await waitFor(() => {
      expect(
        screen.getByText("Enlace copiado. Ábrelo en tu móvil para instalar KUE."),
      ).toBeInTheDocument();
    });
    expect(writeText).toHaveBeenCalledWith("http://localhost:3000/");
  });

  it("lets users check Android steps from an iPhone", () => {
    setUserAgent(IOS_SAFARI_UA);
    renderSettings();

    const selector = screen.getByRole("combobox", { name: "Ver pasos para" });
    expect(selector).toHaveValue("ios");
    expect(
      screen.queryByText("iPhone / iPad con Chrome, Firefox u otro navegador"),
    ).not.toBeInTheDocument();

    fireEvent.change(selector, { target: { value: "android" } });

    expect(screen.getByText("Android (Chrome, Firefox, Brave…)")).toBeInTheDocument();
    expect(
      screen.getByText("Toca «Instalar aplicación» o «Añadir a pantalla de inicio»."),
    ).toBeInTheDocument();
  });

  it("installs in one tap when the Web Install API is available", async () => {
    setUserAgent(DESKTOP_CHROME_UA);
    const install = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "install", { configurable: true, value: install });

    renderSettings();

    // Desktop users can still scan the QR code for their phone while promptable
    expect(screen.getByText("Instalar en el móvil")).toBeInTheDocument();
    expect(screen.getByTitle("Código QR con el enlace a KUE")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Instalar KUE" }));

    await waitFor(() => {
      expect(install).toHaveBeenCalledTimes(1);
      expect(screen.getByText("KUE se ha instalado correctamente.")).toBeInTheDocument();
    });
    expect(screen.getByText("APP INSTALADA EN ESTE DISPOSITIVO")).toBeInTheDocument();
    // And after installing on desktop, the phone QR remains accessible
    expect(screen.getByText("Instalar en el móvil")).toBeInTheDocument();
  });
});
