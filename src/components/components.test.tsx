import { fireEvent, screen, waitFor } from "@testing-library/react";
import { router } from "expo-router";
import { Alert } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithTheme, testUser } from "../__tests__/render";
import AuthInput from "./AuthInput";
import LoginView from "./LoginView";
import ProfileMenuItem from "./ProfileMenuItem";
import SectionHeader from "./SectionHeader";
import UserProfileView from "./UserProfileView";

const login = vi.fn();
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ login }) }));

beforeEach(() => {
  vi.spyOn(Alert, "alert").mockImplementation(() => undefined);
});

describe("SectionHeader", () => {
  it("affiche le titre sans action par défaut", () => {
    renderWithTheme(<SectionHeader title="Commandes" />);
    expect(screen.getByText("Commandes")).toBeTruthy();
    expect(screen.queryByText("Tout voir")).toBeNull();
  });

  it("déclenche l'action quand elle est fournie", () => {
    const onAction = vi.fn();
    renderWithTheme(<SectionHeader title="Commandes" actionText="Tout voir" onActionPress={onAction} />);
    fireEvent.click(screen.getByText("Tout voir"));
    expect(onAction).toHaveBeenCalledOnce();
  });
});

describe("ProfileMenuItem", () => {
  it("affiche son titre et réagit au clic", () => {
    const onPress = vi.fn();
    renderWithTheme(<ProfileMenuItem iconName="person-outline" title="Infos" onPress={onPress} />);
    fireEvent.click(screen.getByText("Infos"));
    expect(onPress).toHaveBeenCalledOnce();
  });
});

describe("AuthInput", () => {
  it("transmet la saisie", () => {
    const onChangeText = vi.fn();
    renderWithTheme(<AuthInput label="Nom" iconName="person-outline" placeholder="Votre nom" value="" onChangeText={onChangeText} />);
    fireEvent.change(screen.getByPlaceholderText("Votre nom"), { target: { value: "Zoé" } });
    expect(onChangeText).toHaveBeenCalledWith("Zoé");
  });

  it("masque le mot de passe et permet de l'afficher", () => {
    renderWithTheme(<AuthInput label="Mot de passe" iconName="lock-closed-outline" placeholder="pw" isPassword />);
    const input = screen.getByPlaceholderText("pw") as HTMLInputElement;
    expect(input.type).toBe("password");
    fireEvent.click(document.querySelector('[data-icon="eye-outline"]') as Element);
    expect((screen.getByPlaceholderText("pw") as HTMLInputElement).type).toBe("text");
    expect(document.querySelector('[data-icon="eye-off-outline"]')).not.toBeNull();
  });

  it("n'affiche pas de bouton oeil hors mot de passe", () => {
    renderWithTheme(<AuthInput label="Email" iconName="mail-outline" editable={false} />);
    expect(document.querySelector('[data-icon="eye-outline"]')).toBeNull();
  });
});

describe("LoginView", () => {
  beforeEach(() => login.mockReset());

  it("exige l'e-mail et le mot de passe", () => {
    renderWithTheme(<LoginView />);
    fireEvent.click(screen.getByText("Se connecter"));
    expect(Alert.alert).toHaveBeenCalledWith("Champs requis", expect.any(String));
    expect(login).not.toHaveBeenCalled();
  });

  it("envoie les identifiants saisis", async () => {
    renderWithTheme(<LoginView />);
    fireEvent.change(screen.getByPlaceholderText("exemple@email.com"), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "secret" } });
    fireEvent.click(screen.getByText("Se connecter"));
    await waitFor(() => expect(login).toHaveBeenCalledWith({ email: "a@b.fr", password: "secret" }));
  });
});

describe("UserProfileView", () => {
  it("affiche l'identité, les initiales et le rôle", () => {
    renderWithTheme(<UserProfileView user={testUser} onLogout={vi.fn()} />);
    expect(screen.getByText("JD")).toBeTruthy();
    expect(screen.getByText("Jean Dupont")).toBeTruthy();
    expect(screen.getByText("jean@goodfood.fr")).toBeTruthy();
    expect(screen.getByText("0601020304")).toBeTruthy();
    expect(screen.getByText("Livreur")).toBeTruthy();
  });

  it("masque le téléphone absent", () => {
    renderWithTheme(<UserProfileView user={{ ...testUser, phone: undefined }} onLogout={vi.fn()} />);
    expect(screen.queryByText("0601020304")).toBeNull();
  });

  it.each([
    ["Mon véhicule et statut", "/profile/delivery/vehicleStatus"],
    ["Historique des gains", "/profile/delivery/earnings"],
    ["Mes infos personnelles", "/profile/personalInfo"],
    ["Notifications", "/profile/notifications"],
    ["Sécurité & Mot de passe", "/profile/security"],
    ["Préférences", "/profile/preferences"],
  ])("« %s » ouvre %s", (title, path) => {
    renderWithTheme(<UserProfileView user={testUser} onLogout={vi.fn()} />);
    fireEvent.click(screen.getByText(title));
    expect(router.push).toHaveBeenCalledWith(path);
  });

  it("déconnecte au clic", () => {
    const onLogout = vi.fn();
    renderWithTheme(<UserProfileView user={testUser} onLogout={onLogout} />);
    fireEvent.click(screen.getByText("Se déconnecter"));
    expect(onLogout).toHaveBeenCalledOnce();
  });
});
