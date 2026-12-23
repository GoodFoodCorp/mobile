import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backgroundLocationService,
  DRIVER_LAST_LOCATION_KEY,
  LOCATION_BACKGROUND_TASK,
} from "./backgroundLocationService";
import { courierService } from "./courierService";

type TaskFn = (arg: { data?: unknown; error?: unknown }) => Promise<void>;
let task: TaskFn;
const L = vi.mocked(Location);

beforeAll(() => {
  // defineTask est appelé à l'import du module : on récupère la fonction enregistrée.
  const call = vi.mocked(TaskManager.defineTask).mock.calls.find((c) => c[0] === LOCATION_BACKGROUND_TASK);
  task = call?.[1] as unknown as TaskFn;
});

beforeEach(async () => {
  await AsyncStorage.clear();
  L.requestForegroundPermissionsAsync.mockResolvedValue({ status: "granted" } as never);
  L.requestBackgroundPermissionsAsync.mockResolvedValue({ status: "granted" } as never);
  L.hasStartedLocationUpdatesAsync.mockResolvedValue(false);
});

describe("tâche de fond de géolocalisation", () => {
  it("est enregistrée sous son nom", () => {
    expect(task).toBeTypeOf("function");
  });

  it("journalise une erreur GPS inattendue", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await task({ error: { code: 5 } });
    expect(err).toHaveBeenCalled();
  });

  it("ne traite qu'en avertissement l'erreur transitoire iOS (code 0)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await task({ error: { code: 0 } });
    expect(warn).toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
  });

  it("ignore une mise à jour sans position", async () => {
    await task({ data: { locations: [] } });
    await task({});
    expect(await AsyncStorage.getItem(DRIVER_LAST_LOCATION_KEY)).toBeNull();
  });

  it("enregistre la dernière position et la synchronise au plus toutes les 30 s", async () => {
    const spy = vi.spyOn(courierService, "setLocation").mockResolvedValue({});
    vi.spyOn(Date, "now").mockReturnValue(10_000_000);
    const data = { locations: [{ coords: { latitude: 1, longitude: 1 } }, { coords: { latitude: 2, longitude: 3 } }] };
    await task({ data });
    const saved = JSON.parse((await AsyncStorage.getItem(DRIVER_LAST_LOCATION_KEY)) as string);
    expect(saved).toMatchObject({ latitude: 2, longitude: 3, timestamp: 10_000_000 });
    expect(spy).toHaveBeenCalledWith(2, 3);

    vi.spyOn(Date, "now").mockReturnValue(10_005_000);
    await task({ data });
    expect(spy).toHaveBeenCalledTimes(1);

    vi.spyOn(Date, "now").mockReturnValue(10_040_000);
    spy.mockRejectedValue(new Error("réseau"));
    await task({ data });
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe("backgroundLocationService", () => {
  it("refuse si le premier plan est refusé, sans demander l'arrière-plan", async () => {
    L.requestForegroundPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    expect(await backgroundLocationService.requestPermissions()).toBe(false);
    expect(L.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it("refuse si l'arrière-plan est refusé", async () => {
    L.requestBackgroundPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    expect(await backgroundLocationService.requestPermissions()).toBe(false);
  });

  it("démarre le suivi une seule fois", async () => {
    expect(await backgroundLocationService.startTracking()).toBe(true);
    expect(L.startLocationUpdatesAsync).toHaveBeenCalledWith(LOCATION_BACKGROUND_TASK, expect.objectContaining({ timeInterval: 10000 }));
    L.startLocationUpdatesAsync.mockClear();
    L.hasStartedLocationUpdatesAsync.mockResolvedValue(true);
    expect(await backgroundLocationService.startTracking()).toBe(true);
    expect(L.startLocationUpdatesAsync).not.toHaveBeenCalled();
  });

  it("ne démarre pas sans permission", async () => {
    L.requestForegroundPermissionsAsync.mockResolvedValue({ status: "denied" } as never);
    expect(await backgroundLocationService.startTracking()).toBe(false);
    expect(L.startLocationUpdatesAsync).not.toHaveBeenCalled();
  });

  it("arrête le suivi seulement s'il est actif", async () => {
    await backgroundLocationService.stopTracking();
    expect(L.stopLocationUpdatesAsync).not.toHaveBeenCalled();
    L.hasStartedLocationUpdatesAsync.mockResolvedValue(true);
    await backgroundLocationService.stopTracking();
    expect(L.stopLocationUpdatesAsync).toHaveBeenCalledWith(LOCATION_BACKGROUND_TASK);
  });
});
