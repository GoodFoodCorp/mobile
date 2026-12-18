import { defineConfig } from "vitest/config";
import path from "node:path";

// Tests de la logique pure (jwt, distance, client HTTP, services) : pas de
// rendu React Native. AsyncStorage est remplacé par un stockage en mémoire.
export default defineConfig({
  resolve: {
    alias: {
      "@react-native-async-storage/async-storage": path.resolve(
        __dirname,
        "src/__tests__/asyncStorageMock.ts",
      ),
    },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
