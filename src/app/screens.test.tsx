import { fireEvent, render, screen } from "@testing-library/react";
import { router, Tabs } from "expo-router";
import { describe, expect, it, vi } from "vitest";
import { renderWithTheme, testUser } from "../__tests__/render";
import HomeScreen from "./(tabs)/index";
import AppLayout from "./(tabs)/_layout";
import ProfileScreen from "./(tabs)/profile";
import RootLayout, { NotificationListener } from "./_layout";
import * as Notifications from "expo-notifications";

let auth: { user: unknown; isLoading: boolean; logout?: () => void } = { user: null, isLoading: false };
vi.mock("../context/AuthContext", () => ({
  useAuth: () => auth,
  AuthProvider: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));
vi.mock("../components/LoginView", () => ({ default: () => <div>vue-connexion</div> }));
vi.mock("../components/DeliveryHomeView", () => ({ default: () => <div>vue-accueil-livreur</div> }));
vi.mock("../components/UserProfileView", () => ({
  default: ({ onLogout }: { onLogout: () => void }) => <button onClick={onLogout}>vue-profil</button>,
}));

describe("écran d'accueil", () => {
  it("montre un indicateur pendant le chargement de la session", () => {
    auth = { user: null, isLoading: true };
    renderWithTheme(<HomeScreen />);
    expect(screen.getByRole("progressbar")).toBeTruthy();
  });

  it("montre la connexion sans utilisateur", () => {
    auth = { user: null, isLoading: false };
    renderWithTheme(<HomeScreen />);
    expect(screen.getByText("vue-connexion")).toBeTruthy();
  });

  it("montre les courses pour un livreur connecté", () => {
    auth = { user: testUser, isLoading: false };
    renderWithTheme(<HomeScreen />);
    expect(screen.getByText("vue-accueil-livreur")).toBeTruthy();
  });
});

describe("écran de profil", () => {
  it("montre un indicateur pendant le chargement", () => {
    auth = { user: null, isLoading: true };
    renderWithTheme(<ProfileScreen />);
    expect(screen.getByRole("progressbar")).toBeTruthy();
  });

  it("redirige vers l'accueil sans utilisateur", () => {
    auth = { user: null, isLoading: false };
    renderWithTheme(<ProfileScreen />);
    expect(screen.getByTestId("redirect").textContent).toBe("/");
  });

  it("affiche le profil et branche la déconnexion", () => {
    const logout = vi.fn();
    auth = { user: testUser, isLoading: false, logout };
    renderWithTheme(<ProfileScreen />);
    fireEvent.click(screen.getByText("vue-profil"));
    expect(logout).toHaveBeenCalledOnce();
  });
});

describe("mises en page", () => {
  it("la mise en page des onglets se rend", () => {
    auth = { user: testUser, isLoading: false };
    const { container } = renderWithTheme(<AppLayout />);
    expect(container).toBeTruthy();
    expect(Tabs).toBeDefined();
  });

  it("la racine monte les fournisseurs et la pile", () => {
    const { container } = render(<RootLayout />);
    expect(container.firstChild).not.toBeNull();
  });
});

describe("NotificationListener", () => {
  it("redirige selon l'écran demandé par la notification et se désabonne", () => {
    const removeA = vi.fn();
    const removeB = vi.fn();
    vi.mocked(Notifications.addNotificationReceivedListener).mockReturnValue({ remove: removeA } as never);
    let onResponse: (r: unknown) => void = () => undefined;
    vi.mocked(Notifications.addNotificationResponseReceivedListener).mockImplementation(((cb: (r: unknown) => void) => {
      onResponse = cb;
      return { remove: removeB };
    }) as never);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    const { unmount } = render(<NotificationListener />);
    const received = vi.mocked(Notifications.addNotificationReceivedListener).mock.calls[0][0];
    received({ request: { content: { title: "x" } } } as never);
    expect(log).toHaveBeenCalled();

    const response = (screen: string) => ({ notification: { request: { content: { data: { screen } } } } });
    onResponse(response("delivery"));
    expect(router.push).toHaveBeenCalledWith("/delivery");
    onResponse(response("delivery-home"));
    expect(router.push).toHaveBeenLastCalledWith("/");
    onResponse(response("autre"));
    expect(router.push).toHaveBeenCalledTimes(2);

    unmount();
    expect(removeA).toHaveBeenCalled();
    expect(removeB).toHaveBeenCalled();
  });
});
