import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook, waitFor } from "@testing-library/react";
import { Alert } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authService } from "../services/authService";
import { backgroundLocationService } from "../services/backgroundLocationService";
import { courierService } from "../services/courierService";
import { profileService } from "../services/profileService";
import { apiClient, setAuthListeners } from "../services/api";
import { AuthProvider, useAuth } from "./AuthContext";

const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "");
const jwt = (roles: string[]) =>
  `h.${b64({ sub: "u1", email: "jean@goodfood.fr", role_slugs: roles, exp: 9999999999 })}.s`;

const profile = { first_name: "Jean", last_name: "Dupont", phone: "0601" } as never;
const wrapper = AuthProvider;

beforeEach(async () => {
  await AsyncStorage.clear();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(Alert, "alert").mockImplementation(() => undefined);
  // La déconnexion appelle le serveur : sans ces simulations, les tests
  // interrogeraient l'API en ligne et dépendraient de sa vitesse.
  vi.spyOn(courierService, "setAvailability").mockResolvedValue({} as never);
  vi.spyOn(authService, "revokeSession").mockResolvedValue();
});

describe("useAuth", () => {
  it("refuse d'être utilisé hors du provider", () => {
    expect(() => renderHook(() => useAuth())).toThrow(/AuthProvider/);
  });

  it("démarre sans session", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(result.current.token).toBeNull();
  });
});

describe("restauration de session", () => {
  it("restaure l'utilisateur et le complète avec le profil distant", async () => {
    await AsyncStorage.multiSet([
      ["@goodfood_auth_token", jwt(["livreur"])],
      ["@goodfood_user_session", JSON.stringify({ id: "u1", fullName: "Old", email: "e", role: { id: "r", name: "Livreur" } })],
    ]);
    vi.spyOn(profileService, "getProfile").mockResolvedValue(profile);
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.user?.fullName).toBe("Jean Dupont"));
    expect(result.current.user?.phone).toBe("0601");
    expect(result.current.token).not.toBeNull();
  });

  it("garde l'utilisateur stocké si le profil distant est indisponible", async () => {
    await AsyncStorage.multiSet([
      ["@goodfood_auth_token", jwt(["livreur"])],
      ["@goodfood_user_session", JSON.stringify({ id: "u1", fullName: "Stocké", email: "e", role: { id: "r", name: "L" } })],
    ]);
    vi.spyOn(profileService, "getProfile").mockRejectedValue(new Error("hors ligne"));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.user?.fullName).toBe("Stocké"));
  });

  it("abandonne une session sans rôle livreur", async () => {
    await AsyncStorage.multiSet([
      ["@goodfood_auth_token", jwt(["client"])],
      ["@goodfood_user_session", "{}"],
    ]);
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(await AsyncStorage.getItem("@goodfood_auth_token")).toBeNull();
  });

  it("survit à une session stockée corrompue", async () => {
    await AsyncStorage.multiSet([
      ["@goodfood_auth_token", jwt(["livreur"])],
      ["@goodfood_user_session", "pas du json"],
    ]);
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("login / logout", () => {
  const loginData = { email: "jean@goodfood.fr", password: "pw" };

  it("connecte un livreur, hydrate le profil et stocke les jetons", async () => {
    const token = jwt(["livreur"]);
    vi.spyOn(authService, "login").mockResolvedValue({ access_token: token, refresh_token: "rt", message: "ok" });
    vi.spyOn(profileService, "getProfile").mockResolvedValue(profile);
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => result.current.login(loginData));
    expect(result.current.user?.fullName).toBe("Jean Dupont");
    expect(result.current.token).toBe(token);
    expect(await AsyncStorage.getItem("@goodfood_refresh_token")).toBe("rt");
  });

  it("se rabat sur le JWT si le profil est indisponible", async () => {
    vi.spyOn(authService, "login").mockResolvedValue({ access_token: jwt(["livreur"]), message: "ok" });
    vi.spyOn(profileService, "getProfile").mockRejectedValue(new Error("x"));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => result.current.login(loginData));
    expect(result.current.user?.fullName).toBe("Jean");
  });

  it("refuse un compte non livreur et révoque son refresh token", async () => {
    vi.spyOn(authService, "login").mockResolvedValue({ access_token: jwt(["client"]), refresh_token: "rt", message: "ok" });
    const revoke = vi.spyOn(authService, "revokeSession").mockResolvedValue();
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => result.current.login(loginData));
    expect(result.current.user).toBeNull();
    expect(revoke).toHaveBeenCalledWith("rt");
    expect(Alert.alert).toHaveBeenCalledWith("Échec de la connexion", expect.stringContaining("livreurs"));
  });

  it("alerte quand la réponse n'a pas de jeton ou que l'API échoue", async () => {
    const login = vi.spyOn(authService, "login").mockResolvedValue({ message: "ok" });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => result.current.login(loginData));
    expect(Alert.alert).toHaveBeenCalledWith("Échec de la connexion", "Réponse d’authentification invalide.");
    login.mockRejectedValue(new Error(""));
    await act(async () => result.current.login(loginData));
    expect(Alert.alert).toHaveBeenLastCalledWith("Échec de la connexion", "Identifiants incorrects.");
  });

  async function connected() {
    vi.spyOn(authService, "login").mockResolvedValue({ access_token: jwt(["livreur"]), refresh_token: "rt", message: "ok" });
    vi.spyOn(profileService, "getProfile").mockResolvedValue(profile);
    const hook = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    await act(async () => hook.result.current.login({ email: "a", password: "b" }));
    return hook;
  }

  it("à la déconnexion, arrête le GPS, passe hors ligne et révoque la session", async () => {
    const { result } = await connected();
    const stop = vi.spyOn(backgroundLocationService, "stopTracking").mockResolvedValue();
    let tokenWhenGoingOffline: string | null = null;
    const offline = vi.spyOn(courierService, "setAvailability").mockImplementation(async () => {
      tokenWhenGoingOffline = await AsyncStorage.getItem("@goodfood_auth_token");
      return {} as never;
    });
    const revoke = vi.spyOn(authService, "revokeSession").mockResolvedValue();

    await act(async () => result.current.logout());

    expect(stop).toHaveBeenCalled();
    expect(offline).toHaveBeenCalledWith(false);
    // L'appel authentifié doit partir avant que le jeton soit effacé.
    expect(tokenWhenGoingOffline).not.toBeNull();
    expect(revoke).toHaveBeenCalledWith("rt");
    expect(await AsyncStorage.getItem("@goodfood_refresh_token")).toBeNull();
  });

  it("déconnecte même si le GPS ou le serveur ne répondent pas", async () => {
    const { result } = await connected();
    vi.spyOn(backgroundLocationService, "stopTracking").mockRejectedValue(new Error("GPS"));
    vi.spyOn(courierService, "setAvailability").mockRejectedValue(new Error("hors ligne"));
    const revoke = vi.spyOn(authService, "revokeSession").mockResolvedValue();

    await act(async () => result.current.logout());

    expect(revoke).toHaveBeenCalledWith("rt");
    expect(result.current.user).toBeNull();
    expect(await AsyncStorage.getItem("@goodfood_auth_token")).toBeNull();
  });

  it("déconnecte et vide le stockage", async () => {
    vi.spyOn(authService, "login").mockResolvedValue({ access_token: jwt(["livreur"]), refresh_token: "rt", message: "ok" });
    vi.spyOn(profileService, "getProfile").mockResolvedValue(profile);
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => result.current.login(loginData));
    await act(async () => result.current.logout());
    expect(result.current.user).toBeNull();
    expect(await AsyncStorage.getItem("@goodfood_user_session")).toBeNull();
  });
});

describe("profil et compte", () => {
  async function loggedIn() {
    vi.spyOn(authService, "login").mockResolvedValue({ access_token: jwt(["livreur"]), refresh_token: "rt", message: "ok" });
    vi.spyOn(profileService, "getProfile").mockResolvedValue(profile);
    const hook = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    await act(async () => hook.result.current.login({ email: "a", password: "b" }));
    return hook;
  }

  it("ne fait rien pour updateProfile sans utilisateur", async () => {
    const update = vi.spyOn(profileService, "updateProfile");
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => result.current.updateProfile({ fullName: "A B", email: "e", phone: "1" }));
    expect(update).not.toHaveBeenCalled();
  });

  it("découpe le nom complet et met à jour l'utilisateur", async () => {
    const { result } = await loggedIn();
    const update = vi.spyOn(profileService, "updateProfile").mockResolvedValue({ first_name: "Marie", last_name: "Curie Sklo", phone: "07" } as never);
    await act(async () => result.current.updateProfile({ fullName: " Marie  Curie Sklo ", email: "e", phone: " 07 " }));
    expect(update).toHaveBeenCalledWith({ first_name: "Marie", last_name: "Curie Sklo", phone: "07" });
    expect(result.current.user?.fullName).toBe("Marie Curie Sklo");
  });

  it("supprime le compte puis déconnecte", async () => {
    const { result } = await loggedIn();
    const del = vi.spyOn(authService, "deleteAccount").mockResolvedValue();
    await act(async () => result.current.deleteAccount());
    expect(del).toHaveBeenCalled();
    expect(result.current.user).toBeNull();
  });
});

describe("écouteurs d'API", () => {
  it("met à jour le jeton renouvelé et vide la session expirée", async () => {
    vi.spyOn(authService, "login").mockResolvedValue({ access_token: jwt(["livreur"]), refresh_token: "rt", message: "ok" });
    vi.spyOn(profileService, "getProfile").mockResolvedValue(profile);
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => result.current.login({ email: "a", password: "b" }));

    // Renouvellement : l'API appelle l'écouteur enregistré par le provider.
    await AsyncStorage.setItem("@goodfood_refresh_token", "rt");
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "nouveau" }), { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    await act(async () => {
      await apiClient("/x", { requiresAuth: true });
    });
    expect(result.current.token).toBe("nouveau");

    // Session expirée : le suivi GPS ne doit pas survivre à la session.
    const stop = vi.spyOn(backgroundLocationService, "stopTracking").mockResolvedValue();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));
    await AsyncStorage.removeItem("@goodfood_refresh_token");
    await act(async () => {
      await apiClient("/x", { requiresAuth: true }).catch(() => undefined);
    });
    await waitFor(() => expect(result.current.user).toBeNull());
    expect(result.current.token).toBeNull();
    setAuthListeners({});
    expect(stop).toHaveBeenCalled();
  });
});
