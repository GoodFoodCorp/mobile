import { defineConfig } from "vitest/config";
import path from "node:path";

// Les écrans et composants sont rendus avec react-native-web + Testing Library
// (jsdom). Les modules natifs sont remplacés dans src/__tests__/setup.tsx.
export default defineConfig({
  define: { __DEV__: true },
  resolve: {
    alias: {
      "@react-native-async-storage/async-storage": path.resolve(
        __dirname,
        "src/__tests__/asyncStorageMock.ts",
      ),
      "react-native-maps": path.resolve(__dirname, "web-stubs/react-native-maps.tsx"),
      "react-native": "react-native-web",
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/__tests__/setup.tsx"],
    restoreMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "lcov"],
      include: ["src/**/*.{ts,tsx}"],
      // Fichiers sans logique : types, tests et outillage de test, styles
      // (objets StyleSheet), constantes de thème, layouts purement déclaratifs.
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/__tests__/**",
        "src/types/**",
        "src/styles/**",
        "src/constants/**",
        "src/app/(tabs)/_layout.tsx",
      ],
    },
  },
});
