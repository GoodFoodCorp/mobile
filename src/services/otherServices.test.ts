import AsyncStorage from "@react-native-async-storage/async-storage";
import { beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { authService } from "./authService";
import { courierService } from "./courierService";
import { profileService } from "./profileService";
import { settingsService } from "./settingsService";

let fetchMock: MockInstance<typeof fetch>;
const sent = (i = 0) => {
  const [u, init] = fetchMock.mock.calls[i] as [string, RequestInit];
  return {
    path: u.replace("https://api.c-mbk.fr", ""),
    method: init.method,
    body: init.body ? JSON.parse(String(init.body)) : undefined,
  };
};

beforeEach(async () => {
  await AsyncStorage.setItem("@goodfood_auth_token", "tok");
  fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
});

describe("authService", () => {
  it("se connecte avec e-mail et mot de passe uniquement", async () => {
    await authService.login({ email: "a@b.fr", password: "pw" });
    expect(sent()).toEqual({ path: "/api/auth/login", method: "POST", body: { email: "a@b.fr", password: "pw" } });
  });

  it("change le mot de passe au format snake_case", async () => {
    await authService.changePassword("old", "new");
    expect(sent()).toEqual({
      path: "/api/auth/change-password",
      method: "POST",
      body: { current_password: "old", new_password: "new" },
    });
  });

  it("supprime le compte", async () => {
    await authService.deleteAccount();
    expect(sent()).toMatchObject({ path: "/api/auth/account", method: "DELETE" });
  });

  it("ne fait aucun appel pour révoquer sans refresh token", async () => {
    await authService.revokeSession(undefined);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("révoque le refresh token et ignore une erreur serveur", async () => {
    await authService.revokeSession("rt");
    expect(sent()).toMatchObject({ path: "/api/auth/logout", body: { refresh_token: "rt" } });
    fetchMock.mockImplementation(async () => new Response("{}", { status: 500 }));
    await expect(authService.revokeSession("rt")).resolves.toBeUndefined();
  });
});

describe("courierService", () => {
  it("lit et met à jour le profil livreur", async () => {
    await courierService.getProfile();
    await courierService.apply({ vehicle: "bike" } as never);
    expect(sent(0)).toMatchObject({ path: "/api/courier-profile" });
    expect(sent(1)).toMatchObject({ method: "PUT", body: { vehicle: "bike" } });
  });

  it("envoie position, disponibilité, IBAN et jeton push", async () => {
    await courierService.setLocation(1, 2);
    await courierService.setAvailability(true);
    await courierService.setIban("FR76");
    await courierService.registerPushToken("tkn");
    expect(sent(0)).toMatchObject({ path: "/api/courier-profile/location", body: { lat: 1, lng: 2 } });
    expect(sent(1)).toMatchObject({ path: "/api/courier-profile/availability", method: "PATCH", body: { isAvailable: true } });
    expect(sent(2)).toMatchObject({ path: "/api/courier-profile/iban", body: { iban: "FR76" } });
    expect(sent(3)).toMatchObject({ path: "/api/courier-profile/push-token", body: { pushToken: "tkn" } });
  });

  it("demande un retrait et lit les gains", async () => {
    await courierService.requestWithdrawal();
    await courierService.getEarnings();
    expect(sent(0)).toMatchObject({ path: "/api/courier-profile/withdrawals", method: "POST" });
    expect(sent(1)).toMatchObject({ path: "/api/courier-profile/earnings" });
  });
});

describe("profileService et settingsService", () => {
  it("lit et met à jour le profil utilisateur", async () => {
    await profileService.getProfile();
    await profileService.updateProfile({ first_name: "A", last_name: "B", phone: "06" });
    expect(sent(0)).toMatchObject({ path: "/api/users/me" });
    expect(sent(1)).toMatchObject({ method: "PUT", body: { first_name: "A", last_name: "B", phone: "06" } });
  });

  it("lit et met à jour les réglages", async () => {
    await settingsService.get();
    await settingsService.update({ pushEnabled: false } as never);
    expect(sent(0)).toMatchObject({ path: "/api/users/me/settings" });
    expect(sent(1)).toMatchObject({ method: "PATCH", body: { pushEnabled: false } });
  });
});

describe("deliveryService : liste et historique", () => {
  it("lit les livraisons en cours et l'historique des gains", async () => {
    const { deliveryService } = await import("./deliveryService");
    await deliveryService.getMyDeliveries();
    await deliveryService.getHistory();
    expect(sent(0)).toMatchObject({ path: "/api/deliveries/mine" });
    expect(sent(1)).toMatchObject({ path: "/api/deliveries/history" });
  });
});
