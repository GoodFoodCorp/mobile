import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as ExpoRouter from "expo-router";
import { router, useLocalSearchParams } from "expo-router";
import { Alert } from "react-native";
import { beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { renderWithTheme } from "../../__tests__/render";
import { deliveryService } from "../../services/deliveryService";
import DeliveryScreen from "./delivery";

// --- Doublures -----------------------------------------------------------

const camera = { current: { zoom: 15 } as { zoom?: number; altitude?: number } };
const mapApi = {
  getCamera: vi.fn(async () => camera.current),
  animateCamera: vi.fn(),
};
type MapProps = Record<string, (() => void) | undefined> & { mapType?: string };
vi.mock("react-native-maps", async () => {
  const React = await import("react");
  const MapView = React.forwardRef(function MapView(props: MapProps, ref) {
    React.useImperativeHandle(ref, () => mapApi);
    return (
      <div data-testid={`map-${props.mapType}`}>
        <button onClick={() => props.onMapReady?.()}>map-ready</button>
        <button onClick={() => props.onRegionChangeComplete?.()}>region-change</button>
        <button onClick={() => props.onUserLocationChange?.()}>user-location</button>
        <button onClick={() => props.onPress?.()}>map-press</button>
      </div>
    );
  });
  return { default: MapView, Marker: () => null, Polyline: () => null };
});

type SocketLike = { connected: boolean; emit: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> };
const socket: SocketLike = { connected: true, emit: vi.fn(), disconnect: vi.fn() };
vi.mock("socket.io-client", () => ({ io: vi.fn(() => socket) }));

// --- Données -------------------------------------------------------------

const PICKUP = { address: "12 rue du Resto", lat: 48.85, lng: 2.35 };
const DROPOFF = { address: "5 avenue du Client", lat: 48.9, lng: 2.4 };
const base = {
  _id: "del1",
  orderId: "order1",
  status: "ASSIGNED",
  pickup: PICKUP,
  dropoff: DROPOFF,
  courierFeeCents: 650,
};

let positionCb: ((l: unknown) => void) | undefined;
const removeWatch = vi.fn();
const position = (lat: number, lng: number, heading: number | null = null) => ({
  coords: { latitude: lat, longitude: lng, heading },
});
const emitPosition = async (lat: number, lng: number, heading: number | null = null) => {
  await waitFor(() => expect(positionCb).toBeDefined());
  await act(async () => positionCb?.(position(lat, lng, heading)));
};

const lastAlert = () =>
  vi.mocked(Alert.alert).mock.calls.at(-1) as [string, string, { text: string; onPress?: () => void }[]?];

const osrm = {
  routes: [
    {
      distance: 5400,
      duration: 780,
      geometry: { coordinates: [[2.3, 48.8], [2.35, 48.85]] },
      legs: [
        {
          steps: [
            { distance: 100, duration: 10, name: "rue de Rivoli", maneuver: { type: "turn", modifier: "left", location: [2.31, 48.81] } },
            { distance: 10, duration: 1, maneuver: { type: "depart", location: [2.3001, 48.8001] } },
            { distance: 10, duration: 1, maneuver: { type: "arrive" } },
          ],
        },
      ],
    },
  ],
};

let fetchMock: MockInstance<typeof fetch>;

function mount(delivery: object = base, deliveryId: string | undefined = "del1") {
  vi.mocked(useLocalSearchParams).mockReturnValue({ deliveryId });
  vi.spyOn(deliveryService, "getDeliveryById").mockResolvedValue(delivery as never);
  return renderWithTheme(<DeliveryScreen />);
}

beforeEach(async () => {
  await AsyncStorage.clear();
  positionCb = undefined;
  Object.assign(camera, { current: { zoom: 15 } });
  mapApi.getCamera.mockClear();
  mapApi.animateCamera.mockClear();
  socket.emit.mockClear();
  socket.disconnect.mockClear();
  vi.spyOn(Alert, "alert").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(Location.watchPositionAsync).mockImplementation((async (_o: unknown, cb: (l: unknown) => void) => {
    positionCb = cb;
    return { remove: removeWatch };
  }) as never);
  fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(osrm), { status: 200 }));
});

/** Termine les animations de fermeture des modales (jsdom n'émet pas animationend). */
const endModalAnimations = () =>
  act(() => {
    // React écoute la variante préfixée quand le navigateur ne gère pas les animations CSS.
    document.querySelectorAll("div").forEach((el) => el.dispatchEvent(new Event("webkitAnimationEnd", { bubbles: true })));
  });

// --- Tests ---------------------------------------------------------------

describe("DeliveryScreen : choix de la vue", () => {
  it("affiche la liste des livraisons sans identifiant", async () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    vi.spyOn(deliveryService, "getMyDeliveries").mockResolvedValue([]);
    renderWithTheme(<DeliveryScreen />);
    expect(await screen.findByText("Aucune livraison en cours")).toBeTruthy();
  });

  it("affiche le détail avec un identifiant", async () => {
    mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    expect(deliveryService.getDeliveryById).toHaveBeenCalledWith("del1");
  });
});

describe("DeliveryDetailView : chargement", () => {
  it("affiche le restaurant, le gain et l'étape de retrait", async () => {
    mount();
    expect(await screen.findByText("1. Aller chercher la commande")).toBeTruthy();
    expect(screen.getAllByText("12 rue du Resto").length).toBeGreaterThan(0);
    expect(screen.getByText("+6.50 €")).toBeTruthy();
    expect(screen.getAllByText("Guidage vers le restaurant").length).toBeGreaterThan(0);
    expect(screen.getByText("Recherche de votre position...")).toBeTruthy();
    expect(screen.getByText("Localisation nécessaire pour récupérer")).toBeTruthy();
  });

  it("compte le pourboire dans le gain estimé, comme l'accueil", async () => {
    mount({ ...base, courierFeeCents: 330, tipCents: 200 });
    expect(await screen.findByText("+5.30 €")).toBeTruthy();
  });

  it("applique le gain par défaut quand le serveur n'en fournit pas", async () => {
    mount({ ...base, courierFeeCents: null });
    expect(await screen.findByText("+4.50 €")).toBeTruthy();
  });

  it("affiche l'erreur de chargement puis permet de réessayer", async () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({ deliveryId: "del1" });
    const get = vi.spyOn(deliveryService, "getDeliveryById").mockRejectedValueOnce(new Error("Serveur HS"));
    renderWithTheme(<DeliveryScreen />);
    expect(await screen.findByText("Erreur de chargement")).toBeTruthy();
    expect(screen.getByText("Serveur HS")).toBeTruthy();
    get.mockResolvedValue(base as never);
    fireEvent.click(screen.getByText("Réessayer"));
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
  });

  it("propose le retour à la liste quand la livraison est introuvable", async () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({ deliveryId: "del1" });
    vi.spyOn(deliveryService, "getDeliveryById").mockRejectedValue(new Error(""));
    renderWithTheme(<DeliveryScreen />);
    expect(await screen.findByText("Impossible de charger la livraison.")).toBeTruthy();
    fireEvent.click(screen.getByText("Retour à mes livraisons"));
    expect(router.setParams).toHaveBeenCalledWith({ deliveryId: undefined });
  });

  it("revient à la liste depuis l'en-tête", async () => {
    mount();
    fireEvent.click(await screen.findByText("Mes livraisons"));
    expect(router.setParams).toHaveBeenCalledWith({ deliveryId: undefined });
  });

  it("recharge silencieusement au retour sur l'onglet et au tirage", async () => {
    mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    const get = vi.mocked(deliveryService.getDeliveryById);
    get.mockClear();
    await act(async () => (ExpoRouter as unknown as { __triggerFocus: () => void }).__triggerFocus());
    expect(get).toHaveBeenCalledTimes(1);
  });
});

describe("DeliveryDetailView : position et guidage", () => {
  it("demande l'autorisation de localisation si elle est refusée", async () => {
    vi.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValue({ status: "denied" } as never);
    mount();
    expect(await screen.findByText("Autorisez la localisation pour activer le guidage.")).toBeTruthy();
  });

  it("signale une position indisponible quand le suivi échoue", async () => {
    vi.mocked(Location.requestForegroundPermissionsAsync).mockRejectedValue(new Error("GPS"));
    mount();
    expect(await screen.findByText("Position indisponible pour le moment.")).toBeTruthy();
  });

  it("affiche distance, itinéraire, durée et prochaine instruction", async () => {
    mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    await emitPosition(48.8, 2.3, 90);
    expect(await screen.findByText(/5\.4 km • direction/)).toBeTruthy();
    expect(screen.getAllByText(/Temps estimé : 13 min/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Tournez à gauche sur rue de Rivoli dans/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("router.project-osrm.org"), expect.anything());
  });

  it("se rabat sur la distance à vol d'oiseau si l'itinéraire échoue", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));
    mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    await emitPosition(48.8, 2.3);
    expect(await screen.findByText(/direction \d+°/)).toBeTruthy();
    expect(screen.queryByText(/Temps estimé/)).toBeNull();
  });

  it("ignore un itinéraire sans géométrie", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ routes: [] }), { status: 200 }));
    mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    await emitPosition(48.8, 2.3);
    expect(await screen.findByText(/direction \d+°/)).toBeTruthy();
  });

  it("transmet la position au suivi temps réel quand un jeton existe", async () => {
    await AsyncStorage.setItem("@goodfood_auth_token", "tok");
    mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    await waitFor(() => expect(Location.watchPositionAsync).toHaveBeenCalled());
    await emitPosition(48.8, 2.3);
    await waitFor(() => expect(socket.emit).toHaveBeenCalledWith("position:update", { deliveryId: "del1", lat: 48.8, lng: 2.3 }));
  });

  it("libère le suivi au démontage", async () => {
    await AsyncStorage.setItem("@goodfood_auth_token", "tok");
    const { unmount } = mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    await waitFor(() => expect(Location.watchPositionAsync).toHaveBeenCalled());
    unmount();
    expect(removeWatch).toHaveBeenCalled();
    expect(socket.disconnect).toHaveBeenCalled();
  });
});

describe("DeliveryDetailView : retrait au restaurant", () => {
  it("indique la distance restante tant que le livreur est trop loin", async () => {
    mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    await emitPosition(48.8, 2.3);
    const btn = await screen.findByText(/Approchez-vous du restaurant \(\d+\.\d km\)/);
    const pickup = vi.spyOn(deliveryService, "pickupDelivery");
    fireEvent.click(btn);
    expect(pickup).not.toHaveBeenCalled();
  });

  it("valide le retrait à moins de 100 m", async () => {
    mount();
    const pickup = vi.spyOn(deliveryService, "pickupDelivery").mockResolvedValue({ ...base, status: "PICKED_UP" } as never);
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    await emitPosition(48.8501, 2.3501);
    fireEvent.click(await screen.findByText("J'ai récupéré la commande"));
    await waitFor(() => expect(pickup).toHaveBeenCalledWith("del1"));
    await waitFor(() => expect(lastAlert()[0]).toBe("Super !"));
    expect(await screen.findByText("2. Livrer chez le client")).toBeTruthy();
    expect(screen.getAllByText("Guidage vers le client").length).toBeGreaterThan(0);
  });

  it("affiche l'erreur du serveur si le retrait échoue", async () => {
    mount();
    vi.spyOn(deliveryService, "pickupDelivery").mockRejectedValue(new Error(""));
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    await emitPosition(48.8501, 2.3501);
    fireEvent.click(await screen.findByText("J'ai récupéré la commande"));
    await waitFor(() => expect(lastAlert()).toEqual(["Erreur", "Impossible de valider le retrait."]));
  });
});

describe("DeliveryDetailView : remise au client", () => {
  const picked = { ...base, status: "PICKED_UP" };
  const open = async () => {
    mount(picked);
    fireEvent.click(await screen.findByText("Confirmer la livraison au client"));
    return screen.findByLabelText("Code de remise du client");
  };

  it("filtre la saisie à 4 chiffres et n'active Valider qu'avec 4 chiffres", async () => {
    const input = (await open()) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "12a3456" } });
    expect(input.value).toBe("1234");
    fireEvent.change(input, { target: { value: "12" } });
    const dropoff = vi.spyOn(deliveryService, "dropoffDelivery");
    fireEvent.click(screen.getByText("Valider"));
    expect(dropoff).not.toHaveBeenCalled();
  });

  it("termine la course et revient à l'accueil", async () => {
    const input = await open();
    const dropoff = vi.spyOn(deliveryService, "dropoffDelivery").mockResolvedValue({} as never);
    fireEvent.change(input, { target: { value: "1234" } });
    fireEvent.click(screen.getByText("Valider"));
    await waitFor(() => expect(dropoff).toHaveBeenCalledWith("del1", "1234"));
    await waitFor(() => expect(lastAlert()[0]).toBe("Course terminée ! 🎉"));
    act(() => lastAlert()[2]?.[0].onPress?.());
    expect(router.replace).toHaveBeenCalledWith("/");
    expect(router.setParams).toHaveBeenCalledWith({ deliveryId: undefined });
  });

  it.each([
    ["wrong handover code (2 attempts left)", "Code incorrect. 2 essais restants."],
    ["wrong handover code (1 attempt left)", "Code incorrect. 1 essai restant."],
    ["wrong handover code (0 attempts left)", "Code incorrect. La course est maintenant bloquée : contactez le support."],
    ["too many wrong codes", "Trop de codes erronés : la course est bloquée. Contactez le support."],
    ["Autre erreur", "Autre erreur"],
    ["", "Impossible de valider la livraison."],
  ])("traduit l'erreur « %s »", async (serverMessage, expected) => {
    const input = await open();
    vi.spyOn(deliveryService, "dropoffDelivery").mockRejectedValue(new Error(serverMessage));
    fireEvent.change(input, { target: { value: "9999" } });
    fireEvent.click(screen.getByText("Valider"));
    expect(await screen.findByText(expected)).toBeTruthy();
    expect((screen.getByLabelText("Code de remise du client") as HTMLInputElement).value).toBe("");
  });

  it("referme la modale avec Annuler", async () => {
    await open();
    fireEvent.click(screen.getByText("Annuler"));
    endModalAnimations();
    await waitFor(() => expect(screen.queryByText("Code de remise")).toBeNull());
  });
});

describe("DeliveryDetailView : mode GPS plein écran", () => {
  async function openGps() {
    mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Ouvrir le mode GPS"));
    expect(await screen.findByLabelText("Fermer le guidage plein écran")).toBeTruthy();
  }

  it("s'ouvre, change de fond de carte et se ferme", async () => {
    await openGps();
    expect(screen.getAllByText("Recherche de votre position...").length).toBe(2);
    expect(screen.getAllByTestId("map-standard").length).toBe(2);
    fireEvent.click(screen.getByLabelText("Activer la vue satellite"));
    expect(screen.getAllByTestId("map-satellite").length).toBe(2);
    fireEvent.click(screen.getByLabelText("Revenir à la carte standard"));
    fireEvent.click(screen.getByLabelText("Quitter le mode GPS"));
    endModalAnimations();
    await waitFor(() => expect(screen.queryByLabelText("Fermer le guidage plein écran")).toBeNull());
  });

  it("se ferme avec la croix", async () => {
    await openGps();
    fireEvent.click(screen.getByLabelText("Fermer le guidage plein écran"));
    endModalAnimations();
    await waitFor(() => expect(screen.queryByLabelText("Quitter le mode GPS")).toBeNull());
  });

  it("s'ouvre aussi par le bouton et par la carte", async () => {
    mount();
    expect(await screen.findByText("Statut de la course")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Ouvrir le GPS"));
    expect(await screen.findByLabelText("Quitter le mode GPS")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Fermer le guidage plein écran"));
    endModalAnimations();
    await waitFor(() => expect(screen.queryByLabelText("Quitter le mode GPS")).toBeNull());
    fireEvent.click(screen.getAllByText("map-press")[0]);
    expect(await screen.findByLabelText("Quitter le mode GPS")).toBeTruthy();
  });

  it("bascule l'orientation nord en haut", async () => {
    await openGps();
    fireEvent.click(screen.getByLabelText("Afficher le nord en haut"));
    expect(screen.getByLabelText("Orienter la carte dans le sens de conduite")).toBeTruthy();
  });

  it("zoome et dézoome en bornant le niveau (Google Maps)", async () => {
    await openGps();
    fireEvent.click(screen.getByLabelText("Zoomer"));
    await waitFor(() => expect(mapApi.animateCamera).toHaveBeenCalledWith({ zoom: 16 }, { duration: 250 }));
    fireEvent.click(screen.getByLabelText("Dézoomer"));
    await waitFor(() => expect(mapApi.animateCamera).toHaveBeenCalledWith({ zoom: 14 }, { duration: 250 }));
    camera.current = { zoom: 20 };
    fireEvent.click(screen.getByLabelText("Zoomer"));
    await waitFor(() => expect(mapApi.animateCamera).toHaveBeenLastCalledWith({ zoom: 20 }, { duration: 250 }));
  });

  it("zoome par altitude (Apple Plans)", async () => {
    await openGps();
    camera.current = { altitude: 1000 };
    fireEvent.click(screen.getByLabelText("Zoomer"));
    await waitFor(() => expect(mapApi.animateCamera).toHaveBeenCalledWith({ altitude: 500 }, { duration: 250 }));
    fireEvent.click(screen.getByLabelText("Dézoomer"));
    await waitFor(() => expect(mapApi.animateCamera).toHaveBeenLastCalledWith({ altitude: 2000 }, { duration: 250 }));
  });

  it("ignore une caméra indisponible", async () => {
    await openGps();
    mapApi.getCamera.mockRejectedValueOnce(new Error("Invalid view returned from registry"));
    fireEvent.click(screen.getByLabelText("Zoomer"));
    await waitFor(() => expect(mapApi.getCamera).toHaveBeenCalled());
    expect(mapApi.animateCamera).not.toHaveBeenCalled();
  });

  it("recentre en conservant le zoom choisi, une fois la position connue", async () => {
    await openGps();
    expect((screen.getByLabelText("Recentrer la carte sur ma position").closest("[aria-disabled]") as Element | null)?.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getAllByText("region-change")[1]);
    await waitFor(() => expect(mapApi.getCamera).toHaveBeenCalled());
    await emitPosition(48.8, 2.3, 45);
    await waitFor(() =>
      expect(mapApi.animateCamera).toHaveBeenCalledWith(
        expect.objectContaining({ center: { latitude: 48.8, longitude: 2.3 }, heading: 45, pitch: 65, zoom: 15 }),
        { duration: 450 },
      ),
    );
    mapApi.animateCamera.mockClear();
    fireEvent.click(screen.getByLabelText("Recentrer la carte sur ma position"));
    expect(mapApi.animateCamera).toHaveBeenCalled();
    fireEvent.click(screen.getAllByText("map-ready")[1]);
    fireEvent.click(screen.getAllByText("map-ready")[0]);
    fireEvent.click(screen.getAllByText("user-location")[0]);
    expect(mapApi.animateCamera.mock.calls.length).toBeGreaterThan(1);
  });

  it("mémorise une altitude de caméra et affiche la manœuvre", async () => {
    await openGps();
    camera.current = { altitude: 800 };
    fireEvent.click(screen.getAllByText("region-change")[1]);
    await waitFor(() => expect(mapApi.getCamera).toHaveBeenCalled());
    await emitPosition(48.8, 2.3);
    expect(await screen.findByText(/PROCHAINE MANŒUVRE/)).toBeTruthy();
    await waitFor(() =>
      expect(mapApi.animateCamera).toHaveBeenCalledWith(expect.objectContaining({ altitude: 800 }), { duration: 450 }),
    );
    expect(screen.getByText(/restantes/)).toBeTruthy();
  });
});
