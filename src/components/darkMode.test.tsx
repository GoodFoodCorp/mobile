import AsyncStorage from "@react-native-async-storage/async-storage";
import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithTheme, testUser } from "../__tests__/render";
import EarningsScreen from "../app/profile/delivery/earnings";
import VehicleStatusScreen from "../app/profile/delivery/vehicleStatus";
import PersonalInfoScreen from "../app/profile/personalInfo";
import SecurityScreen from "../app/profile/security";
import { courierService } from "../services/courierService";
import { deliveryService } from "../services/deliveryService";
import LoginView from "./LoginView";
import UserProfileView from "./UserProfileView";

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: testUser, login: vi.fn(), updateProfile: vi.fn(), deleteAccount: vi.fn() }),
}));

// Les verts foncés de la marque : illisibles sur le fond sombre (moins de 3 pour 1).
const DARK_GREENS = ["rgb(5, 102, 66)", "rgb(3, 69, 44)", "#056642", "#03452c"];
const LIGHT_GREEN = "rgb(76, 217, 161)";

const darkGreenTexts = () =>
  [...document.querySelectorAll<HTMLElement>("body *")]
    .filter((el) => el.childElementCount === 0 && el.textContent?.trim())
    .filter((el) => DARK_GREENS.includes(getComputedStyle(el).color))
    .map((el) => el.textContent);
const darkGreenIcons = () =>
  [...document.querySelectorAll<HTMLElement>("[data-color]")]
    .filter((el) => DARK_GREENS.includes(el.dataset.color ?? ""))
    .map((el) => el.dataset.icon);

/** Attend que le thème sombre mémorisé soit appliqué au titre donné. */
const darkThemeApplied = (title: string) =>
  waitFor(() => expect(getComputedStyle(screen.getByText(title)).color).toBe(LIGHT_GREEN));

beforeEach(async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem("@goodfood_theme_mode", "dark");
});

describe("mode sombre : lisibilité", () => {
  it("profil", async () => {
    renderWithTheme(<UserProfileView user={testUser} onLogout={vi.fn()} />);
    await darkThemeApplied(testUser.fullName);
    expect(darkGreenTexts()).toEqual([]);
    expect(darkGreenIcons()).toEqual([]);
  });

  it("informations personnelles et sécurité", async () => {
    renderWithTheme(
      <>
        <PersonalInfoScreen />
        <SecurityScreen />
      </>,
    );
    await darkThemeApplied("Mes infos personnelles");
    expect(darkGreenTexts()).toEqual([]);
    expect(darkGreenIcons()).toEqual([]);
  });

  it("gains", async () => {
    vi.spyOn(deliveryService, "getHistory").mockResolvedValue({
      totalEarned: 12, availableBalance: 12, withdrawnTotal: 0, pendingAmount: 0, minWithdrawal: 10,
      completedTrips: 1, ibanMasked: "FR76 **** 1234", withdrawals: [],
      trips: [{ id: "t1", orderId: "o1", pickupAddress: "Resto A", dropoffAddress: "Client B", deliveredAt: null, amount: 5.5 }],
    } as never);
    renderWithTheme(<EarningsScreen />);
    await screen.findByText(/Resto A/);
    await waitFor(() => expect(darkGreenTexts()).toEqual([]));
    expect(darkGreenIcons()).toEqual([]);
  });

  it("véhicule : seul le choix sélectionné, sur fond clair, reste en vert foncé", async () => {
    vi.spyOn(courierService, "getProfile").mockResolvedValue({ isAvailable: true, vehicleType: "bike", city: "Lyon" } as never);
    renderWithTheme(<VehicleStatusScreen />);
    await screen.findByText("En ligne");
    await waitFor(() => expect(darkGreenTexts()).toEqual(["Vélo"]));
    expect(darkGreenIcons()).toEqual(["bicycle-outline"]);
  });

  it("connexion : seul le texte du bouton jaune reste en vert foncé", async () => {
    renderWithTheme(<LoginView />);
    await waitFor(() => expect(darkGreenTexts()).toEqual(["Se connecter"]));
    expect(darkGreenIcons()).toEqual([]);
  });
});
