import { describe, expect, it } from "vitest";
import {
  FORSETI_SHEET_IDS,
  getExerciseFromMonth,
  getForsetiSheetId,
} from "./forseti-sheet-registry";

describe("FORSETI spreadsheet registry", () => {
  it("routes each supported monthly tab to its exercise spreadsheet", () => {
    expect(getForsetiSheetId("MAYO 2026")).toBe(FORSETI_SHEET_IDS[2026]);
    expect(getForsetiSheetId("DICIEMBRE 2027")).toBe(FORSETI_SHEET_IDS[2027]);
  });

  it("rejects a month outside the configured exercises", () => {
    expect(() => getExerciseFromMonth("ENERO 2028")).toThrow("no compatible");
  });
});
