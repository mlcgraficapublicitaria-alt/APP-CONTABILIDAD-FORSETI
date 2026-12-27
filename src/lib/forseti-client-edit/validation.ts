export type CompleteClientEdit = {
  id: string;
  legalName: string;
  taxId: string;
  addressLine1: string;
  addressLine2: string | null;
  postalCode: string;
  city: string;
  province: string | null;
  country: string;
  email: string;
  phone: string | null;
  notes: string | null;
};

type RawClientEdit = Partial<Record<keyof CompleteClientEdit, unknown>>;

const NIF_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
const CIF_CONTROL_LETTERS = "JABCDEFGHI";
const COMPLETE_FIELDS = ["id", "legalName", "taxId", "addressLine1", "addressLine2", "postalCode", "city", "province", "country", "email", "phone", "notes"] as const;
const REQUIRED = ["id", "legalName", "taxId", "addressLine1", "postalCode", "city", "country", "email"] as const;

function stringValue(value: unknown): string | null {
  return typeof value === "string" ? value.trim() : null;
}

function nullableText(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  const normalized = stringValue(value);
  if (!normalized || normalized.length > 500 || /[\r\n]/.test(normalized)) throw new Error(`El campo ${field} no es válido.`);
  return normalized;
}

export function isValidSpanishTaxId(value: string) {
  const taxId = value.replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{8}[A-Z]$/.test(taxId)) return taxId[8] === NIF_LETTERS[Number(taxId.slice(0, 8)) % 23];
  if (/^[XYZ]\d{7}[A-Z]$/.test(taxId)) {
    const prefix = { X: "0", Y: "1", Z: "2" }[taxId[0]];
    return taxId[8] === NIF_LETTERS[Number(`${prefix}${taxId.slice(1, 8)}`) % 23];
  }
  if (!/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(taxId)) return false;
  const digits = taxId.slice(1, 8);
  const sum = [...digits].reduce((total, digit, index) => {
    const number = Number(digit);
    if (index % 2 === 0) return total + Math.floor((number * 2) / 10) + ((number * 2) % 10);
    return total + number;
  }, 0);
  const control = (10 - (sum % 10)) % 10;
  const letter = taxId[0];
  const supplied = taxId[8];
  if ("PQRSNW".includes(letter)) return supplied === CIF_CONTROL_LETTERS[control];
  if ("ABEH".includes(letter)) return supplied === String(control);
  return supplied === String(control) || supplied === CIF_CONTROL_LETTERS[control];
}

export function parseCompleteClientEdit(input: RawClientEdit): CompleteClientEdit {
  for (const field of COMPLETE_FIELDS) {
    if (!(field in input)) throw new Error(`La edición debe incluir el campo ${field}; no se admiten actualizaciones parciales.`);
  }
  const values = Object.fromEntries(Object.entries(input).map(([key, value]) => [key, stringValue(value)]));
  for (const field of REQUIRED) {
    const value = values[field];
    if (!value || value.length > 160 || /[\r\n]/.test(value)) throw new Error(`El campo ${field} es obligatorio y no es válido.`);
  }
  const legalName = values.legalName!;
  const taxId = values.taxId!.replace(/[\s-]/g, "").toUpperCase();
  const addressLine1 = values.addressLine1!;
  const postalCode = values.postalCode!;
  const city = values.city!;
  const country = values.country!;
  const email = values.email!.toLowerCase();
  if (legalName.length < 2 || !/[\p{L}\p{N}]/u.test(legalName)) throw new Error("El titular no es válido.");
  if (!isValidSpanishTaxId(taxId)) throw new Error("El NIF/CIF/NIE no es válido.");
  if (addressLine1.length < 5 || !/\d/.test(addressLine1)) throw new Error("La dirección fiscal no es válida.");
  if (!/^\d{5}$/.test(postalCode)) throw new Error("El código postal debe contener cinco dígitos.");
  if (city.length < 2 || country.length < 2) throw new Error("La localidad y el país son obligatorios.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(email) || email.length > 254) throw new Error("El email no es válido.");
  return {
    id: values.id!, legalName, taxId, addressLine1, postalCode, city, country, email,
    addressLine2: nullableText(input.addressLine2, "addressLine2"),
    province: nullableText(input.province, "province"),
    phone: nullableText(input.phone, "phone"),
    notes: nullableText(input.notes, "notes"),
  };
}
