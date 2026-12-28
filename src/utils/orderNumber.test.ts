import { describe, expect, it } from "vitest";
import { orderNumber } from "./orderNumber";

describe("orderNumber", () => {
  it("désigne une commande par la fin de son identifiant, comme le web", () => {
    expect(orderNumber("d3300005-0000-4000-8000-000000002f8b")).toBe("#002F8B");
    expect(orderNumber("d3300005-0000-4000-8000-000000002f8c")).toBe("#002F8C");
    expect(orderNumber("ab")).toBe("#AB");
  });
});
