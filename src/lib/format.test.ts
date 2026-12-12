import { describe, expect, test } from "bun:test";
import { parseDay } from "./finance/dates";
import { dateRange, dateRangeLong, dayRangeLabel, outingLabel, periodLabel } from "./format";

const range = (from: string, to: string) => [parseDay(from), parseDay(to)] as const;
// Intl may put thin or no-break spaces around the dash.
const plain = (text: string) => text.replace(/[\u2009\u202f\u00a0]/g, " ");

describe("date ranges", () => {
  test("within a month", () => {
    expect(plain(dateRange(...range("2026-10-17", "2026-10-21")))).toBe("17–21 okt");
    expect(plain(dateRangeLong(...range("2026-10-17", "2026-10-21")))).toBe("za 17 – wo 21 okt 2026");
  });

  test("across months and years", () => {
    expect(plain(dateRange(...range("2026-10-31", "2026-11-03")))).toBe("31 okt – 3 nov");
    expect(plain(dateRangeLong(...range("2026-12-31", "2027-01-02")))).toBe("do 31 dec 2026 – za 2 jan 2027");
  });

  test("a single day", () => {
    expect(dateRange(...range("2026-10-17", "2026-10-17"))).toBe("17 okt");
  });
});

describe("day range label", () => {
  const today = parseDay("2026-12-06");
  const label = (from: string, to: string) => plain(dayRangeLabel(...range(from, to), today));

  test("without the year in this year, with it otherwise", () => {
    expect(label("2026-11-14", "2026-11-17")).toBe("14–17 nov");
    expect(label("2026-10-31", "2026-11-03")).toBe("31 okt – 3 nov");
    expect(label("2025-11-14", "2025-11-17")).toBe("14–17 nov 2025");
    expect(label("2026-12-30", "2027-01-02")).toBe("30 dec 2026 – 2 jan 2027");
  });
});

describe("period label", () => {
  const today = parseDay("2026-12-06");
  const label = (from: string, to: string) => {
    const [start, end] = range(from, to);
    return plain(periodLabel({ start, end }, today));
  };

  test("within this year", () => {
    expect(label("2026-11-15", "2026-12-14")).toBe("15 nov – 14 dec");
  });

  test("with the year when it isn't this year", () => {
    expect(label("2026-12-15", "2027-01-14")).toBe("15 dec 2026 – 14 jan 2027");
    expect(label("2025-10-15", "2025-11-14")).toBe("15 okt – 14 nov 2025");
  });

  test("a calendar month", () => {
    expect(label("2026-12-01", "2026-12-31")).toBe("december 2026");
    expect(label("2027-02-01", "2027-02-28")).toBe("februari 2027");
  });
});

describe("outing label", () => {
  const outing = { id: 3, name: "Quiz Night", date: "2026-03-10", known: true, sharedName: false };

  test("just the name when it's the only one with that name", () => {
    expect(outingLabel(outing)).toBe("Quiz Night");
  });

  test("with the date when the name is shared", () => {
    expect(outingLabel({ ...outing, sharedName: true })).toBe("Quiz Night · 10 mrt 26");
    expect(outingLabel({ ...outing, sharedName: true, date: null })).toBe("Quiz Night · zonder datum");
  });

  test("unknown id", () => {
    expect(outingLabel({ ...outing, name: "#3", known: false })).toBe("Onbekend uitje #3");
  });
});
