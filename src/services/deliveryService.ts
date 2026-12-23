import { apiClient } from "./api";
import {
  AvailableDelivery,
  CourierHistory,
  DeliveryDetail,
} from "../types/delivery";

export const deliveryService = {
  /**
   * Récupérer la liste des livraisons disponibles. Avec la position du
   * livreur, le serveur trie les plus proches en premier (rayon maximal,
   * pour ne cacher aucune course).
   */
  async getAvailableDeliveries(near?: {
    lat: number;
    lng: number;
  }): Promise<AvailableDelivery[]> {
    const query = near
      ? `?lat=${near.lat}&lng=${near.lng}&radiusKm=30`
      : "";
    return apiClient<AvailableDelivery[]>(`/api/deliveries/available${query}`, {
      method: "GET",
      requiresAuth: true,
    });
  },

  /** Récupérer les livraisons actives du coursier connecté */
  async getMyDeliveries(): Promise<DeliveryDetail[]> {
    return apiClient<DeliveryDetail[]>(`/api/deliveries/mine`, {
      method: "GET",
      requiresAuth: true,
    });
  },

  /** Gains et courses livrées du coursier connecté */
  async getHistory(): Promise<CourierHistory> {
    return apiClient<CourierHistory>(`/api/deliveries/history`, {
      method: "GET",
      requiresAuth: true,
    });
  },

  /**
   * Accepter la livraison par le coursier
   */
  async acceptDelivery(id: string): Promise<DeliveryDetail> {
    return apiClient<DeliveryDetail>(`/api/deliveries/${id}/accept`, {
      method: "POST",
      requiresAuth: true,
    });
  },

  /**
   * Indiquer que la commande a été récupérée au restaurant
   */
  async pickupDelivery(id: string): Promise<DeliveryDetail> {
    return apiClient<DeliveryDetail>(`/api/deliveries/${id}/pickup`, {
      method: "POST",
      requiresAuth: true,
    });
  },

  /**
   * Valider la remise au client final avec le code à 4 chiffres que le client
   * communique au livreur. Le serveur bloque la course après 5 codes erronés.
   */
  async dropoffDelivery(id: string, code: string): Promise<DeliveryDetail> {
    return apiClient<DeliveryDetail>(`/api/deliveries/${id}/dropoff`, {
      method: "POST",
      body: JSON.stringify({ code }),
      requiresAuth: true,
    });
  },

  /**
   * Récupérer les informations d'une livraison en cours
   */
  async getDeliveryById(id: string): Promise<DeliveryDetail> {
    const response = await apiClient<{ delivery: DeliveryDetail }>(
      `/api/deliveries/${id}`,
      {
        method: "GET",
        requiresAuth: true,
      },
    );
    return response.delivery;
  },
};
