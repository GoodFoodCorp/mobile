import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { courierService } from "./courierService";
import { notificationService } from "./notificationService";
import { registerCourierPushToken } from "./pushRegistration";

const N = vi.mocked(Notifications);
// Enregistré à l'import du service, avant que les mocks ne soient réinitialisés.
const foregroundHandler = N.setNotificationHandler.mock.calls[0][0] as { handleNotification: () => Promise<unknown> };

beforeEach(() => {
  vi.stubGlobal("alert", vi.fn());
  (Device as { isDevice: boolean }).isDevice = true;
  N.getPermissionsAsync.mockResolvedValue({ status: "granted" } as never);
});

describe("gestionnaire de notifications au premier plan", () => {
  it("affiche bannière, liste, son et badge", async () => {
    expect(await foregroundHandler.handleNotification()).toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    });
  });
});

describe("notificationService.requestPermissions", () => {
  it("accepte directement quand la permission est déjà accordée", async () => {
    expect(await notificationService.requestPermissions()).toBe(true);
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it("demande la permission puis retourne le refus", async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: "undetermined" } as never);
    N.requestPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    expect(await notificationService.requestPermissions()).toBe(false);
    expect(N.requestPermissionsAsync).toHaveBeenCalledOnce();
  });

  it("crée le canal Android", async () => {
    const original = Platform.OS;
    Platform.OS = "android";
    await notificationService.requestPermissions();
    Platform.OS = original;
    expect(N.setNotificationChannelAsync).toHaveBeenCalledWith("default", expect.objectContaining({ name: "Commandes Good Food" }));
  });
});

describe("notificationService.registerForPushNotifications", () => {
  it("refuse sur simulateur", async () => {
    (Device as { isDevice: boolean }).isDevice = false;
    expect(await notificationService.registerForPushNotifications()).toBeNull();
    expect(alert).toHaveBeenCalled();
  });

  it("retourne null si la permission est refusée", async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    N.requestPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    expect(await notificationService.registerForPushNotifications()).toBeNull();
  });

  it("retourne le jeton Expo", async () => {
    expect(await notificationService.registerForPushNotifications()).toBe("ExponentPushToken[abc]");
  });

  it("alerte et retourne null si le jeton est indisponible", async () => {
    N.getExpoPushTokenAsync.mockRejectedValue(new Error("boom"));
    expect(await notificationService.registerForPushNotifications()).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining("boom"));
  });

  it("crée le canal Android avant de demander le jeton", async () => {
    const original = Platform.OS;
    Platform.OS = "android";
    await notificationService.registerForPushNotifications();
    Platform.OS = original;
    expect(N.setNotificationChannelAsync).toHaveBeenCalled();
  });
});

describe("notificationService notifications locales", () => {
  it("programme une notification immédiate", async () => {
    await notificationService.sendLocalNotification("T", "B", { a: 1 });
    expect(N.scheduleNotificationAsync).toHaveBeenCalledWith({
      content: { title: "T", body: "B", data: { a: 1 }, sound: true },
      trigger: null,
    });
  });

  it("n'envoie rien si la permission est refusée", async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    N.requestPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    await notificationService.sendLocalNotification("T", "B");
    expect(N.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalled();
  });

  it("planifie après un délai puis annule tout", async () => {
    await notificationService.scheduleNotification("T", "B", 30);
    expect(N.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: { type: "timeInterval", seconds: 30, repeats: false } }),
    );
    await notificationService.cancelAllNotifications();
    expect(N.cancelAllScheduledNotificationsAsync).toHaveBeenCalled();
  });
});

describe("registerCourierPushToken", () => {
  it("envoie le jeton au backend", async () => {
    const spy = vi.spyOn(courierService, "registerPushToken").mockResolvedValue({ ok: true });
    await registerCourierPushToken();
    expect(spy).toHaveBeenCalledWith("ExponentPushToken[abc]");
  });

  it("ne fait rien sans appareil physique", async () => {
    (Device as { isDevice: boolean }).isDevice = false;
    const spy = vi.spyOn(courierService, "registerPushToken");
    await registerCourierPushToken();
    expect(spy).not.toHaveBeenCalled();
  });

  it("ne fait rien sans jeton", async () => {
    N.getPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    N.requestPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    const spy = vi.spyOn(courierService, "registerPushToken");
    await registerCourierPushToken();
    expect(spy).not.toHaveBeenCalled();
  });
});
