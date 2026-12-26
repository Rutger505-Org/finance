import { describe, expect, test } from "bun:test";
import { isoDay, parseDay } from "./dates";
import { startOfWeek, weekday } from "./weeks";

describe("weeks", () => {
  test("Monday of the week and the weekday, Monday = 0", () => {
    expect(isoDay(startOfWeek(parseDay("2026-03-16")))).toBe("2026-03-16");
    expect(isoDay(startOfWeek(parseDay("2026-03-22")))).toBe("2026-03-16");
    expect(weekday(parseDay("2026-03-22"))).toBe(6);
    expect(isoDay(startOfWeek(parseDay("1970-01-01")))).toBe("1969-12-29");
  });
});
