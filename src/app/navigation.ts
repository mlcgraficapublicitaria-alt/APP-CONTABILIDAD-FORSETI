export const MONTH_NAMES = [
  "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
  "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
] as const;

// The calendar is deliberately generated instead of cloned year by year. Keep
// historic exercises selectable while opening the next exercise without edits.
export const SUPPORTED_EXERCISES = [2026, 2027] as const;

export function getMonthsForYear(year: number | string) {
  const normalizedYear = Number(year);
  return MONTH_NAMES.map((month) => `${month} ${normalizedYear}`);
}

export const MONTHS_2026 = getMonthsForYear(2026);
export const MONTHS_2027 = getMonthsForYear(2027);
export const SUPPORTED_MONTHS = SUPPORTED_EXERCISES.flatMap(getMonthsForYear);

export function getYearFromMonth(month: string) {
  const year = Number(month.trim().split(/\s+/).at(-1));
  return Number.isInteger(year) ? year : null;
}

export function isSupportedMonth(month: string) {
  return SUPPORTED_MONTHS.includes(month.trim().toUpperCase());
}

/**
 * Canonicalise untrusted `mes` query values before any Sheets read.  A stale
 * bookmark must resolve to a supported exercise instead of reaching SSR with
 * an unsupported Google Sheets tab.
 */
export function resolveSupportedMonth(month?: string | null) {
  const normalizedMonth = typeof month === "string" ? month.trim().toUpperCase() : "";
  return isSupportedMonth(normalizedMonth) ? normalizedMonth : getDefaultMonthLabel();
}

export function getCurrentMonthLabel() {
  const today = new Date();
  return `${MONTH_NAMES[today.getMonth()]} ${today.getFullYear()}`;
}

export function getDefaultMonthLabel() {
  const currentMonth = getCurrentMonthLabel();
  return isSupportedMonth(currentMonth) ? currentMonth : getMonthsForYear(SUPPORTED_EXERCISES.at(-1) ?? new Date().getFullYear())[0];
}

export const SECTIONS = [
  { id: "mes", label: "RESUMEN DEL MES" },
  { id: "historial", label: "RESÚMENES ANUALES" },
  { id: "herramientas", label: "HERRAMIENTAS" },
];

export const TOOLS = [
  {
    id: "cierres-trimestres-autonomo",
    label: "CIERRES TRIMESTRES AUTONOMO",
    title: "CIERRES TRIMESTRES AUTONOMO",
    description: "Preparar, conciliar y revisar cierres trimestrales dentro de FORSETI, sin presentación automática ante la AEAT.",
    href: "/forseti/cierres-trimestres-autonomo",
  },
  {
    id: "horas-auditoria",
    label: "Auditoría de horas",
    title: "Comparador de horas",
    description: "Revisar diferencias por día, tramos y total antes de aplicar cambios sobre la hoja de horas del ejercicio seleccionado.",
    href: "/forseti/horas-auditoria",
  },
  {
    id: "facturacion",
    label: "Facturación",
    title: "Generador de facturas",
    description: "Crear facturas desde formulario, calcular base, IVA e IRPF y preparar el documento para imprimir o guardar.",
    href: "/facturacion",
  },
  {
    id: "presupuestos",
    label: "Presupuestos",
    title: "Generador de presupuestos",
    description: "Crear presupuestos desde formulario, calcular base, IVA e IRPF y preparar el documento para imprimir o guardar.",
    href: "/presupuestos",
  },
  {
    id: "gastos",
    label: "Recopilación de gastos",
    title: "Archivo mensual de gastos",
    description: "Guardar facturas y justificantes por mes, descargarlos juntos o enviarlos por correo.",
    href: "/gastos",
  },
];
