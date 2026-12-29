export type VehicleType = "bike" | "ebike" | "scooter" | "car";
export type DeliveryStatus =
  | "UNASSIGNED"
  | "ASSIGNED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "DELIVERED"
  | "CANCELLED";

export interface DeliveryLocation {
  address: string;
  lat: number;
  lng: number;
}

export interface DeliveryDetail {
  _id: string;
  orderId: string;
  customerId: string;
  restaurantId: string;
  livreurId: string | null;
  status: DeliveryStatus;
  pickup: DeliveryLocation;
  dropoff: DeliveryLocation;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  estimatedDeliveryTime: string;
  courierFeeCents?: number | null;
  tipCents?: number;
  createdAt: string;
  updatedAt: string;
}

export interface BecomeDeliveryFormData {
  vehicleType: VehicleType;
  siret: string;
  city: string;
  iban: string;
  drivingLicenseNumber?: string;
  hasBagEquipped: boolean; // Sac isotherme conforme
}

export interface DeliveryTrip {
  id: string;
  orderNumber: string;
  restaurantName: string;
  date: string;
  time: string;
  amount: number;
  tip?: number;
  distanceKm: number;
}

export interface WeeklyEarning {
  day: string;
  amount: number;
}

/**
 * Ce que le Delivery-service montre d'une course avant acceptation
 * (GET /api/deliveries/available) : aucune donnée client, seulement une
 * zone approximative de dépôt. L'adresse exacte arrive une fois acceptée.
 */
export interface AvailableDelivery {
  id: string;
  orderId: string;
  pickup: DeliveryLocation;
  dropoffArea: { lat: number; lng: number };
  distanceKm: number;
  courierFeeCents: number;
  tipCents: number;
  estimatedDeliveryTime: string | null;
  createdAt?: string;
}

export interface CourierHistoryTrip {
  id: string;
  orderId: string;
  pickupAddress: string;
  dropoffAddress: string;
  deliveredAt: string | null;
  amount: number;
}

export interface Withdrawal {
  id: string;
  amount: number;
  ibanMasked: string;
  status: "PENDING" | "PAID";
  requestedAt: string;
  paidAt: string | null;
}

export interface CourierHistory {
  totalEarned: number;
  availableBalance: number;
  withdrawnTotal: number;
  pendingAmount: number;
  minWithdrawal: number;
  completedTrips: number;
  trips: CourierHistoryTrip[];
  ibanMasked: string;
  withdrawals: Withdrawal[];
}
