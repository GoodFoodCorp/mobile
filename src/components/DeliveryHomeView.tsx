import { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import { backgroundLocationService } from "../services/backgroundLocationService";
import { deliveryService } from "../services/deliveryService";
import { courierService } from "../services/courierService";
import { registerCourierPushToken } from "../services/pushRegistration";
import { useAvailableDeliveriesSocket } from "../hooks/useAvailableDeliveriesSocket";
import { useTheme } from "../context/ThemeContext";
import { User } from "../types/auth";
import { AvailableDelivery } from "../types/delivery";
import SectionHeader from "./SectionHeader";
import { deliveryHomeStyles as styles } from "../styles/deliveryHome.styles";
import { orderNumber } from "../utils/orderNumber";

interface DeliveryHomeViewProps {
  user: User;
}

export default function DeliveryHomeView({ user }: DeliveryHomeViewProps) {
  const [isOnline, setIsOnline] = useState(false);
  const [deliveries, setDeliveries] = useState<AvailableDelivery[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const router = useRouter();
  const { colors } = useTheme();

  // Récupération des commandes réelles depuis l'API
  const fetchOrders = useCallback(async () => {
    try {
      // Position du livreur pour trier par proximité ; sans elle, liste simple.
      let near: { lat: number; lng: number } | undefined;
      try {
        // Jamais d'attente infinie : sans position sous 3 s, liste simple.
        const timeout = new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), 3000),
        );
        const position = await Promise.race([
          Location.getLastKnownPositionAsync().then(
            (last) =>
              last ??
              Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Balanced,
              }),
          ),
          timeout,
        ]);
        if (!position) throw new Error("position indisponible");
        near = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        // Le serveur garde la dernière position (courses proches, notifications).
        courierService
          .setLocation(near.lat, near.lng)
          .catch(() => undefined);
      } catch {
        near = undefined;
      }
      const data = await deliveryService.getAvailableDeliveries(near);
      setDeliveries(Array.isArray(data) ? data : []);
    } catch (error: any) {
      console.error("Erreur récupération commandes prêtes :", error);
    }
  }, []);

  useEffect(() => {
    if (isOnline) {
      setLoading(true);
      void fetchOrders().finally(() => setLoading(false));
    }
  }, [isOnline, fetchOrders]);

  // Le statut « en ligne » vient du serveur (isAvailable du profil coursier).
  useEffect(() => {
    courierService
      .getProfile()
      .then((profile) => setIsOnline(profile.isAvailable))
      .catch(() => undefined);
  }, []);

  // Token push enregistré dès que le livreur est en ligne.
  useEffect(() => {
    if (isOnline) registerCourierPushToken().catch(() => undefined);
  }, [isOnline]);

  // Nouvelles commandes en temps réel.
  useAvailableDeliveriesSocket(isOnline, fetchOrders);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchOrders();
    setRefreshing(false);
  };

  // Toggle du statut en ligne
  const handleToggleOnline = async (value: boolean) => {
    setIsOnline(value);
    try {
      await courierService.setAvailability(value);
    } catch (error: any) {
      setIsOnline(!value);
      Alert.alert(
        "Erreur",
        error.message || "Impossible de changer votre statut.",
      );
      return;
    }
    if (value) {
      const ok = await backgroundLocationService.startTracking();
      if (!ok) {
        Alert.alert(
          "Autorisation requise",
          'Veuillez activer la localisation "Toujours autoriser" dans vos réglages pour recevoir des commandes.',
        );
      }
      void fetchOrders();
    } else {
      await backgroundLocationService.stopTracking();
      setDeliveries([]);
    }
  };

  // L'ordre vient du serveur : les courses les plus proches du livreur d'abord.
  const sortedDeliveries = deliveries;

  const handleAcceptDelivery = async (delivery: AvailableDelivery) => {
    try {
      await deliveryService.acceptDelivery(delivery.id);
      Alert.alert(
        "Course acceptée !",
        "Rendez-vous au restaurant pour récupérer la commande.",
        [
          {
            text: "Voir la course",
            onPress: () =>
              router.push({
                pathname: "/delivery",
                params: { deliveryId: delivery.id },
              }),
          },
        ],
      );
      void fetchOrders();
    } catch (error: any) {
      Alert.alert(
        "Erreur",
        error.message || "Impossible de prendre en charge cette course.",
      );
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* En-tête */}
      <View style={[styles.statusHeader, { backgroundColor: colors.primary }]}>
        <SafeAreaView edges={["top"]}>
          <View style={styles.statusTopRow}>
            <View>
              <Text
                style={[styles.greetingText, { color: colors.accentLight }]}
              >
                Espace Coursier
              </Text>
              <Text style={[styles.driverName, { color: colors.white }]}>
                {user.fullName}
              </Text>
            </View>

            <View style={styles.onlineToggleWrapper}>
              <View
                style={[
                  styles.statusDot,
                  isOnline ? styles.statusDotOnline : styles.statusDotOffline,
                ]}
              />
              <Text style={styles.statusLabelText}>
                {isOnline ? "En ligne" : "Hors ligne"}
              </Text>
              <Switch
                value={isOnline}
                onValueChange={handleToggleOnline}
                trackColor={{ false: "#7f8c8d", true: "#27ae60" }}
                thumbColor="#ffffff"
              />
            </View>
          </View>
        </SafeAreaView>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
          />
        }
      >
        {isOnline ? (
          <>
            <SectionHeader title="Commandes prêtes à livrer" />

            {loading ? (
              <ActivityIndicator
                size="large"
                color={colors.primary}
                style={{ marginTop: 30 }}
              />
            ) : sortedDeliveries.length === 0 ? (
              <View
                style={{
                  alignItems: "center",
                  marginTop: 40,
                  paddingHorizontal: 20,
                }}
              >
                <Ionicons
                  name="bicycle-outline"
                  size={40}
                  color={colors.textSecondary}
                />
                <Text
                  style={{
                    color: colors.textDark,
                    fontWeight: "bold",
                    marginTop: 10,
                    fontSize: 16,
                  }}
                >
                  Aucune commande prête
                </Text>
                <Text
                  style={{
                    color: colors.textSecondary,
                    textAlign: "center",
                    marginTop: 4,
                  }}
                >
                  Tirez vers le bas pour actualiser ou restez connecté.
                </Text>
              </View>
            ) : (
              sortedDeliveries.map((delivery) => {
                // Rémunération calculée par le serveur, pourboire inclus
                const courierFee = (
                  (delivery.courierFeeCents + delivery.tipCents) /
                  100
                ).toFixed(2);

                return (
                  <View
                    key={delivery.id}
                    style={[
                      styles.orderCard,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.orderCardHeader}>
                      <Text style={styles.orderNumber}>
                        {orderNumber(delivery.orderId)}
                      </Text>
                      <View style={styles.earningsTag}>
                        <Text style={styles.earningsText}>+{courierFee} €</Text>
                      </View>
                    </View>

                    {/* Adresse de destination */}
                    <View style={styles.routeStep}>
                      <Ionicons
                        name="location-outline"
                        size={18}
                        color={colors.accent}
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.routeStepText,
                            { color: colors.textDark, fontWeight: "600" },
                          ]}
                        >
                          Retrait au restaurant
                        </Text>
                        <Text
                          style={[
                            styles.routeStepSub,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {delivery.pickup.address}
                        </Text>
                        <Text
                          style={[
                            styles.routeStepSub,
                            { color: colors.textSecondary, fontSize: 11 },
                          ]}
                        >
                          Adresse du client visible après acceptation
                        </Text>
                      </View>
                    </View>

                    {/* Pied de carte */}
                    <View style={styles.orderFooter}>
                      <View style={styles.orderFooterInfo}>
                        <Text style={styles.orderDistanceMeta}>
                          Trajet : {delivery.distanceKm.toFixed(1)} km
                        </Text>
                        {delivery.estimatedDeliveryTime ? (
                          <Text
                            style={[styles.orderDistanceMeta, { fontSize: 11 }]}
                          >
                            Livraison estimée à{" "}
                            {new Date(
                              delivery.estimatedDeliveryTime,
                            ).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </Text>
                        ) : null}
                      </View>

                      <TouchableOpacity
                        style={styles.acceptBtn}
                        onPress={() => handleAcceptDelivery(delivery)}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.acceptBtnText}>
                          Prendre en charge
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </>
        ) : (
          <View style={styles.offlinePlaceholder}>
            <Ionicons
              name="moon-outline"
              size={48}
              color={colors.textSecondary}
            />
            <Text style={styles.offlineTitle}>
              Vous êtes actuellement hors ligne
            </Text>
            <Text style={styles.offlineSubtitle}>
              Activez le switch en haut pour vous rendre disponible et recevoir
              des commandes en direct.
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}
