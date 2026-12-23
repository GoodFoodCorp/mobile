import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import * as Location from "expo-location";
import { router } from "expo-router";
import { Alert } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithTheme, testUser } from "../__tests__/render";
import { backgroundLocationService } from "../services/backgroundLocationService";
import { courierService } from "../services/courierService";
import { deliveryService } from "../services/deliveryService";
import DeliveryHomeView from "./DeliveryHomeView";

const onChangeRef: { current?: () => void } = {};
vi.mock("../hooks/useAvailableDeliveriesSocket", () => ({
  useAvailableDeliveriesSocket: (_enabled: boolean, cb: () => void) => {
    onChangeRef.current = cb;
  },
}));
const registerPush = vi.fn(async () => undefined);
vi.mock("../services/pushRegistration", () => ({ registerCourierPushToken: () => registerPush() }));

const delivery = {
  id: "d1",
  orderId: "abcdef123456",
  pickup: { address: "1 rue du Resto", lat: 1, lng: 2 },
  dropoffArea: { lat: 1, lng: 2 },
  distanceKm: 3.46,
  courierFeeCents: 400,
  tipCents: 150,
  estimatedDeliveryTime: "2026-01-01T12:30:00.000Z",
};

function setup({ online = true, deliveries = [delivery] as unknown[] } = {}) {
  vi.spyOn(Alert, "alert").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(courierService, "getProfile").mockResolvedValue({ isAvailable: online } as never);
  vi.spyOn(courierService, "setLocation").mockResolvedValue({});
  const available = vi.spyOn(deliveryService, "getAvailableDeliveries").mockResolvedValue(deliveries as never);
  const view = renderWithTheme(<DeliveryHomeView user={testUser} />);
  return { available, ...view };
}

beforeEach(() => registerPush.mockClear());

describe("DeliveryHomeView", () => {
  it("affiche l'état hors ligne tant que le profil dit hors ligne", async () => {
    const { available } = setup({ online: false });
    expect(screen.getByText("Jean Dupont")).toBeTruthy();
    expect(await screen.findByText("Vous êtes actuellement hors ligne")).toBeTruthy();
    expect(available).not.toHaveBeenCalled();
  });

  it("passe en ligne selon le serveur, charge les courses et enregistre le jeton push", async () => {
    const { available } = setup();
    expect(await screen.findByText("#abcdef12")).toBeTruthy();
    expect(available).toHaveBeenCalledTimes(1);
    expect(screen.getByText("En ligne")).toBeTruthy();
    expect(screen.getByText("+5.50 €")).toBeTruthy();
    expect(screen.getByText("Trajet : 3.5 km")).toBeTruthy();
    expect(screen.getByText("1 rue du Resto")).toBeTruthy();
    expect(registerPush).toHaveBeenCalled();
  });

  it("trie par proximité quand la position est connue", async () => {
    vi.mocked(Location.getLastKnownPositionAsync).mockResolvedValue({ coords: { latitude: 48.1, longitude: 2.2 } } as never);
    const { available } = setup();
    expect(await screen.findByText("#abcdef12")).toBeTruthy();
    expect(available).toHaveBeenCalledWith({ lat: 48.1, lng: 2.2 });
    expect(courierService.setLocation).toHaveBeenCalledWith(48.1, 2.2);
  });

  it("utilise la position courante si aucune position connue", async () => {
    const { available } = setup();
    expect(await screen.findByText("#abcdef12")).toBeTruthy();
    expect(Location.getCurrentPositionAsync).toHaveBeenCalled();
    expect(available).toHaveBeenCalledWith({ lat: 48.85, lng: 2.35 });
  });

  it("affiche un message quand aucune course n'est prête", async () => {
    setup({ deliveries: [] });
    expect(await screen.findByText("Aucune commande prête")).toBeTruthy();
  });

  it("liste simple quand la position est indisponible", async () => {
    vi.mocked(Location.getCurrentPositionAsync).mockRejectedValue(new Error("pas de GPS"));
    const { available } = setup();
    expect(await screen.findByText("#abcdef12")).toBeTruthy();
    expect(available).toHaveBeenCalledWith(undefined);
    expect(courierService.setLocation).not.toHaveBeenCalled();
  });

  it("journalise une erreur de chargement et reste utilisable", async () => {
    const { available } = setup({ online: false });
    available.mockRejectedValue(new Error("réseau"));
    expect(await screen.findByText("Vous êtes actuellement hors ligne")).toBeTruthy();
    onChangeRef.current?.();
    await waitFor(() => expect(console.error).toHaveBeenCalled());
  });

  it("accepte une course et propose de l'ouvrir", async () => {
    setup();
    const accept = vi.spyOn(deliveryService, "acceptDelivery").mockResolvedValue({} as never);
    fireEvent.click(await screen.findByText("Prendre en charge"));
    await waitFor(() => expect(accept).toHaveBeenCalledWith("d1"));
    const [title, , buttons] = vi.mocked(Alert.alert).mock.calls.at(-1) as [string, string, { onPress: () => void }[]];
    expect(title).toBe("Course acceptée !");
    buttons[0].onPress();
    expect(router.push).toHaveBeenCalledWith({ pathname: "/delivery", params: { deliveryId: "d1" } });
  });

  it("signale l'échec de l'acceptation", async () => {
    setup();
    vi.spyOn(deliveryService, "acceptDelivery").mockRejectedValue(new Error("Déjà prise"));
    fireEvent.click(await screen.findByText("Prendre en charge"));
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith("Erreur", "Déjà prise"));
  });

  it("repasse hors ligne : arrête le suivi et vide la liste", async () => {
    setup();
    expect(await screen.findByText("#abcdef12")).toBeTruthy();
    vi.spyOn(courierService, "setAvailability").mockResolvedValue({} as never);
    const stop = vi.spyOn(backgroundLocationService, "stopTracking").mockResolvedValue();
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(stop).toHaveBeenCalled());
    expect(await screen.findByText("Vous êtes actuellement hors ligne")).toBeTruthy();
  });

  it("passe en ligne : démarre le suivi", async () => {
    setup({ online: false });
    expect(await screen.findByText("Vous êtes actuellement hors ligne")).toBeTruthy();
    vi.spyOn(courierService, "setAvailability").mockResolvedValue({} as never);
    const start = vi.spyOn(backgroundLocationService, "startTracking").mockResolvedValue(true);
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(await screen.findByText("En ligne")).toBeTruthy();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it("demande l'autorisation de localisation si elle est refusée", async () => {
    setup({ online: false });
    expect(await screen.findByText("Vous êtes actuellement hors ligne")).toBeTruthy();
    vi.spyOn(courierService, "setAvailability").mockResolvedValue({} as never);
    vi.spyOn(backgroundLocationService, "startTracking").mockResolvedValue(false);
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith("Autorisation requise", expect.any(String)));
  });

  it("annule le changement de statut si le serveur refuse", async () => {
    setup({ online: false });
    expect(await screen.findByText("Vous êtes actuellement hors ligne")).toBeTruthy();
    vi.spyOn(courierService, "setAvailability").mockRejectedValue(new Error("refusé"));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith("Erreur", "refusé"));
    expect(screen.getByText("Hors ligne")).toBeTruthy();
  });

  it("recharge la liste à la demande du socket", async () => {
    const { available } = setup();
    expect(await screen.findByText("#abcdef12")).toBeTruthy();
    available.mockClear();
    await act(async () => onChangeRef.current?.());
    expect(available).toHaveBeenCalled();
  });
});
