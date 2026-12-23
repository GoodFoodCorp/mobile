import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DARK_COLORS, LIGHT_COLORS } from "../constants/theme";
import { ThemeProvider, useTheme } from "./ThemeContext";

describe("ThemeContext", () => {
  it("démarre en thème clair et bascule en sombre en le mémorisant", async () => {
    await AsyncStorage.clear();
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
    expect(result.current.isDark).toBe(false);
    expect(result.current.colors).toBe(LIGHT_COLORS);

    await act(async () => {
      await result.current.toggleTheme();
    });
    expect(result.current.isDark).toBe(true);
    expect(result.current.colors).toBe(DARK_COLORS);
    expect(await AsyncStorage.getItem("@goodfood_theme_mode")).toBe("dark");
  });

  it("restaure le thème sombre enregistré", async () => {
    await AsyncStorage.setItem("@goodfood_theme_mode", "dark");
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
    await waitFor(() => expect(result.current.isDark).toBe(true));
  });

  it("refuse useTheme hors du provider", () => {
    expect(() => renderHook(() => useTheme())).toThrow(/ThemeProvider/);
  });
});
