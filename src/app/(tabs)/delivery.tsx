import { useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Modal,
  RefreshControl,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import MapView, { Marker, Polyline } from "react-native-maps";
import * as Location from "expo-location";
import { io, Socket } from "socket.io-client";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { API_BASE_URL } from "../../services/api";
import { deliveryService } from "../../services/deliveryService";
import DeliveryListView from "../../components/DeliveryListView";
import { DeliveryDetail } from "../../types/delivery";
import { useTheme } from "../../context/ThemeContext";
import { subscreenStyles as styles } from "../../styles/subscreens.styles";

type Coordinate = {
  latitude: number;
  longitude: number;
};

type RouteStep = {
  distance: number;
  duration: number;
  name?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
    location?: [number, number];
  };
};

const toRadians = (value: number) => (value * Math.PI) / 180;
const TOKEN_STORAGE_KEY = "@goodfood_auth_token";
const PICKUP_RADIUS_METERS = 100;
// Repli pour les livraisons créées avant l'enregistrement du frais côté serveur
const DEFAULT_COURIER_FEE_EUR = 4.5;
const ROUTE_COLOR = "#1677ff";
const ROUTE_OUTLINE_COLOR = "#ffffff";
const HANDOVER_CODE_LENGTH = 4;

/** Traduit les erreurs du Delivery-service sur le code de remise. */
function translateHandoverError(message?: string): string {
  if (!message) return "Impossible de valider la livraison.";
  const wrongCode = message.match(/wrong handover code \((\d+) attempt/);
  if (wrongCode) {
    const left = Number(wrongCode[1]);
    if (left === 0) {
      return "Code incorrect. La course est maintenant bloquée : contactez le support.";
    }
    return `Code incorrect. ${left} essai${left > 1 ? "s" : ""} restant${left > 1 ? "s" : ""}.`;
  }
  if (message.startsWith("too many wrong codes")) {
    return "Trop de codes erronés : la course est bloquée. Contactez le support.";
  }
  return message;
}

function getDistanceInMeters(from: Coordinate, to: Coordinate) {
  const earthRadius = 6371000;
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const latitude1 = toRadians(from.latitude);
  const latitude2 = toRadians(to.latitude);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitude1) *
      Math.cos(latitude2) *
      Math.sin(longitudeDelta / 2) ** 2;

  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getBearing(from: Coordinate, to: Coordinate) {
  const latitude1 = toRadians(from.latitude);
  const latitude2 = toRadians(to.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const y = Math.sin(longitudeDelta) * Math.cos(latitude2);
  const x =
    Math.cos(latitude1) * Math.sin(latitude2) -
    Math.sin(latitude1) * Math.cos(latitude2) * Math.cos(longitudeDelta);
  return (Math.atan2(y, x) * 180) / Math.PI + 360;
}

function formatDistance(distanceInMeters: number) {
  return distanceInMeters < 1000
    ? `${Math.round(distanceInMeters)} m`
    : `${(distanceInMeters / 1000).toFixed(1)} km`;
}

function getManeuverLabel(step: RouteStep) {
  const modifier = step.maneuver?.modifier;
  const labels: Record<string, string> = {
    depart: "Démarrez",
    arrive: "Vous êtes arrivé",
    turn: "Tournez",
    merge: "Insérez-vous",
    fork: "Prenez la bifurcation",
    roundabout: "Prenez le rond-point",
    rotary: "Prenez le rond-point",
    continue: "Continuez",
    "new name": "Continuez",
  };
  const directions: Record<string, string> = {
    left: "à gauche",
    right: "à droite",
    straight: "tout droit",
    "slight left": "légèrement à gauche",
    "slight right": "légèrement à droite",
    "sharp left": "fortement à gauche",
    "sharp right": "fortement à droite",
  };
  const action = labels[step.maneuver?.type ?? ""] ?? "Continuez";
  const direction = modifier ? ` ${directions[modifier] ?? modifier}` : "";
  const street = step.name ? ` sur ${step.name}` : "";
  return `${action}${direction}${street}`;
}

export default function DeliveryScreen() {
  const params = useLocalSearchParams<{ deliveryId?: string }>();

  return params.deliveryId ? (
    <DeliveryDetailView
      key={params.deliveryId}
      deliveryId={params.deliveryId}
    />
  ) : (
    <DeliveryListView />
  );
}

function DeliveryDetailView({ deliveryId }: { deliveryId: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const goToList = () => router.setParams({ deliveryId: undefined });

  const [delivery, setDelivery] = useState<DeliveryDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentLocation, setCurrentLocation] = useState<Coordinate | null>(
    null,
  );
  const [currentHeading, setCurrentHeading] = useState<number | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<Coordinate[]>([]);
  const [routeDistance, setRouteDistance] = useState<number | null>(null);
  const [routeDuration, setRouteDuration] = useState<number | null>(null);
  const [routeSteps, setRouteSteps] = useState<RouteStep[]>([]);
  const [nextStep, setNextStep] = useState<RouteStep | null>(null);
  const [nextStepDistance, setNextStepDistance] = useState<number | null>(null);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isCodeModalVisible, setIsCodeModalVisible] = useState(false);
  const [handoverCode, setHandoverCode] = useState("");
  const [handoverError, setHandoverError] = useState<string | null>(null);
  const [isNorthUp, setIsNorthUp] = useState(false);
  const [mapType, setMapType] = useState<"standard" | "satellite">("standard");
  const mapRef = useRef<MapView>(null);

  const fetchDelivery = useCallback(async (id: string, silent = false) => {
    if (!silent) setLoading(true);
    setLoadError(null);
    try {
      const data = await deliveryService.getDeliveryById(id);
      setDelivery(data);
    } catch (err: any) {
      console.error("Erreur chargement livraison :", err);
      setLoadError(err.message || "Impossible de charger la livraison.");
    } finally {
      setLoading(false);
    }
  }, []);

  const reloadDelivery = useCallback(
    (silent: boolean) => fetchDelivery(deliveryId, silent),
    [deliveryId, fetchDelivery],
  );

  // Chargement initial (avec spinner)
  useEffect(() => {
    void reloadDelivery(false);
  }, [reloadDelivery]);

  // Rafraîchissement silencieux quand l'onglet reprend le focus
  const isFirstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (isFirstFocus.current) {
        isFirstFocus.current = false;
        return;
      }
      void reloadDelivery(true);
    }, [reloadDelivery]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await reloadDelivery(true);
    setRefreshing(false);
  }, [reloadDelivery]);

  useEffect(() => {
    let subscription: Location.LocationSubscription | null = null;
    let trackingSocket: Socket | null = null;
    let cancelled = false;

    const startLocationWatch = async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (cancelled) return;
      if (status !== "granted") {
        setLocationError("Autorisez la localisation pour activer le guidage.");
        return;
      }

      const token = await AsyncStorage.getItem(TOKEN_STORAGE_KEY);
      if (token) {
        trackingSocket = io(`${API_BASE_URL}/tracking`, {
          auth: { token },
          transports: ["websocket"],
        });
      }

      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          distanceInterval: 10,
          timeInterval: 3000,
        },
        (location) => {
          setCurrentLocation({
            latitude: location.coords.latitude,
            longitude: location.coords.longitude,
          });
          if (
            typeof location.coords.heading === "number" &&
            location.coords.heading >= 0
          ) {
            setCurrentHeading(location.coords.heading);
          }
          if (trackingSocket?.connected && delivery) {
            trackingSocket.emit("position:update", {
              deliveryId: delivery._id,
              lat: location.coords.latitude,
              lng: location.coords.longitude,
            });
          }
          setLocationError(null);
        },
      );
    };

    startLocationWatch().catch((error) => {
      console.error("Erreur suivi position :", error);
      setLocationError("Position indisponible pour le moment.");
    });

    return () => {
      cancelled = true;
      subscription?.remove();
      trackingSocket?.disconnect();
    };
  }, [delivery]);

  // Étape 1 : Retrait restaurant
  const handlePickup = async () => {
    if (!delivery) return;
    if (!isCloseToPickup) {
      Alert.alert(
        "Vous êtes encore trop loin",
        pickupDistance !== null
          ? `Approchez-vous à moins de ${PICKUP_RADIUS_METERS} m du restaurant. Distance actuelle : ${formatDistance(pickupDistance)}.`
          : "Autorisez la localisation pour confirmer votre arrivée au restaurant.",
      );
      return;
    }
    setActionLoading(true);
    try {
      const updated = await deliveryService.pickupDelivery(delivery._id);
      setDelivery(updated);
      Alert.alert("Super !", "Commande récupérée. En route vers le client !");
    } catch (error: any) {
      Alert.alert(
        "Erreur",
        error.message || "Impossible de valider le retrait.",
      );
    } finally {
      setActionLoading(false);
    }
  };

  // Étape 2 : Dépôt chez le client, validé par son code de remise
  const openDropoffModal = () => {
    setHandoverCode("");
    setHandoverError(null);
    setIsCodeModalVisible(true);
  };

  const handleDropoff = async () => {
    if (!delivery || handoverCode.length !== HANDOVER_CODE_LENGTH) return;
    setActionLoading(true);
    setHandoverError(null);
    try {
      await deliveryService.dropoffDelivery(delivery._id, handoverCode);
      setIsCodeModalVisible(false);
      Alert.alert("Course terminée ! 🎉", "La livraison a bien été validée.", [
        {
          text: "Retour à l’accueil",
          onPress: () => {
            setDelivery(null);
            goToList();
            router.replace("/");
          },
        },
      ]);
    } catch (error: any) {
      // La modale reste ouverte : le livreur peut corriger le code.
      setHandoverCode("");
      setHandoverError(translateHandoverError(error.message));
    } finally {
      setActionLoading(false);
    }
  };

  // Aucun coursier en livraison
  const isPickedUp = delivery
    ? delivery.status === "PICKED_UP" || delivery.status === "IN_TRANSIT"
    : false;
  const destination = isPickedUp ? delivery?.dropoff : delivery?.pickup;
  const destinationCoordinate = destination
    ? {
        latitude: destination.lat,
        longitude: destination.lng,
      }
    : null;
  const mapCenter = currentLocation ?? destinationCoordinate;
  const remainingDistance =
    currentLocation && destinationCoordinate
      ? getDistanceInMeters(currentLocation, destinationCoordinate)
      : null;
  const destinationBearing =
    currentLocation && destinationCoordinate
      ? Math.round(getBearing(currentLocation, destinationCoordinate) % 360)
      : null;
  const pickupCoordinate = delivery
    ? { latitude: delivery.pickup.lat, longitude: delivery.pickup.lng }
    : null;
  const pickupDistance =
    currentLocation && pickupCoordinate
      ? getDistanceInMeters(currentLocation, pickupCoordinate)
      : null;
  const isCloseToPickup =
    isPickedUp ||
    (pickupDistance !== null && pickupDistance <= PICKUP_RADIUS_METERS);
  const navigationHeading =
    currentHeading ??
    (currentLocation && destinationCoordinate
      ? getBearing(currentLocation, destinationCoordinate)
      : 0);
  const cameraHeading = isNorthUp ? 0 : navigationHeading;
  // Zoom choisi par l'utilisateur (pinch ou boutons), conservé lors des recentrages.
  // Google Maps (Android) utilise `zoom`, Apple Maps (iOS) utilise `altitude`.
  const userZoomRef = useRef<{ zoom?: number; altitude?: number }>({});

  // La carte plein écran peut être démontée pendant qu'un appel natif est en
  // cours (fermeture du guidage) : le module rejette alors la promesse
  // (« Invalid view returned from registry »). On l'ignore au lieu de planter.
  const readCamera = useCallback(async () => {
    try {
      return (await mapRef.current?.getCamera()) ?? null;
    } catch {
      return null;
    }
  }, []);

  const rememberCameraZoom = useCallback(async () => {
    const camera = await readCamera();
    if (!camera) return;
    if (typeof camera.zoom === "number") {
      userZoomRef.current = { zoom: camera.zoom };
    } else if (typeof camera.altitude === "number") {
      userZoomRef.current = { altitude: camera.altitude };
    }
  }, [readCamera]);

  const recenterMap = useCallback(() => {
    const center = currentLocation ?? destinationCoordinate;
    if (!center) return;
    const { zoom, altitude } = userZoomRef.current;
    mapRef.current?.animateCamera(
      {
        center,
        heading: cameraHeading,
        pitch: 65,
        ...(altitude !== undefined
          ? { altitude }
          : { zoom: zoom ?? (currentLocation ? 17 : 14) }),
      },
      { duration: 450 },
    );
  }, [currentLocation, destinationCoordinate, cameraHeading]);

  // direction > 0 : zoom avant, < 0 : zoom arrière
  const changeZoom = useCallback(
    async (direction: 1 | -1) => {
      const camera = await readCamera();
      if (!camera) return;
      if (typeof camera.zoom === "number") {
        const zoom = Math.min(20, Math.max(3, camera.zoom + direction));
        userZoomRef.current = { zoom };
        mapRef.current?.animateCamera({ zoom }, { duration: 250 });
      } else if (typeof camera.altitude === "number") {
        const altitude = Math.max(
          200,
          direction > 0 ? camera.altitude / 2 : camera.altitude * 2,
        );
        userZoomRef.current = { altitude };
        mapRef.current?.animateCamera({ altitude }, { duration: 250 });
      }
    },
    [readCamera],
  );

  useEffect(() => {
    if (!isMapExpanded || !currentLocation) return;
    const timer = setTimeout(() => {
      recenterMap();
    }, 150);

    return () => clearTimeout(timer);
  }, [isMapExpanded, currentLocation, recenterMap]);

  useEffect(() => {
    if (!currentLocation || !destinationCoordinate) {
      setRouteCoordinates([]);
      setRouteDistance(null);
      setRouteDuration(null);
      setRouteSteps([]);
      return;
    }

    const controller = new AbortController();
    const loadRoute = async () => {
      try {
        const coordinates = `${currentLocation.longitude},${currentLocation.latitude};${destinationCoordinate.longitude},${destinationCoordinate.latitude}`;
        const response = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=true`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("route unavailable");

        const data = await response.json();
        const route = data.routes?.[0];
        const geometry = route?.geometry?.coordinates;
        if (!route || !Array.isArray(geometry)) {
          throw new Error("route unavailable");
        }

        setRouteCoordinates(
          geometry.map(([longitude, latitude]: [number, number]) => ({
            latitude,
            longitude,
          })),
        );
        setRouteDistance(route.distance);
        setRouteDuration(route.duration);
        setRouteSteps(route.legs?.[0]?.steps ?? []);
      } catch {
        if (!controller.signal.aborted) {
          setRouteCoordinates([]);
          setRouteDistance(null);
          setRouteDuration(null);
          setRouteSteps([]);
        }
      }
    };

    void loadRoute();
    return () => controller.abort();
  }, [
    currentLocation,
    destinationCoordinate?.latitude,
    destinationCoordinate?.longitude,
  ]);

  useEffect(() => {
    if (!currentLocation || routeSteps.length === 0) {
      setNextStep(null);
      setNextStepDistance(null);
      return;
    }

    const upcomingStep = routeSteps
      .map((step) => {
        const location = step.maneuver?.location;
        if (!location) return null;
        const coordinate = {
          latitude: location[1],
          longitude: location[0],
        };
        return {
          step,
          distance: getDistanceInMeters(currentLocation, coordinate),
        };
      })
      .filter((entry): entry is { step: RouteStep; distance: number } =>
        Boolean(entry && entry.distance > 25),
      )
      .sort((a, b) => a.distance - b.distance)[0];

    setNextStep(upcomingStep?.step ?? null);
    setNextStepDistance(upcomingStep?.distance ?? null);
  }, [currentLocation, routeSteps]);

  if (loading) {
    return (
      <View
        style={[
          styles.container,
          { justifyContent: "center", alignItems: "center" },
        ]}
      >
        <ActivityIndicator size="large" color={colors.textPrimary} />
      </View>
    );
  }

  if (!delivery) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: colors.background }]}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            padding: 20,
          }}
        >
          <Ionicons
            name={loadError ? "alert-circle-outline" : "bicycle-outline"}
            size={60}
            color={loadError ? colors.accent : colors.textSecondary}
          />
          <Text
            style={{
              fontSize: 18,
              fontWeight: "bold",
              color: colors.textDark,
              marginTop: 12,
            }}
          >
            {loadError ? "Erreur de chargement" : "Livraison introuvable"}
          </Text>
          <Text
            style={{
              color: colors.textSecondary,
              textAlign: "center",
              marginTop: 6,
            }}
          >
            {loadError ||
              "Cette livraison n'est plus disponible ou ne vous est pas assignée."}
          </Text>
          {loadError && (
            <TouchableOpacity
              style={[
                styles.actionBtn,
                {
                  width: "80%",
                  marginTop: 20,
                  backgroundColor: colors.primary,
                },
              ]}
              onPress={() => reloadDelivery(false)}
            >
              <Text style={styles.actionBtnText}>Réessayer</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[
              styles.actionBtn,
              {
                width: "80%",
                marginTop: 20,
                backgroundColor: colors.primary,
              },
            ]}
            onPress={goToList}
          >
            <Text style={styles.actionBtnText}>Retour à mes livraisons</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // Le livreur touche les frais et le pourboire, comme annoncé sur l'accueil.
  const estimatedGainEur =
    (delivery.courierFeeCents != null
      ? delivery.courierFeeCents / 100
      : DEFAULT_COURIER_FEE_EUR) +
    (delivery.tipCents ?? 0) / 100;
  const activeDestination = isPickedUp ? delivery.dropoff : delivery.pickup;
  const activeDestinationCoordinate = {
    latitude: activeDestination.lat,
    longitude: activeDestination.lng,
  };

  const activeMapCenter = currentLocation ?? activeDestinationCoordinate;

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textPrimary}
          />
        }
      >
        <TouchableOpacity
          onPress={goToList}
          style={{
            flexDirection: "row",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
          <Text style={{ color: colors.textPrimary, fontWeight: "600" }}>
            Mes livraisons
          </Text>
        </TouchableOpacity>

        {/* Progression visuelle */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text
            style={[
              styles.itemTitle,
              { color: colors.textDark, marginBottom: 12 },
            ]}
          >
            Statut de la course
          </Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <View style={{ alignItems: "center", flex: 1 }}>
              <Ionicons
                name="checkmark-circle"
                size={28}
                color={colors.textPrimary}
              />
              <Text
                style={{ fontSize: 11, color: colors.textDark, marginTop: 4 }}
              >
                Acceptée
              </Text>
            </View>

            <View
              style={{
                height: 2,
                flex: 1,
                backgroundColor: isPickedUp ? colors.primary : colors.border,
              }}
            />

            <View style={{ alignItems: "center", flex: 1 }}>
              <Ionicons
                name={isPickedUp ? "checkmark-circle" : "radio-button-on"}
                size={28}
                color={isPickedUp ? colors.textPrimary : colors.textSecondary}
              />
              <Text
                style={{ fontSize: 11, color: colors.textDark, marginTop: 4 }}
              >
                Récupérée
              </Text>
            </View>

            <View
              style={{ height: 2, flex: 1, backgroundColor: colors.border }}
            />

            <View style={{ alignItems: "center", flex: 1 }}>
              <Ionicons
                name="flag-outline"
                size={26}
                color={colors.textSecondary}
              />
              <Text
                style={{ fontSize: 11, color: colors.textDark, marginTop: 4 }}
              >
                Livrée
              </Text>
            </View>
          </View>
        </View>

        {/* Guidage intégré */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <TouchableOpacity
            style={styles.rowBetween}
            onPress={() => setIsMapExpanded(true)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Ouvrir le mode GPS"
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.itemTitle, { color: colors.textDark }]}>
                {isPickedUp
                  ? "Guidage vers le client"
                  : "Guidage vers le restaurant"}
              </Text>
              <Text
                style={[styles.itemSubtitle, { color: colors.textSecondary }]}
              >
                {activeDestination.address}
              </Text>
            </View>
            <Ionicons
              name={isPickedUp ? "flag-outline" : "restaurant-outline"}
              size={26}
              color={colors.textPrimary}
            />
          </TouchableOpacity>

          <View
            style={{
              height: 340,
              marginTop: 12,
              borderRadius: 12,
              overflow: "hidden",
            }}
          >
            <MapView
              style={{ flex: 1 }}
              initialCamera={{
                center: activeMapCenter,
                pitch: 50,
                heading: cameraHeading,
                zoom: currentLocation ? 16 : 14,
              }}
              showsUserLocation
              showsMyLocationButton
              showsCompass={false}
              rotateEnabled
              pitchEnabled
              mapType={mapType}
              showsBuildings
              loadingEnabled
              onMapReady={() => {
                if (currentLocation) {
                  recenterMap();
                }
              }}
              onPress={() => setIsMapExpanded(true)}
            >
              <Marker
                coordinate={activeDestinationCoordinate}
                title={isPickedUp ? "Adresse de livraison" : "Restaurant"}
                description={activeDestination.address}
                pinColor={colors.primary}
              />
              {currentLocation && (
                <>
                  <Polyline
                    coordinates={
                      routeCoordinates.length > 0
                        ? routeCoordinates
                        : [currentLocation, activeDestinationCoordinate]
                    }
                    strokeColor={ROUTE_OUTLINE_COLOR}
                    strokeWidth={9}
                  />
                  <Polyline
                    coordinates={
                      routeCoordinates.length > 0
                        ? routeCoordinates
                        : [currentLocation, activeDestinationCoordinate]
                    }
                    strokeColor={ROUTE_COLOR}
                    strokeWidth={5}
                  />
                </>
              )}
            </MapView>

            <TouchableOpacity
              style={{
                position: "absolute",
                left: 22,
                right: 22,
                bottom: 16,
                height: 48,
                borderRadius: 12,
                backgroundColor: colors.primary,
                alignItems: "center",
                justifyContent: "center",
                shadowColor: "#000000",
                shadowOpacity: 0.2,
                shadowRadius: 6,
                shadowOffset: { width: 0, height: 3 },
                elevation: 5,
              }}
              onPress={() => setIsMapExpanded(true)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Ouvrir le GPS"
            >
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Ionicons name="navigate" size={20} color={colors.white} />
                <Text
                  style={{
                    color: colors.white,
                    fontSize: 15,
                    fontWeight: "800",
                    marginLeft: 8,
                  }}
                >
                  Ouvrir le GPS
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          <View style={{ marginTop: 12 }}>
            {nextStep && nextStepDistance !== null && (
              <View
                style={{
                  backgroundColor: colors.inputBg,
                  borderRadius: 10,
                  padding: 12,
                  marginBottom: 10,
                }}
              >
                <Text style={[styles.itemTitle, { color: colors.textDark }]}>
                  Prochaine instruction
                </Text>
                <Text style={[styles.itemSubtitle, { color: colors.textDark }]}>
                  {getManeuverLabel(nextStep)} dans{" "}
                  {formatDistance(nextStepDistance)}
                </Text>
              </View>
            )}
            {remainingDistance !== null && destinationBearing !== null ? (
              <Text style={[styles.itemTitle, { color: colors.textDark }]}>
                {routeDistance !== null
                  ? formatDistance(routeDistance)
                  : formatDistance(remainingDistance)}{" "}
                • direction {destinationBearing}°
              </Text>
            ) : (
              <Text
                style={[styles.itemSubtitle, { color: colors.textSecondary }]}
              >
                {locationError || "Recherche de votre position..."}
              </Text>
            )}
            <Text
              style={[styles.itemSubtitle, { color: colors.textSecondary }]}
            >
              Suivez la ligne vers votre prochaine étape.
            </Text>
            {routeDuration !== null && (
              <Text
                style={[styles.itemSubtitle, { color: colors.textSecondary }]}
              >
                Temps estimé : {Math.max(1, Math.round(routeDuration / 60))} min
              </Text>
            )}
          </View>
        </View>

        {/* Étape courante */}
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
          {!isPickedUp
            ? "1. Aller chercher la commande"
            : "2. Livrer chez le client"}
        </Text>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.itemTitle, { color: colors.textDark }]}>
                {!isPickedUp ? "Restaurant" : "Client"}
              </Text>
              <Text
                style={[styles.itemSubtitle, { color: colors.textSecondary }]}
              >
                {!isPickedUp
                  ? delivery.pickup.address
                  : delivery.dropoff.address}
              </Text>
            </View>
          </View>
        </View>

        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            },
          ]}
        >
          <View>
            <Text
              style={[styles.itemSubtitle, { color: colors.textSecondary }]}
            >
              Gain estimé
            </Text>
            <Text
              style={[
                styles.itemTitle,
                { color: colors.textDark, fontSize: 24 },
              ]}
            >
              +{estimatedGainEur.toFixed(2)} €
            </Text>
          </View>
          <Ionicons
            name="wallet-outline"
            size={32}
            color={colors.textPrimary}
          />
        </View>

        {/* Bouton d'action principale selon l'étape */}
        {!isPickedUp ? (
          <TouchableOpacity
            style={[
              styles.actionBtn,
              {
                backgroundColor: isCloseToPickup
                  ? colors.primary
                  : colors.border,
              },
            ]}
            onPress={handlePickup}
            disabled={actionLoading || !isCloseToPickup}
            activeOpacity={0.8}
          >
            {actionLoading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.actionBtnText}>
                {isCloseToPickup
                  ? "J'ai récupéré la commande"
                  : pickupDistance !== null
                    ? `Approchez-vous du restaurant (${formatDistance(pickupDistance)})`
                    : "Localisation nécessaire pour récupérer"}
              </Text>
            )}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: "#27ae60" }]}
            onPress={openDropoffModal}
            disabled={actionLoading}
            activeOpacity={0.8}
          >
            <Text style={styles.actionBtnText}>
              Confirmer la livraison au client
            </Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      <Modal
        visible={isCodeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !actionLoading && setIsCodeModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.codeModalBackdrop}
        >
          <View
            style={[styles.codeModalCard, { backgroundColor: colors.surface }]}
          >
            <Text style={[styles.codeModalTitle, { color: colors.textDark }]}>
              Code de remise
            </Text>
            <Text
              style={[
                styles.codeModalSubtitle,
                { color: colors.textSecondary },
              ]}
            >
              Demandez au client le code à {HANDOVER_CODE_LENGTH} chiffres
              affiché dans son application.
            </Text>
            <TextInput
              value={handoverCode}
              onChangeText={(text) =>
                setHandoverCode(
                  text.replace(/\D/g, "").slice(0, HANDOVER_CODE_LENGTH),
                )
              }
              keyboardType="number-pad"
              maxLength={HANDOVER_CODE_LENGTH}
              autoFocus
              editable={!actionLoading}
              placeholder="••••"
              placeholderTextColor={colors.textSecondary}
              accessibilityLabel="Code de remise du client"
              style={[
                styles.codeInput,
                { backgroundColor: colors.inputBg, color: colors.textDark },
              ]}
            />
            {handoverError ? (
              <Text style={styles.codeError}>{handoverError}</Text>
            ) : null}
            <View style={styles.codeModalActions}>
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  styles.codeModalButton,
                  { backgroundColor: colors.border },
                ]}
                onPress={() => setIsCodeModalVisible(false)}
                disabled={actionLoading}
                activeOpacity={0.8}
              >
                <Text
                  style={[styles.actionBtnText, { color: colors.textDark }]}
                >
                  Annuler
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  styles.codeModalButton,
                  {
                    backgroundColor:
                      handoverCode.length === HANDOVER_CODE_LENGTH
                        ? "#27ae60"
                        : colors.border,
                  },
                ]}
                onPress={handleDropoff}
                disabled={
                  actionLoading || handoverCode.length !== HANDOVER_CODE_LENGTH
                }
                activeOpacity={0.8}
              >
                {actionLoading ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={styles.actionBtnText}>Valider</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={isMapExpanded}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setIsMapExpanded(false)}
      >
        <SafeAreaView
          edges={["top", "bottom"]}
          style={[styles.container, { backgroundColor: colors.background }]}
        >
          <View
            style={[
              styles.topBar,
              {
                backgroundColor: colors.surface,
                borderBottomColor: colors.border,
                minHeight: 68,
                paddingVertical: 6,
              },
            ]}
          >
            <View style={{ flex: 1, marginRight: 12, marginTop: 50 }}>
              <Text
                style={[
                  styles.topBarTitle,
                  { color: colors.textDark, fontSize: 17 },
                ]}
                numberOfLines={1}
              >
                {isPickedUp
                  ? "Guidage vers le client"
                  : "Guidage vers le restaurant"}
              </Text>
              <Text
                style={[
                  styles.itemSubtitle,
                  { color: colors.textSecondary, fontSize: 12 },
                ]}
                numberOfLines={1}
              >
                {activeDestination.address}
              </Text>
            </View>
            <TouchableOpacity
              style={[
                styles.backButton,
                {
                  backgroundColor: colors.primary,
                  width: 44,
                  height: 44,
                  zIndex: 10,
                  elevation: 10,
                  marginTop: 50,
                },
              ]}
              onPress={() => setIsMapExpanded(false)}
              accessibilityLabel="Fermer le guidage plein écran"
            >
              <Ionicons name="close" size={28} color={colors.white} />
            </TouchableOpacity>
          </View>

          <View style={{ flex: 1 }}>
            <MapView
              ref={mapRef}
              style={{ flex: 1 }}
              initialCamera={{
                center: activeMapCenter,
                pitch: 65,
                heading: cameraHeading,
                zoom: currentLocation ? 17 : 14,
              }}
              showsUserLocation
              showsMyLocationButton
              showsCompass={false}
              rotateEnabled
              pitchEnabled
              mapType={mapType}
              showsBuildings
              loadingEnabled
              onMapReady={recenterMap}
              onRegionChangeComplete={rememberCameraZoom}
              onUserLocationChange={() => {
                if (isMapExpanded) {
                  recenterMap();
                }
              }}
            >
              <Marker
                coordinate={activeDestinationCoordinate}
                title={isPickedUp ? "Adresse de livraison" : "Restaurant"}
                description={activeDestination.address}
                pinColor={colors.primary}
              />
              {currentLocation && (
                <>
                  <Polyline
                    coordinates={
                      routeCoordinates.length > 0
                        ? routeCoordinates
                        : [currentLocation, activeDestinationCoordinate]
                    }
                    strokeColor={ROUTE_OUTLINE_COLOR}
                    strokeWidth={11}
                  />
                  <Polyline
                    coordinates={
                      routeCoordinates.length > 0
                        ? routeCoordinates
                        : [currentLocation, activeDestinationCoordinate]
                    }
                    strokeColor={ROUTE_COLOR}
                    strokeWidth={6}
                  />
                </>
              )}
            </MapView>

            {nextStep && nextStepDistance !== null && (
              <View
                style={{
                  position: "absolute",
                  top: 12,
                  left: 16,
                  right: 16,
                  backgroundColor: colors.primary,
                  borderRadius: 16,
                  paddingHorizontal: 16,
                  paddingVertical: 13,
                  shadowColor: "#000000",
                  shadowOpacity: 0.22,
                  shadowRadius: 10,
                  shadowOffset: { width: 0, height: 4 },
                  elevation: 7,
                }}
              >
                <Text
                  style={{
                    color: colors.accentLight,
                    fontSize: 12,
                    fontWeight: "800",
                    letterSpacing: 0.2,
                  }}
                >
                  PROCHAINE MANŒUVRE · {formatDistance(nextStepDistance)}
                </Text>
                <Text
                  style={{
                    color: colors.white,
                    fontSize: 18,
                    lineHeight: 23,
                    fontWeight: "800",
                    marginTop: 4,
                  }}
                  numberOfLines={2}
                >
                  {getManeuverLabel(nextStep)}
                </Text>
              </View>
            )}

            <TouchableOpacity
              style={{
                position: "absolute",
                right: 18,
                bottom: 310,
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: colors.surface,
                alignItems: "center",
                justifyContent: "center",
                shadowColor: "#000000",
                shadowOpacity: 0.2,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: 6,
              }}
              onPress={() => changeZoom(1)}
              accessibilityRole="button"
              accessibilityLabel="Zoomer"
            >
              <Ionicons name="add" size={22} color={ROUTE_COLOR} />
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                position: "absolute",
                right: 18,
                bottom: 256,
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: colors.surface,
                alignItems: "center",
                justifyContent: "center",
                shadowColor: "#000000",
                shadowOpacity: 0.2,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: 6,
              }}
              onPress={() => changeZoom(-1)}
              accessibilityRole="button"
              accessibilityLabel="Dézoomer"
            >
              <Ionicons name="remove" size={22} color={ROUTE_COLOR} />
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                position: "absolute",
                right: 18,
                bottom: 190,
                width: 52,
                height: 52,
                borderRadius: 26,
                backgroundColor: colors.surface,
                alignItems: "center",
                justifyContent: "center",
                shadowColor: "#000000",
                shadowOpacity: 0.2,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: 6,
              }}
              onPress={recenterMap}
              disabled={!currentLocation}
              accessibilityRole="button"
              accessibilityLabel="Recentrer la carte sur ma position"
            >
              <Ionicons
                name="navigate"
                size={24}
                color={currentLocation ? ROUTE_COLOR : colors.textSecondary}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                position: "absolute",
                left: 18,
                bottom: 190,
                width: 58,
                height: 58,
                borderRadius: 29,
                backgroundColor: colors.surface,
                alignItems: "center",
                justifyContent: "center",
                shadowColor: "#000000",
                shadowOpacity: 0.2,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: 6,
              }}
              onPress={() =>
                setMapType((currentType) =>
                  currentType === "standard" ? "satellite" : "standard",
                )
              }
              accessibilityRole="button"
              accessibilityLabel={
                mapType === "standard"
                  ? "Activer la vue satellite"
                  : "Revenir à la carte standard"
              }
            >
              <Ionicons
                name={mapType === "standard" ? "layers-outline" : "map-outline"}
                size={25}
                color={colors.textPrimary}
              />
              <Text
                style={{
                  fontSize: 8,
                  fontWeight: "800",
                  color: colors.textPrimary,
                  marginTop: 1,
                }}
              >
                {mapType === "standard" ? "SAT" : "CARTE"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                position: "absolute",
                right: 82,
                bottom: 190,
                width: 52,
                height: 52,
                borderRadius: 26,
                backgroundColor: colors.surface,
                alignItems: "center",
                justifyContent: "center",
                shadowColor: "#000000",
                shadowOpacity: 0.2,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 3 },
                elevation: 6,
              }}
              onPress={() => setIsNorthUp((currentMode) => !currentMode)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={
                isNorthUp
                  ? "Orienter la carte dans le sens de conduite"
                  : "Afficher le nord en haut"
              }
            >
              <Ionicons
                name="compass"
                size={30}
                color={colors.textPrimary}
                style={{
                  transform: [
                    { rotate: `${isNorthUp ? 0 : -navigationHeading}deg` },
                  ],
                }}
              />
              <Text
                style={{
                  position: "absolute",
                  top: 5,
                  fontSize: 9,
                  fontWeight: "800",
                  color: colors.accent,
                }}
              >
                N
              </Text>
            </TouchableOpacity>

            <View
              style={[
                styles.card,
                {
                  position: "absolute",
                  left: 16,
                  right: 16,
                  bottom: 16,
                  marginBottom: 0,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderRadius: 18,
                  padding: 16,
                  shadowColor: "#000000",
                  shadowOpacity: 0.16,
                  shadowRadius: 12,
                  shadowOffset: { width: 0, height: -2 },
                  elevation: 8,
                },
              ]}
            >
              <Text style={[styles.itemTitle, { color: colors.textDark }]}>
                {remainingDistance !== null
                  ? `${routeDistance !== null ? formatDistance(routeDistance) : formatDistance(remainingDistance)} restantes`
                  : "Recherche de votre position..."}
              </Text>
              {routeDuration !== null && (
                <Text
                  style={[styles.itemSubtitle, { color: colors.textSecondary }]}
                >
                  Temps estimé : {Math.max(1, Math.round(routeDuration / 60))}{" "}
                  min
                </Text>
              )}
              <TouchableOpacity
                style={{
                  marginTop: 12,
                  minHeight: 44,
                  borderRadius: 8,
                  backgroundColor: colors.inputBg,
                  alignItems: "center",
                  justifyContent: "center",
                }}
                onPress={() => setIsMapExpanded(false)}
                accessibilityRole="button"
                accessibilityLabel="Quitter le mode GPS"
              >
                <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>
                  Quitter le mode GPS
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
