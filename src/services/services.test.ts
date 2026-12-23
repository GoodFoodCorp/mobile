import AsyncStorage from "@react-native-async-storage/async-storage";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { authService } from "./authService";
import { courierService } from "./courierService";
import { deliveryService } from "./deliveryService";

let fetchMock: MockInstance<typeof fetch>;
const sent = (i = 0) => {
  const [u, init] = fetchMock.mock.calls[i] as [string, RequestInit];
  return { path: u.replace("https://api.c-mbk.fr", ""), method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined };
};

beforeEach(async () => {
  await AsyncStorage.setItem("@goodfood_auth_token", "tok");
  fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({}), { status: 200 }));
});
afterEach(() => vi.restoreAllMocks());

describe("deliveryService", () => {
  it("cherche les courses autour du livreur, dans un rayon de 30 km", async () => {
    await deliveryService.getAvailableDeliveries({ lat: 48.85, lng: 2.35 });
    expect(sent()).toMatchObject({ path: "/api/deliveries/available?lat=48.85&lng=2.35&radiusKm=30", method: "GET" });
  });

  it("sans position, liste toutes les courses", async () => {
    await deliveryService.getAvailableDeliveries();
    expect(sent().path).toBe("/api/deliveries/available");
  });

  it("accepte, récupère et remet une course", async () => {
    await deliveryService.acceptDelivery("d1");
    await deliveryService.pickupDelivery("d1");
    await deliveryService.dropoffDelivery("d1", "1234");
    expect(sent(0)).toMatchObject({ path: "/api/deliveries/d1/accept", method: "POST" });
    expect(sent(1)).toMatchObject({ path: "/api/deliveries/d1/pickup", method: "POST" });
    expect(sent(2)).toMatchObject({ path: "/api/deliveries/d1/dropoff", method: "POST", body: { code: "1234" } });
  });

  it("extrait la livraison de la réponse détaillée", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ delivery: { _id: "d1" } }), { status: 200 }));
    expect(await deliveryService.getDeliveryById("d1")).toEqual({ _id: "d1" });
  });
});

describe("courierService", () => {
  it("envoie la position, la disponibilité et l'IBAN", async () => {
    await courierService.setLocation(48.1, 2.2);
    await courierService.setAvailability(true);
    await courierService.setIban("FR7612345");
    expect(sent(0)).toMatchObject({ path: "/api/courier-profile/location", method: "PUT", body: { lat: 48.1, lng: 2.2 } });
    expect(sent(1)).toMatchObject({ path: "/api/courier-profile/availability", method: "PATCH", body: { isAvailable: true } });
    expect(sent(2)).toMatchObject({ path: "/api/courier-profile/iban", method: "PUT", body: { iban: "FR7612345" } });
  });

  it("demande un retrait sans corps et enregistre le jeton de notification", async () => {
    await courierService.requestWithdrawal();
    await courierService.registerPushToken("ExponentPushToken[x]");
    expect(sent(0)).toMatchObject({ path: "/api/courier-profile/withdrawals", method: "POST", body: undefined });
    expect(sent(1).body).toEqual({ pushToken: "ExponentPushToken[x]" });
  });
});

describe("authService", () => {
  it("se connecte sans jeton et n'envoie que l'email et le mot de passe", async () => {
    await authService.login({ email: "a@b.fr", password: "Secret123", extra: 1 } as never);
    expect(sent()).toMatchObject({ path: "/api/auth/login", method: "POST", body: { email: "a@b.fr", password: "Secret123" } });
  });

  it("change le mot de passe avec l'ancien", async () => {
    await authService.changePassword("old", "new");
    expect(sent().body).toEqual({ current_password: "old", new_password: "new" });
  });

  it("révoque le refresh token, sans erreur si le serveur refuse ou si l'on n'en a pas", async () => {
    await authService.revokeSession(undefined);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockImplementation(async () => new Response("{}", { status: 500 }));
    await expect(authService.revokeSession("r1")).resolves.toBeUndefined();
    expect(sent().body).toEqual({ refresh_token: "r1" });
  });
});
