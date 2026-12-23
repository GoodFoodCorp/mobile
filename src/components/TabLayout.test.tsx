import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "../context/ThemeContext";
import { testUser } from "../__tests__/render";
import TabLayout from "./TabLayout";

type ScreenProps = { name: string; options: { title: string; href?: string | null; tabBarIcon: (a: { color: string; size: number }) => ReactNode } };
let tabsOptions: { tabBarStyle: Record<string, unknown> };
let screens: ScreenProps[] = [];
let auth: { user: unknown } = { user: null };

vi.mock("expo-router", () => ({
  Tabs: Object.assign(
    ({ children, screenOptions }: { children: ReactNode; screenOptions: typeof tabsOptions }) => {
      tabsOptions = screenOptions;
      return <div>{children}</div>;
    },
    {
      Screen: (props: ScreenProps) => {
        screens.push(props);
        return null;
      },
    },
  ),
}));
vi.mock("../context/AuthContext", () => ({ useAuth: () => auth }));

const mount = () => render(<ThemeProvider><TabLayout /></ThemeProvider>);

beforeEach(() => {
  screens = [];
});

describe("TabLayout", () => {
  it("masque la barre d'onglets et les onglets privés sans utilisateur", () => {
    auth = { user: null };
    mount();
    expect(tabsOptions.tabBarStyle).toEqual({ display: "none" });
    expect(screens.map((s) => [s.name, s.options.title, s.options.href])).toEqual([
      ["index", "Accueil", undefined],
      ["delivery", "Livraison", null],
      ["profile", "Profil", null],
    ]);
  });

  it("affiche la barre et nomme l'onglet profil d'après le prénom", () => {
    auth = { user: testUser };
    mount();
    expect(tabsOptions.tabBarStyle).toMatchObject({ height: 65, borderTopWidth: 1 });
    expect(screens.map((s) => [s.options.title, s.options.href])).toEqual([
      ["Accueil", undefined],
      ["Livraison", "/delivery"],
      ["Jean", "/profile"],
    ]);
  });

  it("fournit une icône à chaque onglet", () => {
    auth = { user: testUser };
    const { container } = mount();
    const icons = screens.map((s) => render(<>{s.options.tabBarIcon({ color: "red", size: 20 })}</>).container.innerHTML);
    expect(icons.every((html) => html.includes("data-icon"))).toBe(true);
    expect(container).toBeTruthy();
  });
});
