import { fireEvent, screen, waitFor } from "@testing-library/react";
import { router } from "expo-router";
import { Alert } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithTheme } from "../../../__tests__/render";
import { courierService } from "../../../services/courierService";
import { deliveryService } from "../../../services/deliveryService";
import EarningsScreen from "./earnings";

const history = {
  totalEarned: 120.5,
  availableBalance: 42.3,
  withdrawnTotal: 70,
  pendingAmount: 0,
  minWithdrawal: 10,
  completedTrips: 14,
  ibanMasked: "FR76 **** 1234",
  withdrawals: [
    { id: "w1", amount: 70, ibanMasked: "FR76 **** 1234", status: "PAID", requestedAt: "2026-01-02T10:00:00Z", paidAt: "2026-01-03T10:00:00Z" },
    { id: "w2", amount: 5, ibanMasked: "FR76 **** 1234", status: "PENDING", requestedAt: "2026-01-04T10:00:00Z", paidAt: null },
  ],
  trips: [
    { id: "t1", orderId: "o1", pickupAddress: "Resto A", dropoffAddress: "Client B", deliveredAt: "2026-01-05T12:00:00Z", amount: 5.5 },
    { id: "t2", orderId: "o2", pickupAddress: "Resto C", dropoffAddress: "Client D", deliveredAt: null, amount: 4 },
  ],
};

const lastAlert = () => vi.mocked(Alert.alert).mock.calls.at(-1) as [string, string, { text: string; onPress?: () => Promise<void> }[]?];

function setup(over: object = {}) {
  const get = vi.spyOn(deliveryService, "getHistory").mockResolvedValue({ ...history, ...over } as never);
  renderWithTheme(<EarningsScreen />);
  return get;
}

beforeEach(() => {
  vi.spyOn(Alert, "alert").mockImplementation(() => undefined);
});

describe("EarningsScreen", () => {
  it("affiche le solde, les totaux, les retraits et les courses", async () => {
    setup();
    expect(await screen.findByText("42,30 €")).toBeTruthy();
    expect(screen.getByText("Total gagné : 120,50 €")).toBeTruthy();
    expect(screen.getByText("14")).toBeTruthy();
    expect(screen.getByText("Payé")).toBeTruthy();
    expect(screen.getByText("En attente")).toBeTruthy();
    expect(screen.getAllByText(/FR76 \*\*\*\* 1234/).length).toBeGreaterThan(0);
    expect(screen.getByText("Resto A")).toBeTruthy();
    expect(screen.getByText("+5,50 €")).toBeTruthy();
    expect(screen.getByText("Modifier mon IBAN")).toBeTruthy();
  });

  it("affiche un état vide pour un nouveau livreur", async () => {
    setup({ availableBalance: 0, totalEarned: 0, ibanMasked: "", withdrawals: [], trips: [], withdrawnTotal: 0, completedTrips: 0 });
    expect(await screen.findByText("Aucune course rémunérée pour le moment.")).toBeTruthy();
    expect(screen.getByText("Non renseigné")).toBeTruthy();
    expect(screen.getByText("Ajouter mon IBAN")).toBeTruthy();
    expect(screen.getByText("Enregistrez votre IBAN pour pouvoir retirer vos gains.")).toBeTruthy();
  });

  it("explique pourquoi le retrait est bloqué (demande en cours, minimum)", async () => {
    setup({ pendingAmount: 5 });
    expect(await screen.findByText("Une demande de retrait est en cours de traitement.")).toBeTruthy();
  });

  it("explique le minimum de retrait", async () => {
    setup({ availableBalance: 3 });
    expect(await screen.findByText("Retrait possible à partir de 10,00 €.")).toBeTruthy();
  });

  it("alerte quand les gains sont indisponibles", async () => {
    vi.spyOn(deliveryService, "getHistory").mockRejectedValue(new Error("Hors ligne"));
    renderWithTheme(<EarningsScreen />);
    await waitFor(() => expect(lastAlert()).toEqual(["Gains indisponibles", "Hors ligne"]));
    expect(screen.getByText("Aucune course rémunérée pour le moment.")).toBeTruthy();
  });

  it("confirme puis demande le retrait", async () => {
    const get = setup();
    const withdraw = vi.spyOn(courierService, "requestWithdrawal").mockResolvedValue({} as never);
    fireEvent.click(await screen.findByText("Retirer mes gains"));
    const [title, message, buttons] = lastAlert();
    expect(title).toBe("Retirer mes gains");
    expect(message).toContain("42,30 €");
    expect(buttons?.[0].text).toBe("Annuler");
    await buttons?.[1].onPress?.();
    expect(withdraw).toHaveBeenCalled();
    expect(get).toHaveBeenCalledTimes(2);
    expect(lastAlert()[0]).toBe("Demande envoyée");
  });

  it("signale l'échec du retrait", async () => {
    setup();
    vi.spyOn(courierService, "requestWithdrawal").mockRejectedValue(new Error("Plafond"));
    fireEvent.click(await screen.findByText("Retirer mes gains"));
    await lastAlert()[2]?.[1].onPress?.();
    expect(lastAlert()).toEqual(["Retrait impossible", "Plafond"]);
  });

  it("n'autorise pas le retrait sous le minimum", async () => {
    setup({ availableBalance: 3 });
    fireEvent.click(await screen.findByText("Retirer mes gains"));
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it("enregistre un IBAN puis recharge", async () => {
    const get = setup();
    const setIban = vi.spyOn(courierService, "setIban").mockResolvedValue({} as never);
    fireEvent.click(await screen.findByText("Modifier mon IBAN"));
    fireEvent.change(screen.getByPlaceholderText(/FR76 1234/), { target: { value: "FR7612" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(setIban).toHaveBeenCalledWith("FR7612"));
    expect(await screen.findByText("Modifier mon IBAN")).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("refuse un IBAN vide, puis annule l'édition", async () => {
    setup();
    fireEvent.click(await screen.findByText("Modifier mon IBAN"));
    fireEvent.click(screen.getByText("Enregistrer"));
    expect(lastAlert()).toEqual(["Erreur", "Saisissez votre IBAN."]);
    fireEvent.click(screen.getByText("Annuler"));
    expect(screen.getByText("Modifier mon IBAN")).toBeTruthy();
  });

  it("signale un IBAN refusé", async () => {
    setup();
    vi.spyOn(courierService, "setIban").mockRejectedValue(new Error("IBAN invalide"));
    fireEvent.click(await screen.findByText("Modifier mon IBAN"));
    fireEvent.change(screen.getByPlaceholderText(/FR76 1234/), { target: { value: "XX" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(lastAlert()).toEqual(["IBAN refusé", "IBAN invalide"]));
  });

  it("revient en arrière", async () => {
    setup();
    expect(await screen.findByText("42,30 €")).toBeTruthy();
    fireEvent.click(document.querySelector('[data-icon="arrow-back"]') as Element);
    expect(router.back).toHaveBeenCalled();
  });
});
