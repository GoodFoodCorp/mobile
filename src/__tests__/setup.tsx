import React from "react";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

afterEach(() => cleanup());

// --- Modules natifs remplacés par des doublures légères -------------------

vi.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name, color }: { name: string; color?: string }) => <span data-icon={name} data-color={color} />,
}));

vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SafeAreaProvider: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock("expo-location", () => ({
  Accuracy: { High: 4, Balanced: 3 },
  requestForegroundPermissionsAsync: vi.fn(async () => ({ status: "granted" })),
  requestBackgroundPermissionsAsync: vi.fn(async () => ({ status: "granted" })),
  getForegroundPermissionsAsync: vi.fn(async () => ({ status: "granted" })),
  getLastKnownPositionAsync: vi.fn(async () => null),
  getCurrentPositionAsync: vi.fn(async () => ({
    coords: { latitude: 48.85, longitude: 2.35 },
  })),
  watchPositionAsync: vi.fn(async () => ({ remove: vi.fn() })),
  hasStartedLocationUpdatesAsync: vi.fn(async () => false),
  startLocationUpdatesAsync: vi.fn(async () => undefined),
  stopLocationUpdatesAsync: vi.fn(async () => undefined),
}));

vi.mock("expo-task-manager", () => ({ defineTask: vi.fn() }));

vi.mock("expo-device", () => ({ isDevice: true }));

vi.mock("expo-notifications", () => ({
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(async () => ({ status: "granted" })),
  requestPermissionsAsync: vi.fn(async () => ({ status: "granted" })),
  setNotificationChannelAsync: vi.fn(async () => undefined),
  getExpoPushTokenAsync: vi.fn(async () => ({ data: "ExponentPushToken[abc]" })),
  scheduleNotificationAsync: vi.fn(async () => "id"),
  cancelAllScheduledNotificationsAsync: vi.fn(async () => undefined),
  addNotificationReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  addNotificationResponseReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  AndroidImportance: { MAX: 5 },
  SchedulableTriggerInputTypes: { TIME_INTERVAL: "timeInterval" },
}));

vi.mock("expo-router", () => {
  const focusCallbacks = new Set<() => void | (() => void)>();
  const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), setParams: vi.fn() };
  const Tabs = Object.assign(
    ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    { Screen: () => null },
  );
  const Stack = Object.assign(
    ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    { Screen: () => null },
  );
  return {
    router,
    useRouter: () => router,
    useLocalSearchParams: vi.fn(() => ({})),
    // Comme un écran qui prend le focus : le callback s'exécute au montage et
    // peut être rejoué avec __triggerFocus().
    useFocusEffect: (cb: () => void | (() => void)) => {
      React.useEffect(() => {
        focusCallbacks.add(cb);
        const cleanup = cb();
        return () => {
          focusCallbacks.delete(cb);
          if (typeof cleanup === "function") cleanup();
        };
      }, [cb]);
    },
    __triggerFocus: () => focusCallbacks.forEach((cb) => cb()),
    Redirect: ({ href }: { href: string }) => <div data-testid="redirect">{href}</div>,
    Tabs,
    Stack,
  };
});
