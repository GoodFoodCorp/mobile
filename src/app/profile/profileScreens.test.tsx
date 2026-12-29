import AsyncStorage from "@react-native-async-storage/async-storage";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { Alert } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithTheme, testUser } from "../../__tests__/render";
import { authService } from "../../services/authService";
import { courierService } from "../../services/courierService";
import { settingsService } from "../../services/settingsService";
import NotificationsScreen from "./notifications";
import PersonalInfoScreen from "./personalInfo";
import PreferencesScreen from "./preferences";
import SecurityScreen from "./security";
import VehicleStatusScreen from "./delivery/vehicleStatus";

const auth = { user: testUser as unknown, updateProfile: vi.fn(), deleteAccount: vi.fn() };
vi.mock("../../context/AuthContext", () => ({ useAuth: () => auth }));

const lastAlert = () => vi.mocked(Alert.alert).mock.calls.at(-1) as [string, string, { text: string; onPress?: () => void }[]?];

beforeEach(async () => {
  await AsyncStorage.clear();
  vi.spyOn(Alert, "alert").mockImplementation(() => undefined);
  auth.user = testUser;
  auth.updateProfile.mockReset();
  auth.deleteAccount.mockReset();
});

const back = () => fireEvent.click(document.querySelector('[data-icon="arrow-back"]') as Element);

describe("PreferencesScreen", () => {
  it("bascule le mode sombre et mémorise le choix", async () => {
    renderWithTheme(<PreferencesScreen />);
    expect(screen.getByText("Mode clair activé")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch"));
    await screen.findByText("Mode sombre activé");
    expect(await AsyncStorage.getItem("@goodfood_theme_mode")).toBe("dark");
  });

  it("revient en arrière", () => {
    renderWithTheme(<PreferencesScreen />);
    back();
    expect(router.back).toHaveBeenCalled();
  });
});

describe("SecurityScreen", () => {
  const fill = (a: string, b: string, c: string) => {
    const inputs = screen.getAllByPlaceholderText("••••••••");
    fireEvent.change(inputs[0], { target: { value: a } });
    fireEvent.change(inputs[1], { target: { value: b } });
    fireEvent.change(inputs[2], { target: { value: c } });
  };
  const submit = () => fireEvent.click(screen.getByText("Mettre à jour le mot de passe"));

  it("exige tous les champs", () => {
    renderWithTheme(<SecurityScreen />);
    submit();
    expect(lastAlert()[1]).toBe("Veuillez remplir tous les champs.");
  });

  it("refuse une confirmation différente", () => {
    const change = vi.spyOn(authService, "changePassword");
    renderWithTheme(<SecurityScreen />);
    fill("old", "new1", "new2");
    submit();
    expect(lastAlert()[1]).toContain("ne correspondent pas");
    expect(change).not.toHaveBeenCalled();
  });

  it("change le mot de passe puis revient en arrière", async () => {
    const change = vi.spyOn(authService, "changePassword").mockResolvedValue();
    renderWithTheme(<SecurityScreen />);
    fill("old", "new", "new");
    submit();
    await waitFor(() => expect(change).toHaveBeenCalledWith("old", "new"));
    await waitFor(() => expect(lastAlert()[0]).toBe("Succès"));
    lastAlert()[2]?.[0].onPress?.();
    expect(router.back).toHaveBeenCalled();
  });

  it("affiche l'erreur du serveur", async () => {
    vi.spyOn(authService, "changePassword").mockRejectedValue(new Error("Mot de passe actuel incorrect"));
    renderWithTheme(<SecurityScreen />);
    fill("old", "new", "new");
    submit();
    await waitFor(() => expect(lastAlert()).toEqual(["Modification impossible", "Mot de passe actuel incorrect"]));
  });

  it("revient en arrière", () => {
    renderWithTheme(<SecurityScreen />);
    back();
    expect(router.back).toHaveBeenCalled();
  });
});

describe("PersonalInfoScreen", () => {
  it("pré-remplit le formulaire et verrouille l'e-mail", () => {
    renderWithTheme(<PersonalInfoScreen />);
    expect((screen.getByPlaceholderText("Jean Dupont") as HTMLInputElement).value).toBe("Jean Dupont");
    expect((screen.getByPlaceholderText("06 12 34 56 78") as HTMLInputElement).value).toBe("0601020304");
    expect((screen.getByPlaceholderText("exemple@email.com") as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByText("JD")).toBeTruthy();
  });

  it("affiche GF sans utilisateur", () => {
    auth.user = null;
    renderWithTheme(<PersonalInfoScreen />);
    expect(screen.getByText("GF")).toBeTruthy();
  });

  it("refuse un nom vide", () => {
    renderWithTheme(<PersonalInfoScreen />);
    fireEvent.change(screen.getByPlaceholderText("Jean Dupont"), { target: { value: "  " } });
    fireEvent.click(screen.getByText("Enregistrer les modifications"));
    expect(lastAlert()).toEqual(["Erreur", "Le nom est obligatoire."]);
    expect(auth.updateProfile).not.toHaveBeenCalled();
  });

  it("enregistre puis revient en arrière", async () => {
    auth.updateProfile.mockResolvedValue(undefined);
    renderWithTheme(<PersonalInfoScreen />);
    fireEvent.change(screen.getByPlaceholderText("06 12 34 56 78"), { target: { value: "0707" } });
    fireEvent.click(screen.getByText("Enregistrer les modifications"));
    await waitFor(() =>
      expect(auth.updateProfile).toHaveBeenCalledWith({ fullName: "Jean Dupont", email: "jean@goodfood.fr", phone: "0707" }),
    );
    await waitFor(() => expect(lastAlert()[0]).toBe("Succès"));
    lastAlert()[2]?.[0].onPress?.();
    expect(router.back).toHaveBeenCalled();
  });

  it("dit pourquoi l'enregistrement a échoué, sans quitter l'écran", async () => {
    auth.updateProfile.mockRejectedValue(new Error("Numéro de téléphone invalide"));
    renderWithTheme(<PersonalInfoScreen />);
    fireEvent.click(screen.getByText("Enregistrer les modifications"));
    await waitFor(() => expect(lastAlert()).toEqual(["Enregistrement impossible", "Numéro de téléphone invalide"]));
    expect(router.back).not.toHaveBeenCalled();
  });

  it("ne propose pas de bouton photo, faute de pouvoir en envoyer une", () => {
    renderWithTheme(<PersonalInfoScreen />);
    expect(document.querySelector('[data-icon="camera"]')).toBeNull();
  });

  it("demande confirmation avant de supprimer le compte", async () => {
    auth.deleteAccount.mockResolvedValue(undefined);
    renderWithTheme(<PersonalInfoScreen />);
    fireEvent.click(screen.getByText("Supprimer mon compte"));
    const buttons = lastAlert()[2] ?? [];
    expect(buttons.map((b) => b.text)).toEqual(["Annuler", "Supprimer"]);
    buttons[1].onPress?.();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/(tabs)/profile"));
    expect(auth.deleteAccount).toHaveBeenCalled();
  });

  it("signale l'échec de la suppression", async () => {
    auth.deleteAccount.mockRejectedValue(new Error("Impossible"));
    renderWithTheme(<PersonalInfoScreen />);
    fireEvent.click(screen.getByText("Supprimer mon compte"));
    lastAlert()[2]?.[1].onPress?.();
    await waitFor(() => expect(lastAlert()).toEqual(["Suppression impossible", "Impossible"]));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("revient en arrière", () => {
    renderWithTheme(<PersonalInfoScreen />);
    back();
    expect(router.back).toHaveBeenCalled();
  });
});

describe("NotificationsScreen", () => {
  const settings = { order_tracking: false, promos: false, newsletter: false };

  it("reprend les réglages du serveur", async () => {
    vi.spyOn(settingsService, "get").mockResolvedValue(settings as never);
    renderWithTheme(<NotificationsScreen />);
    await waitFor(() => expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(false));
  });

  it("reprend les réglages enregistrés localement si le serveur échoue", async () => {
    await AsyncStorage.setItem("@goodfood_notifications_prefs", JSON.stringify({ orderTracking: false, promos: false, newsletter: false }));
    vi.spyOn(settingsService, "get").mockRejectedValue(new Error("hors ligne"));
    renderWithTheme(<NotificationsScreen />);
    await waitFor(() => expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(false));
  });

  it("active le suivi : jeton push, stockage local et synchronisation", async () => {
    vi.spyOn(settingsService, "get").mockResolvedValue(settings as never);
    const update = vi.spyOn(settingsService, "update").mockResolvedValue({} as never);
    renderWithTheme(<NotificationsScreen />);
    await waitFor(() => expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(false));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(update).toHaveBeenCalledWith({ order_tracking: true }));
    expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalled();
    expect(JSON.parse((await AsyncStorage.getItem("@goodfood_notifications_prefs")) as string).orderTracking).toBe(true);
  });

  it("avertit si la permission est refusée", async () => {
    vi.spyOn(settingsService, "get").mockResolvedValue(settings as never);
    vi.spyOn(settingsService, "update").mockResolvedValue({} as never);
    vi.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ status: "denied" } as never);
    vi.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ status: "denied" } as never);
    renderWithTheme(<NotificationsScreen />);
    await waitFor(() => expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(false));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(lastAlert()[0]).toBe("Notifications désactivées"));
  });

  it("désactive sans redemander la permission et signale l'échec de synchronisation", async () => {
    vi.spyOn(settingsService, "get").mockResolvedValue({ ...settings, order_tracking: true } as never);
    vi.spyOn(settingsService, "update").mockRejectedValue(new Error("Sync KO"));
    renderWithTheme(<NotificationsScreen />);
    await waitFor(() => expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(lastAlert()).toEqual(["Synchronisation impossible", "Sync KO"]));
    expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
  });

  it("revient en arrière", () => {
    vi.spyOn(settingsService, "get").mockResolvedValue(settings as never);
    renderWithTheme(<NotificationsScreen />);
    back();
    expect(router.back).toHaveBeenCalled();
  });
});

describe("VehicleStatusScreen", () => {
  const courier = { isAvailable: true, vehicleType: "car", city: " Lyon " };

  it("affiche le statut, le véhicule et la ville du profil livreur", async () => {
    vi.spyOn(courierService, "getProfile").mockResolvedValue(courier as never);
    renderWithTheme(<VehicleStatusScreen />);
    await screen.findByText("En ligne");
    expect(screen.getByText("Prêt à recevoir des commandes")).toBeTruthy();
    expect(screen.getByText("Lyon")).toBeTruthy();
  });

  it("indique « Non renseignée » sans ville et alerte si le profil est indisponible", async () => {
    vi.spyOn(courierService, "getProfile").mockRejectedValue(new Error("KO"));
    renderWithTheme(<VehicleStatusScreen />);
    await waitFor(() => expect(lastAlert()).toEqual(["Profil indisponible", "KO"]));
    expect(screen.getByText("Non renseignée")).toBeTruthy();
    expect(screen.getByText("Hors ligne")).toBeTruthy();
  });

  it("change la disponibilité", async () => {
    vi.spyOn(courierService, "getProfile").mockResolvedValue({ ...courier, isAvailable: false } as never);
    const set = vi.spyOn(courierService, "setAvailability").mockResolvedValue({ ...courier, isAvailable: true } as never);
    renderWithTheme(<VehicleStatusScreen />);
    await screen.findByText("Hors ligne");
    fireEvent.click(screen.getByRole("switch"));
    await screen.findByText("En ligne");
    expect(set).toHaveBeenCalledWith(true);
  });

  it("alerte si le changement de disponibilité échoue", async () => {
    vi.spyOn(courierService, "getProfile").mockResolvedValue(courier as never);
    vi.spyOn(courierService, "setAvailability").mockRejectedValue(new Error("Refusé"));
    renderWithTheme(<VehicleStatusScreen />);
    await screen.findByText("En ligne");
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(lastAlert()).toEqual(["Mise à jour impossible", "Refusé"]));
  });

  it("sélectionne un autre véhicule", async () => {
    vi.spyOn(courierService, "getProfile").mockResolvedValue(courier as never);
    renderWithTheme(<VehicleStatusScreen />);
    await screen.findByText("En ligne");
    fireEvent.click(screen.getByText("Scooter"));
    expect(screen.getByText("Scooter")).toBeTruthy();
    back();
    expect(router.back).toHaveBeenCalled();
  });
});
