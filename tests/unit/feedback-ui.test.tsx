// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminFeedbackPanel } from "@/components/features/AdminFeedbackPanel";
import { FeedbackSettings } from "@/components/features/FeedbackSettings";
import { NotificationsList } from "@/components/features/NotificationsList";
import { SettingsView } from "@/components/features/SettingsView";
import type { AdminFeedbackListDTO, NotificationItemDTO } from "@/components/features/types";
import { I18nProvider } from "@/i18n/context";

const mockRefresh = vi.fn();
const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: mockPush }),
}));

const mockSubmitFeedbackAction = vi.fn();
vi.mock("@/actions/settings-actions", () => ({
  submitFeedbackAction: (...args: unknown[]) => mockSubmitFeedbackAction(...args),
  setLocaleAction: vi.fn(),
  updateMusicServicesAction: vi.fn(),
}));

const mockAdminListFeedbackAction = vi.fn();
const mockAdminUpdateFeedbackAction = vi.fn();
const mockAdminDeleteFeedbackAction = vi.fn();
vi.mock("@/actions/admin-actions", () => ({
  adminListFeedbackAction: (...args: unknown[]) => mockAdminListFeedbackAction(...args),
  adminUpdateFeedbackAction: (...args: unknown[]) => mockAdminUpdateFeedbackAction(...args),
  adminDeleteFeedbackAction: (...args: unknown[]) => mockAdminDeleteFeedbackAction(...args),
}));

vi.mock("@/components/features/MusicServicesSettings", () => ({
  MusicServicesSettings: () => <div data-testid="music-services-stub" />,
}));
vi.mock("@/components/features/PwaInstallSettings", () => ({
  PwaInstallSettings: () => <div data-testid="pwa-install-stub" />,
}));
vi.mock("@/components/features/PwaDiagnosticsSettings", () => ({
  PwaDiagnosticsSettings: () => <div data-testid="pwa-diag-stub" />,
}));

describe("Feedback UI components", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("submits a bug report from FeedbackSettings and prepends it to the recent list", async () => {
    mockSubmitFeedbackAction.mockResolvedValue({
      ok: true,
      data: {
        id: "fb_1",
        type: "BUG",
        status: "OPEN",
        title: "No guarda filtro",
        message: "Cuando recargo la página se pierde el filtro activo.",
        adminNote: "",
        createdAt: "2026-12-09T09:00:00.000Z",
        updatedAt: "2026-12-09T09:00:00.000Z",
        resolvedAt: null,
      },
    });

    render(
      <I18nProvider initialLocale="es-ES">
        <FeedbackSettings initialItems={[]} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Reportar error/i }));
    fireEvent.change(screen.getByLabelText("Asunto"), {
      target: { value: "No guarda filtro" },
    });
    fireEvent.change(screen.getByLabelText("Descripción"), {
      target: { value: "Cuando recargo la página se pierde el filtro activo." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Enviar al administrador/i }));

    await waitFor(() => {
      expect(mockSubmitFeedbackAction).toHaveBeenCalledWith({
        type: "BUG",
        title: "No guarda filtro",
        message: "Cuando recargo la página se pierde el filtro activo.",
      });
    });

    expect(await screen.findByText("No guarda filtro")).toBeInTheDocument();
    expect(screen.getByText(/El administrador ha recibido el aviso/i)).toBeInTheDocument();
  });

  it("shows FeedbackSettings only for regular USER role and shows pending badge for ADMIN in SettingsView", () => {
    const { rerender } = render(
      <I18nProvider initialLocale="es-ES">
        <SettingsView
          currentUser={{
            id: "u_1",
            username: "normaluser",
            email: "user@example.com",
            role: "USER",
          }}
          initialFeedback={[]}
        />
      </I18nProvider>,
    );

    expect(screen.getByText("Sugerencias y soporte")).toBeInTheDocument();

    rerender(
      <I18nProvider initialLocale="es-ES">
        <SettingsView
          currentUser={{
            id: "a_1",
            username: "adminuser",
            email: "admin@example.com",
            role: "ADMIN",
          }}
          openFeedbackCount={3}
        />
      </I18nProvider>,
    );

    expect(screen.queryByText("Sugerencias y soporte")).not.toBeInTheDocument();
    const adminLink = screen.getByRole("link", { name: /Panel de administración/i });
    expect(adminLink).toHaveAttribute("href", "/admin?tab=feedback");
    expect(adminLink).toHaveTextContent("3");
  });

  it("allows admin to update status and response note in AdminFeedbackPanel", async () => {
    const initialData: AdminFeedbackListDTO = {
      items: [
        {
          id: "fb_42",
          userId: "u_1",
          authorUsername: "festival_fan",
          authorDisplayName: "Festival Fan",
          authorAvatarPath: null,
          type: "SUGGESTION",
          status: "OPEN",
          title: "Modo oscuro automático",
          message: "Seguir el tema del sistema automáticamente.",
          adminNote: "",
          appVersion: "1.4.5",
          deviceLabel: "macOS · Safari",
          resolvedByUsername: null,
          resolvedAt: null,
          createdAt: "2026-12-09T09:00:00.000Z",
          updatedAt: "2026-12-09T09:00:00.000Z",
        },
      ],
      total: 1,
      openCount: 1,
      page: 1,
      pageSize: 25,
    };

    mockAdminUpdateFeedbackAction.mockResolvedValue({
      ok: true,
      data: {
        ...initialData.items[0],
        status: "RESOLVED",
        adminNote: "Ya está disponible en Ajustes.",
        resolvedByUsername: "boss_admin",
        resolvedAt: "2026-12-09T10:00:00.000Z",
      },
    });

    const onOpenCountChange = vi.fn();

    render(
      <I18nProvider initialLocale="es-ES">
        <AdminFeedbackPanel initialData={initialData} onOpenCountChange={onOpenCountChange} />
      </I18nProvider>,
    );

    const listItem = screen.getByRole("listitem");
    fireEvent.click(within(listItem).getByRole("button", { name: "Gestionar" }));
    fireEvent.click(within(listItem).getByRole("button", { name: "Resuelto" }));
    fireEvent.change(within(listItem).getByLabelText("Respuesta del administrador"), {
      target: { value: "Ya está disponible en Ajustes." },
    });
    fireEvent.click(within(listItem).getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => {
      expect(mockAdminUpdateFeedbackAction).toHaveBeenCalledWith({
        feedbackId: "fb_42",
        status: "RESOLVED",
        adminNote: "Ya está disponible en Ajustes.",
      });
    });

    expect(onOpenCountChange).toHaveBeenCalledWith(0);
  });

  it("renders ADMIN_FEEDBACK_RECEIVED notification with direct link to admin feedback tab", () => {
    const items: NotificationItemDTO[] = [
      {
        id: "n_1",
        type: "ADMIN_FEEDBACK_RECEIVED",
        actorId: "u_1",
        editionId: null,
        payload: {
          actorUsername: "festival_fan",
          feedbackId: "fb_99",
          feedbackType: "BUG",
          feedbackTitle: "Fallo en agenda",
        },
        readAt: null,
        createdAt: "2026-12-09T09:15:00.000Z",
        pendingFriendshipId: null,
      },
    ];

    render(
      <I18nProvider initialLocale="es-ES">
        <NotificationsList initialItems={items} initialUnreadCount={1} />
      </I18nProvider>,
    );

    expect(screen.getByText("ERROR")).toBeInTheDocument();
    expect(
      screen.getByText(/@festival_fan reportó un error: «Fallo en agenda»/),
    ).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Abrir buzón/i });
    expect(link).toHaveAttribute("href", "/admin?tab=feedback&feedback=fb_99");
  });
});
