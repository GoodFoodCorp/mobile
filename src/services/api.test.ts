import AsyncStorage from "@react-native-async-storage/async-storage";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { apiClient, API_BASE_URL, setAuthListeners } from "./api";

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const auth = (call: unknown[]) => ((call[1] as RequestInit).headers as Record<string, string>).Authorization;
const url = (call: unknown[]) => String(call[0]);

let fetchMock: MockInstance<typeof fetch>;

beforeEach(async () => {
  await AsyncStorage.clear();
  setAuthListeners({});
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  fetchMock = vi.spyOn(globalThis, "fetch");
});
afterEach(() => vi.restoreAllMocks());

describe("apiClient", () => {
  it("appelle l'API de production par défaut", () => {
    expect(API_BASE_URL).toBe("https://api.c-mbk.fr");
  });

  it("n'envoie pas de jeton sur une route publique", async () => {
    fetchMock.mockResolvedValue(json(200, { ok: 1 }));
    expect(await apiClient("/api/auth/login", { method: "POST" })).toEqual({ ok: 1 });
    expect(auth(fetchMock.mock.calls[0])).toBeUndefined();
  });

  it("joint le jeton d'accès quand la route l'exige", async () => {
    await AsyncStorage.setItem("@goodfood_auth_token", "tok");
    fetchMock.mockResolvedValue(json(200, {}));
    await apiClient("/api/deliveries/mine", { requiresAuth: true });
    expect(auth(fetchMock.mock.calls[0])).toBe("Bearer tok");
  });

  it("n'appelle pas le réseau sans jeton", async () => {
    await expect(apiClient("/x", { requiresAuth: true })).rejects.toThrow("Session expirée");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renouvelle un jeton expiré une fois, stocke les nouveaux et rejoue l'appel", async () => {
    await AsyncStorage.multiSet([["@goodfood_auth_token", "old"], ["@goodfood_refresh_token", "r1"]]);
    const refreshed = vi.fn();
    setAuthListeners({ onTokenRefreshed: refreshed });
    fetchMock
      .mockResolvedValueOnce(json(401))
      .mockResolvedValueOnce(json(200, { access_token: "new", refresh_token: "r2" }))
      .mockResolvedValueOnce(json(200, { done: true }));

    expect(await apiClient("/api/deliveries/mine", { requiresAuth: true })).toEqual({ done: true });

    expect(url(fetchMock.mock.calls[1])).toContain("/api/auth/refresh");
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))).toEqual({ refresh_token: "r1" });
    expect(auth(fetchMock.mock.calls[2])).toBe("Bearer new");
    expect(await AsyncStorage.getItem("@goodfood_auth_token")).toBe("new");
    expect(await AsyncStorage.getItem("@goodfood_refresh_token")).toBe("r2");
    expect(refreshed).toHaveBeenCalledWith("new");
  });

  it("garde l'ancien refresh token quand le serveur n'en renvoie pas de nouveau", async () => {
    await AsyncStorage.multiSet([["@goodfood_auth_token", "old"], ["@goodfood_refresh_token", "r1"]]);
    fetchMock
      .mockResolvedValueOnce(json(401))
      .mockResolvedValueOnce(json(200, { access_token: "new" }))
      .mockResolvedValueOnce(json(200, {}));
    await apiClient("/x", { requiresAuth: true });
    expect(await AsyncStorage.getItem("@goodfood_refresh_token")).toBe("r1");
  });

  it("les appels simultanés partagent un seul renouvellement (le refresh token tourne)", async () => {
    await AsyncStorage.multiSet([["@goodfood_auth_token", "old"], ["@goodfood_refresh_token", "r1"]]);
    fetchMock.mockImplementation(async (input, init) => {
      const headers = (init as RequestInit).headers as Record<string, string>;
      if (String(input).includes("/refresh")) return json(200, { access_token: "new", refresh_token: "r2" });
      return headers.Authorization === "Bearer new" ? json(200, { ok: true }) : json(401);
    });

    await Promise.all([apiClient("/a", { requiresAuth: true }), apiClient("/b", { requiresAuth: true }), apiClient("/c", { requiresAuth: true })]);

    expect(fetchMock.mock.calls.filter((c) => url(c).includes("/refresh"))).toHaveLength(1);
  });

  it.each([401, 403])("déconnecte quand le refresh token est refusé (%i)", async (status) => {
    await AsyncStorage.multiSet([["@goodfood_auth_token", "old"], ["@goodfood_refresh_token", "r1"]]);
    const expired = vi.fn();
    setAuthListeners({ onSessionExpired: expired });
    fetchMock.mockResolvedValueOnce(json(401)).mockResolvedValueOnce(json(status));

    await expect(apiClient("/x", { requiresAuth: true })).rejects.toThrow("Session expirée");
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("déconnecte quand il n'y a pas de refresh token", async () => {
    await AsyncStorage.setItem("@goodfood_auth_token", "old");
    const expired = vi.fn();
    setAuthListeners({ onSessionExpired: expired });
    fetchMock.mockResolvedValueOnce(json(401));
    await expect(apiClient("/x", { requiresAuth: true })).rejects.toThrow();
    expect(expired).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("garde la session lors d'une panne transitoire du renouvellement (5xx)", async () => {
    await AsyncStorage.multiSet([["@goodfood_auth_token", "old"], ["@goodfood_refresh_token", "r1"]]);
    const expired = vi.fn();
    setAuthListeners({ onSessionExpired: expired });
    fetchMock.mockResolvedValueOnce(json(401)).mockResolvedValueOnce(json(503));

    await expect(apiClient("/x", { requiresAuth: true })).rejects.toThrow("503");
    expect(expired).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem("@goodfood_refresh_token")).toBe("r1");
  });

  it("ne tente pas de renouvellement sur une route publique (mauvais mot de passe)", async () => {
    fetchMock.mockResolvedValue(json(401, { message: "invalid credentials" }));
    await expect(apiClient("/api/auth/login", { method: "POST" })).rejects.toThrow("invalid credentials");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lit le message d'erreur des services Go (message) et NestJS (error)", async () => {
    fetchMock.mockResolvedValueOnce(json(400, { message: "mauvais code" }));
    await expect(apiClient("/x")).rejects.toThrow("mauvais code");
    fetchMock.mockResolvedValueOnce(json(409, { error: "déjà prise" }));
    await expect(apiClient("/x")).rejects.toThrow("déjà prise");
  });

  it("donne une erreur générique quand le corps n'est pas du JSON", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Bad gateway</html>", { status: 502 }));
    await expect(apiClient("/x")).rejects.toThrow("Erreur serveur (502)");
  });
});
