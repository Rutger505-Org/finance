import { describe, expect, test } from "bun:test";
import { isoDay, parseDay } from "./dates";
import { periodAt } from "./period";
import {
  amountsPerDay,
  heatLevel,
  heatScale,
  outingCalendar,
  outingHref,
  outingRange,
  outingsInPeriod,
  type OutingSpending,
} from "./outing-calendar";

/** Single-day outing with one spending on its date (or a fixed day when undated). */
const outing = (id: number, date: string | null, total: number, name = `Uitje ${id}`) => ({
  id,
  name,
  date,
  endDate: null,
  spendings: [{ date: date ?? "2026-01-01", amount: total }],
});

const trip = (id: number, date: string, endDate: string, spendings: OutingSpending[], name = `Reis ${id}`) => ({
  id,
  name,
  date,
  endDate,
  spendings,
});

const spent = (date: string, amount: number): OutingSpending => ({ date, amount });

/** Chips per ISO day over the whole grid, as "id:amount". */
const chipsByDay = (calendar: ReturnType<typeof outingCalendar>) =>
  Object.fromEntries(
    calendar.weeks
      .flatMap((w) => w.days)
      .filter((d) => d.outings.length > 0)
      .map((d) => [isoDay(d.day), d.outings.map((o) => `${o.id}:${o.amount}`)]),
  );

/** The calendar month "YYYY-MM" as a termijn (no income). */
const month = (value: string) => periodAt(undefined, parseDay(`${value}-01`));

describe("outing calendar", () => {
  test("a termijn from a pay day: weeks cover it, days outside are flagged and don't count", () => {
    // 15 Nov 2026 is a Sunday, 14 Dec a Monday.
    const period = periodAt({ type: "monthly", day: 15 }, parseDay("2026-12-06"));
    const calendar = outingCalendar(period, [outing(1, "2026-11-14", 500), outing(2, "2026-12-01", 700)]);
    expect(calendar.weeks.map((w) => isoDay(w.start))).toEqual([
      "2026-11-09",
      "2026-11-16",
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
    expect(calendar.weeks[0].days.map((d) => d.inPeriod)).toEqual([false, false, false, false, false, false, true]);
    expect(calendar.weeks.at(-1)!.days.map((d) => d.inPeriod)).toEqual([true, false, false, false, false, false, false]);
    expect(calendar.count).toBe(1);
    expect(calendar.total).toBe(700);
    expect(chipsByDay(calendar)["2026-11-14"]).toEqual(["1:500"]);
  });

  test("month starting on a Monday has no leading days", () => {
    const { weeks } = outingCalendar(month("2026-06"), []);
    expect(weeks.length).toBe(5);
    expect(isoDay(weeks[0].start)).toBe("2026-06-01");
    expect(weeks[0].days.every((d) => d.inPeriod)).toBe(true);
    expect(isoDay(weeks.at(-1)!.days[6].day)).toBe("2026-07-05");
    expect(weeks.at(-1)!.days.map((d) => d.inPeriod)).toEqual([true, true, false, false, false, false, false]);
  });

  test("month starting on a Sunday starts the grid on the Monday before", () => {
    const { weeks } = outingCalendar(month("2026-03"), []);
    expect(weeks.length).toBe(6);
    expect(isoDay(weeks[0].start)).toBe("2026-02-23");
    expect(weeks[0].days.map((d) => d.inPeriod)).toEqual([false, false, false, false, false, false, true]);
    expect(isoDay(weeks.at(-1)!.days[6].day)).toBe("2026-04-05");
  });

  test("days of the adjacent month show, the total counts only the month's own", () => {
    const calendar = outingCalendar(month("2026-03"), [
      outing(1, "2026-02-24", 2500, "Kroegavond"),
      outing(2, "2026-02-26", 3000),
      outing(3, "2026-03-01", 1250),
      outing(4, "2026-01-10", 9999),
    ]);
    const [first] = calendar.weeks;
    expect(first.days.slice(1, 4).map((d) => d.total)).toEqual([2500, 0, 3000]);
    expect(first.days[1].outings.map((o) => o.name)).toEqual(["Kroegavond"]);
    expect(calendar.total).toBe(1250);
    expect(calendar.count).toBe(1);
  });

  test("several outings on a day stack by id; refunds lower the totals", () => {
    const calendar = outingCalendar(month("2026-06"), [
      outing(5, "2026-06-02", 1000),
      outing(2, "2026-06-02", -400),
      outing(3, "2026-06-04", 2050),
    ]);
    const day = calendar.weeks[0].days[1];
    expect(day.outings.map((o) => o.id)).toEqual([2, 5]);
    expect(day.total).toBe(600);
    expect(calendar.total).toBe(2650);
    expect(calendar.count).toBe(3);
  });

  test("undated outings are listed apart and don't count", () => {
    const calendar = outingCalendar(month("2026-06"), [outing(1, null, 500), outing(2, "2026-06-10", 700)]);
    expect(calendar.undated.map((o) => o.id)).toEqual([1]);
    expect(calendar.total).toBe(700);
    expect(calendar.count).toBe(1);
    expect(
      calendar.weeks
        .flatMap((w) => w.days)
        .flatMap((d) => d.outings)
        .map((o) => o.id),
    ).toEqual([2]);
  });

  test("heat is relative to the busiest day", () => {
    const calendar = outingCalendar(month("2026-06"), [
      outing(1, "2026-06-02", 2500),
      outing(2, "2026-06-04", 3000),
      outing(3, "2026-06-10", 400),
      outing(4, "2026-06-11", -300),
    ]);
    const [w1, w2, w3] = calendar.weeks;
    expect(w1.days.map((d) => d.heat)).toEqual([0, 4, 0, 4, 0, 0, 0]);
    expect(w2.days[2].heat).toBe(1);
    expect(w2.days[3].heat).toBe(0);
    expect(w3.days.every((d) => d.heat === 0)).toBe(true);
  });

  test("heat compares with outings outside the month", () => {
    const calendar = outingCalendar(month("2026-06"), [outing(1, "2026-06-02", 1000), outing(2, "2026-09-15", 4000)]);
    expect(calendar.weeks[0].days[1].heat).toBe(1);
  });

  test("empty grid has no heat", () => {
    const calendar = outingCalendar(month("2026-06"), []);
    expect(calendar.weeks.flatMap((w) => w.days.map((d) => d.heat)).every((h) => h === 0)).toBe(true);
    expect(calendar.total).toBe(0);
  });

  test("heat scale is the 90th percentile of positive totals", () => {
    expect(heatScale([])).toBe(0);
    expect(heatScale([-100, 0])).toBe(0);
    expect(heatScale([500])).toBe(500);
    expect(heatScale([100, 200, 300, 400, 500, 600, 700, 800, 900, 10000])).toBe(900);
  });

  test("heat levels", () => {
    expect(heatLevel(0, 1000)).toBe(0);
    expect(heatLevel(-500, 1000)).toBe(0);
    expect(heatLevel(500, 0)).toBe(0);
    expect(heatLevel(1, 1000)).toBe(1);
    expect(heatLevel(250, 1000)).toBe(1);
    expect(heatLevel(251, 1000)).toBe(2);
    expect(heatLevel(750, 1000)).toBe(3);
    expect(heatLevel(1000, 1000)).toBe(4);
    expect(heatLevel(1000, 1000, 3)).toBe(3);
  });

  test("a multi-day outing shows on every day of its range with that day's amount", () => {
    const calendar = outingCalendar(month("2026-06"), [
      trip(1, "2026-06-10", "2026-06-12", [spent("2026-06-10", 2000), spent("2026-06-12", 500)], "Citytrip"),
    ]);
    expect(chipsByDay(calendar)).toEqual({
      "2026-06-10": ["1:2000"],
      "2026-06-11": ["1:0"],
      "2026-06-12": ["1:500"],
    });
    const chip = calendar.weeks[1].days[3].outings[0];
    expect(chip).toMatchObject({ name: "Citytrip", total: 2500 });
    expect([isoDay(chip.start), isoDay(chip.end)]).toEqual(["2026-06-10", "2026-06-12"]);
  });

  test("spendings before the start count on the first day, after the end on the last", () => {
    const range = outingRange({ date: "2026-06-10", endDate: "2026-06-12" })!;
    const days = amountsPerDay(range, [
      spent("2026-03-01", 8000),
      spent("2026-06-11", 1500),
      spent("2026-06-20", -1000),
      spent("2026-06-12", 300),
    ]);
    expect([...days].map(([day, amount]) => [isoDay(day), amount])).toEqual([
      ["2026-06-10", 8000],
      ["2026-06-11", 1500],
      ["2026-06-12", -700],
    ]);
    // A single day takes everything, whenever it was paid.
    const single = amountsPerDay(outingRange({ date: "2026-06-10", endDate: null })!, [
      spent("2026-03-01", 8000),
      spent("2026-06-20", -1000),
    ]);
    expect([...single]).toEqual([[parseDay("2026-06-10"), 7000]]);
    expect(outingRange({ date: null, endDate: null })).toBeNull();
  });

  test("a range across weeks splits its amounts over both rows", () => {
    // Fri 12 – Mon 15 June 2026.
    const calendar = outingCalendar(month("2026-06"), [
      trip(1, "2026-06-12", "2026-06-15", [
        spent("2026-05-01", 4000),
        spent("2026-06-13", 1000),
        spent("2026-06-15", 2500),
        spent("2026-06-30", 500),
      ]),
      outing(2, "2026-06-13", 600),
    ]);
    const [, w2, w3] = calendar.weeks;
    expect(w2.days.slice(4).map((d) => d.total)).toEqual([4000, 1600, 0]);
    expect(w3.days[0].total).toBe(3000);
    expect(w2.days[5].outings.map((o) => o.id)).toEqual([1, 2]);
    expect(calendar.total).toBe(8600);
    expect(calendar.count).toBe(2);
  });

  test("a range overlapping the month counts once; the total only its days in the month", () => {
    const camp = trip(1, "2026-05-29", "2026-06-02", [spent("2026-05-29", 1000), spent("2026-06-01", 300), spent("2026-06-02", 200)], "Kamp");
    const june = outingCalendar(month("2026-06"), [camp]);
    expect(june.count).toBe(1);
    expect(june.total).toBe(500);
    // The grid starts on Mon 1 June: the May days aren't shown.
    expect(Object.keys(chipsByDay(june))).toEqual(["2026-06-01", "2026-06-02"]);
    const may = outingCalendar(month("2026-05"), [camp]);
    expect(may.count).toBe(1);
    expect(may.total).toBe(1000);
    // May ends on a Sunday: no June days in its grid.
    expect(chipsByDay(may)).toEqual({ "2026-05-29": ["1:1000"], "2026-05-30": ["1:0"], "2026-05-31": ["1:0"] });
    expect(outingCalendar(month("2026-07"), [camp]).count).toBe(0);
  });

  test("overlapping outings stack by start, then the longest", () => {
    const calendar = outingCalendar(month("2026-06"), [
      outing(1, "2026-06-11", 100),
      trip(3, "2026-06-11", "2026-06-12", []),
      trip(2, "2026-06-10", "2026-06-11", []),
    ]);
    expect(calendar.weeks[1].days[3].outings.map((o) => o.id)).toEqual([2, 3, 1]);
  });

  test("heat uses the per-day amounts of multi-day outings", () => {
    const calendar = outingCalendar(month("2026-06"), [
      trip(1, "2026-06-10", "2026-06-11", [spent("2026-06-10", 1000), spent("2026-06-11", 3000)]),
    ]);
    expect(calendar.weeks[1].days.slice(2, 4).map((d) => d.heat)).toEqual([2, 4]);
  });

  test("detail href", () => {
    expect(outingHref(7)).toBe("/uitgaven/uitjes/7");
    expect(outingHref(7, true)).toBe("/uitgaven/uitjes/7?terug=lijst");
  });
});

describe("outings in a termijn", () => {
  test("dated ones overlapping it, undated ones with a spending paid in it", () => {
    const period = { start: parseDay("2026-03-15"), end: parseDay("2026-04-14") };
    const outings = [
      { id: 1, date: "2026-03-20", endDate: null },
      { id: 2, date: "2026-03-10", endDate: "2026-03-16" }, // trip into the termijn
      { id: 3, date: "2026-04-15", endDate: null }, // next termijn, ticket paid in this one
      { id: 4, date: null, endDate: null },
      { id: 5, date: null, endDate: null },
    ];
    const spendings = [
      { date: "2026-03-20", outingId: 3 },
      { date: "2026-04-01", outingId: 4 },
      { date: "2026-02-01", outingId: 5 },
      { date: "2026-03-20", outingId: null },
    ];
    expect(outingsInPeriod(outings, spendings, period).map((o) => o.id)).toEqual([1, 2, 4]);
  });
});
