import AsyncStorage from "@react-native-async-storage/async-storage";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { courierService } from "../services/courierService";
import { useAvailableDeliveriesSocket } from "./useAvailableDeliveriesSocket";

type Handler = (...args: unknown[]) => void;
const handlers: Record<string, Handler> = {};
const socket = { on: vi.fn((e: string, h: Handler) => void (handlers[e] = h)), connect: vi.fn(), disconnect: vi.fn() };
const io = vi.fn((_url: string, _opts: unknown) => socket);
vi.mock("socket.io-client", () => ({ io: (url: string, opts: unknown) => io(url, opts) }));

beforeEach(() => {
  for (const k of Object.keys(handlers)) delete handlers[k];
  io.mockClear();
  socket.on.mockClear();
  socket.connect.mockClear();
  socket.disconnect.mockClear();
});

describe("useAvailableDeliveriesSocket", () => {
  it("ne se connecte pas tant que le livreur est hors ligne", () => {
    renderHook(() => useAvailableDeliveriesSocket(false, vi.fn()));
    expect(io).not.toHaveBeenCalled();
  });

  it("se connecte au namespace de suivi et se déconnecte au démontage", () => {
    const { unmount } = renderHook(() => useAvailableDeliveriesSocket(true, vi.fn()));
    expect(io.mock.calls[0][0]).toBe("https://api.c-mbk.fr/tracking");
    unmount();
    expect(socket.disconnect).toHaveBeenCalled();
  });

  it("relit le jeton stocké pour l'authentification", async () => {
    await AsyncStorage.setItem("@goodfood_auth_token", "tok");
    renderHook(() => useAvailableDeliveriesSocket(true, vi.fn()));
    const auth = (io.mock.calls[0][1] as { auth: (cb: (d: unknown) => void) => void }).auth;
    const cb = vi.fn();
    auth(cb);
    await vi.waitFor(() => expect(cb).toHaveBeenCalledWith({ token: "tok" }));
  });

  it("recharge sur chaque événement de course, mais pas à la première connexion", () => {
    const onChange = vi.fn();
    renderHook(() => useAvailableDeliveriesSocket(true, onChange));
    handlers.connect();
    expect(onChange).not.toHaveBeenCalled();
    handlers.connect(); // reconnexion
    expect(onChange).toHaveBeenCalledTimes(1);
    for (const e of ["delivery:available", "delivery:withdrawn", "delivery:cancelled"]) handlers[e]();
    expect(onChange).toHaveBeenCalledTimes(4);
  });

  it("renouvelle le jeton puis se reconnecte quand le serveur le rejette (3 essais max)", async () => {
    const profile = vi.spyOn(courierService, "getProfile").mockResolvedValue({} as never);
    renderHook(() => useAvailableDeliveriesSocket(true, vi.fn()));
    handlers.disconnect("transport close");
    expect(profile).not.toHaveBeenCalled();
    for (let i = 0; i < 4; i++) handlers.disconnect("io server disconnect");
    await vi.waitFor(() => expect(socket.connect).toHaveBeenCalledTimes(3));
    expect(profile).toHaveBeenCalledTimes(3);
  });

  it("ignore l'échec du renouvellement", async () => {
    vi.spyOn(courierService, "getProfile").mockRejectedValue(new Error("401"));
    renderHook(() => useAvailableDeliveriesSocket(true, vi.fn()));
    handlers.disconnect("io server disconnect");
    await new Promise((r) => setTimeout(r, 0));
    expect(socket.connect).not.toHaveBeenCalled();
  });
});
