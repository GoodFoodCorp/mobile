import { fireEvent, screen, waitFor } from "@testing-library/react";
import { router } from "expo-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithTheme } from "../__tests__/render";
import { deliveryService } from "../services/deliveryService";
import DeliveryListView from "./DeliveryListView";

const d = (over: object) => ({
  _id: "id1",
  orderId: "order-abc123",
  status: "ASSIGNED",
  pickup: { address: "Resto A", lat: 0, lng: 0 },
  dropoff: { address: "Client B", lat: 0, lng: 0 },
  ...over,
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("DeliveryListView", () => {
  it("liste les livraisons en cours avec leur statut", async () => {
    vi.spyOn(deliveryService, "getMyDeliveries").mockResolvedValue([
      d({}),
      d({ _id: "id2", orderId: "order-zzz999", status: "IN_TRANSIT" }),
    ] as never);
    renderWithTheme(<DeliveryListView />);
    expect(await screen.findByText("Commande #ABC123")).toBeTruthy();
    expect(screen.getByText("À récupérer")).toBeTruthy();
    expect(screen.getByText("En route vers le client")).toBeTruthy();
    expect(screen.getAllByText("Retrait : Resto A")).toHaveLength(2);
    expect(screen.getAllByText("Livraison : Client B")).toHaveLength(2);
  });

  it("ouvre une livraison au clic", async () => {
    vi.spyOn(deliveryService, "getMyDeliveries").mockResolvedValue([d({})] as never);
    renderWithTheme(<DeliveryListView />);
    fireEvent.click(await screen.findByText("Commande #ABC123"));
    expect(router.setParams).toHaveBeenCalledWith({ deliveryId: "id1" });
  });

  it("propose de retourner à l'accueil quand il n'y a aucune livraison", async () => {
    vi.spyOn(deliveryService, "getMyDeliveries").mockResolvedValue([] as never);
    renderWithTheme(<DeliveryListView />);
    expect(await screen.findByText("Aucune livraison en cours")).toBeTruthy();
    fireEvent.click(screen.getByText("Voir les commandes"));
    expect(router.replace).toHaveBeenCalledWith("/");
  });

  it("traite une réponse non tableau comme une liste vide", async () => {
    vi.spyOn(deliveryService, "getMyDeliveries").mockResolvedValue({} as never);
    renderWithTheme(<DeliveryListView />);
    expect(await screen.findByText("Aucune livraison en cours")).toBeTruthy();
  });

  it("affiche l'erreur puis recharge avec « Réessayer »", async () => {
    const spy = vi.spyOn(deliveryService, "getMyDeliveries").mockRejectedValueOnce(new Error("Serveur HS"));
    renderWithTheme(<DeliveryListView />);
    expect(await screen.findByText("Serveur HS")).toBeTruthy();
    spy.mockResolvedValue([d({})] as never);
    fireEvent.click(screen.getByText("Réessayer"));
    expect(await screen.findByText("Commande #ABC123")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("utilise un message par défaut si l'erreur n'en a pas", async () => {
    vi.spyOn(deliveryService, "getMyDeliveries").mockRejectedValue(new Error(""));
    renderWithTheme(<DeliveryListView />);
    await waitFor(() => expect(screen.getByText("Impossible de charger vos livraisons en cours.")).toBeTruthy());
  });
});
