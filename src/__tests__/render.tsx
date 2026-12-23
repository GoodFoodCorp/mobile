import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { ThemeProvider } from "../context/ThemeContext";
import type { User } from "../types/auth";

export const testUser: User = {
  id: "u1",
  fullName: "Jean Dupont",
  email: "jean@goodfood.fr",
  phone: "0601020304",
  role: { id: "role_livreur", name: "Livreur" },
  createdAt: "2026-01-01T00:00:00.000Z",
};

/** Rend un élément dans le ThemeProvider (thème clair par défaut). */
export function renderWithTheme(ui: ReactElement) {
  return render(<ThemeProvider>{ui}</ThemeProvider>);
}

/** Laisse les promesses en attente (effets de chargement) se résoudre. */
export const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
