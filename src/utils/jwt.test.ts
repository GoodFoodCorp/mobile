import { describe, expect, it } from "vitest";
import { decodeJwt, hasCourierRole, mapJwtToUser } from "./jwt";

const b64url = (s: string) =>
  Buffer.from(s, "utf8").toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const token = (claims: object) => `${b64url('{"alg":"HS256"}')}.${b64url(JSON.stringify(claims))}.sig`;

describe("decodeJwt", () => {
  it("lit les claims, accents compris", () => {
    expect(decodeJwt(token({ sub: "u1", email: "élodie@x.fr" }))).toMatchObject({ sub: "u1", email: "élodie@x.fr" });
  });

  it.each(["", "abc", "a..c", "a.!!!.c"])("refuse un token illisible (%j)", (bad) => {
    expect(() => decodeJwt(bad)).toThrow("Format de token invalide");
  });
});

describe("mapJwtToUser", () => {
  it("normalise le rôle « user » en Client", () => {
    const u = mapJwtToUser(token({ sub: "u1", email: "marie.dupont@x.fr", role_slugs: ["user"] }));
    expect(u).toMatchObject({ id: "u1", email: "marie.dupont@x.fr", fullName: "Marie.dupont", role: { id: "role_user", name: "Client" } });
  });

  it("met la première lettre du rôle en majuscule", () => {
    expect(mapJwtToUser(token({ sub: "u", email: "a@b.fr", role_slugs: ["LIVREUR"] })).role.name).toBe("Livreur");
  });

  it("retombe sur `roles`, puis sur client", () => {
    expect(mapJwtToUser(token({ sub: "u", email: "a@b.fr", roles: ["admin"] })).role.name).toBe("Admin");
    expect(mapJwtToUser(token({ sub: "u", email: "a@b.fr" })).role.name).toBe("Client");
  });
});

// L'application mobile est réservée aux livreurs.
describe("hasCourierRole", () => {
  it("accepte un livreur, quelle que soit la casse ou le claim", () => {
    expect(hasCourierRole(token({ role_slugs: ["livreur"] }))).toBe(true);
    expect(hasCourierRole(token({ roles: ["LIVREUR"] }))).toBe(true);
    expect(hasCourierRole(token({ role_slugs: ["user"], roles: ["livreur"] }))).toBe(true);
  });

  it("refuse un client, un manager, un admin et l'absence de rôle", () => {
    for (const roles of [["user"], ["manager"], ["admin"], []]) {
      expect(hasCourierRole(token({ role_slugs: roles }))).toBe(false);
    }
    expect(hasCourierRole(token({}))).toBe(false);
  });

  it("refuse un token illisible sans lever d'exception", () => {
    expect(hasCourierRole("garbage")).toBe(false);
    expect(hasCourierRole("")).toBe(false);
  });
});
