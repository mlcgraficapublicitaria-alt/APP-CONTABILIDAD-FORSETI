import { describe, expect, it } from "vitest";
import { isValidSpanishTaxId, parseCompleteClientEdit } from "./validation";

const valid = { id: "client_1", legalName: "Quimimax S.L.", taxId: "B12345674", addressLine1: "Calle Mayor 10", postalCode: "02001", city: "Albacete", country: "España", email: "admin@quimimax.es", addressLine2: "", province: "Albacete", phone: "", notes: "" };

describe("operación canónica client-update", () => {
  it("acepta una ficha completa y normaliza campos", () => {
    expect(parseCompleteClientEdit({ ...valid, taxId: " b12345674 ", email: "ADMIN@QUIMIMAX.ES" })).toMatchObject({ taxId: "B12345674", email: "admin@quimimax.es", addressLine2: null });
  });
  it("rechaza actualizaciones parciales", () => {
    const { email: _email, ...partial } = valid;
    expect(() => parseCompleteClientEdit(partial)).toThrow("no se admiten actualizaciones parciales");
  });
  it("rechaza NIF, dirección y email inválidos", () => {
    expect(() => parseCompleteClientEdit({ ...valid, taxId: "B12345670" })).toThrow("NIF/CIF/NIE");
    expect(() => parseCompleteClientEdit({ ...valid, addressLine1: "Sin número" })).toThrow("dirección fiscal");
    expect(() => parseCompleteClientEdit({ ...valid, email: "quimimax.example" })).toThrow("email");
  });
  it("valida NIF, NIE y CIF españoles", () => {
    expect(isValidSpanishTaxId("47078608T")).toBe(true);
    expect(isValidSpanishTaxId("X0000000T")).toBe(true);
    expect(isValidSpanishTaxId("B12345674")).toBe(true);
  });
});
