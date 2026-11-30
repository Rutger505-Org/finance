import { describe, expect, test } from "bun:test";
import { bankExportPeriod } from "./bank-export";
import { parseDay } from "./dates";

const day = parseDay;

describe("bankExportPeriod", () => {
  test("from the last booked day through yesterday", () => {
    expect(bankExportPeriod(day("2026-11-20"), day("2026-11-30"))).toEqual({
      from: day("2026-11-20"),
      to: day("2026-11-29"),
    });
  });

  test("last booked yesterday or today: only that day", () => {
    const yesterday = day("2026-11-29");
    expect(bankExportPeriod(yesterday, day("2026-11-30"))).toEqual({ from: yesterday, to: yesterday });
    const today = day("2026-11-30");
    expect(bankExportPeriod(today, today)).toEqual({ from: today, to: today });
  });

  test("nothing booked yet: no period", () => {
    expect(bankExportPeriod(null, day("2026-11-30"))).toBeNull();
  });
});
