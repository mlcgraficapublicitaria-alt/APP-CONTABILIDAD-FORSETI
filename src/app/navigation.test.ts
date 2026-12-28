import { describe, expect, it } from "vitest";
import { getDefaultMonthLabel, getMonthsForYear, isSupportedMonth, resolveSupportedMonth, SUPPORTED_MONTHS, TOOLS } from "./navigation";

describe("calendario de ejercicios", () => {
  it("preserva 2026 y abre el calendario completo de 2027", () => {
    expect(getMonthsForYear(2026)).toHaveLength(12);
    expect(getMonthsForYear(2027)).toEqual(expect.arrayContaining(["ENERO 2027", "DICIEMBRE 2027"]));
    expect(SUPPORTED_MONTHS).toEqual(expect.arrayContaining(["ENERO 2026", "DICIEMBRE 2026", "ENERO 2027", "DICIEMBRE 2027"]));
    expect(SUPPORTED_MONTHS).toHaveLength(24);
    expect(SUPPORTED_MONTHS.every((month) => / 202[67]$/.test(month))).toBe(true);
  });

  it("acepta solo meses de ejercicios configurados y mantiene un mes por defecto", () => {
    expect(isSupportedMonth("MARZO 2026")).toBe(true);
    expect(isSupportedMonth("MARZO 2027")).toBe(true);
    expect(isSupportedMonth("MARZO 2025")).toBe(false);
    expect(isSupportedMonth(getDefaultMonthLabel())).toBe(true);
  });

  it("falls back safely for stale month queries instead of reaching Google Sheets during SSR", () => {
    const fallback = getDefaultMonthLabel();
    expect(resolveSupportedMonth("ENERO 2023")).toBe(fallback);
    expect(resolveSupportedMonth("ENERO 2028")).toBe(fallback);
    expect(resolveSupportedMonth("  marzo 2026 ")).toBe("MARZO 2026");
  });
});


describe("integración del cierre trimestral en FORSETI", () => {
  it("lo publica dentro de HERRAMIENTAS con el nombre y ruta aprobados", () => {
    expect(TOOLS).toContainEqual(expect.objectContaining({
      id: "cierres-trimestres-autonomo",
      label: "CIERRES TRIMESTRES AUTONOMO",
      title: "CIERRES TRIMESTRES AUTONOMO",
      href: "/forseti/cierres-trimestres-autonomo",
    }));
  });

  it("no crea un acceso raíz independiente", () => {
    const tool = TOOLS.find((item) => item.id === "cierres-trimestres-autonomo");
    expect(tool?.href.startsWith("/forseti/")).toBe(true);
  });
});
