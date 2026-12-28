export const FORSETI_SHEET_IDS = {
  2026: "1C-4g6B4iiQzCuiWiDGi-YyTm1Tm5Z88bIrTOhlKSsQo",
  2027: "1BhDyJvtYlZVkfMDvFUheuMKm7q0oRGbwahVknIBmPUM",
} as const;

export type ForsetiExercise = keyof typeof FORSETI_SHEET_IDS;

export function getExerciseFromMonth(month: string): ForsetiExercise {
  const match = month.trim().match(/(?:^|\s)(20\d{2})$/);
  const year = Number(match?.[1]);
  if (year in FORSETI_SHEET_IDS) return year as ForsetiExercise;
  throw new Error(`Ejercicio de Google Sheets no compatible: ${month}.`);
}

export function getForsetiSheetId(month: string) {
  return FORSETI_SHEET_IDS[getExerciseFromMonth(month)];
}
