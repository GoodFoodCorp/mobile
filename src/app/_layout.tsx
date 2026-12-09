import { Stack } from "expo-router";
import { AuthProvider } from "../context/AuthContext";
import { ThemeProvider } from "../context/ThemeContext";
import { useEffect } from "react";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";

export function NotificationListener() {
  const router = useRouter();

  useEffect(() => {
    // 1. Réception quand l'app est au premier plan
    const subReceived = Notifications.addNotificationReceivedListener(
      (notification) => {
        console.log("Notification reçue :", notification.request.content);
      },
    );

    // 2. Clic sur la notification par l'utilisateur
    const subResponse = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data;

        if (data?.screen === "delivery") {
          router.push("/delivery");
        } else if (data?.screen === "delivery-home") {
          router.push("/");
        }
      },
    );

    return () => {
      subReceived.remove();
      subResponse.remove();
    };
  }, [router]);

  return null;
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="profile/delivery/vehicleStatus" />
          <Stack.Screen name="profile/delivery/earnings" />
          <Stack.Screen name="profile/personalInfo" />
          <Stack.Screen name="profile/notifications" />
          <Stack.Screen name="profile/security" />
          <Stack.Screen name="profile/preferences" />
        </Stack>
      </AuthProvider>
    </ThemeProvider>
  );
}
