import { describe, expect, test } from "bun:test";
import { param, searchString, withParams } from "./url";

describe("url", () => {
  test("search params back to a query string", () => {
    expect(searchString({ scenario: "2", datum: undefined, x: ["a", "b"] })).toBe("scenario=2&x=a&x=b");
    expect(searchString({})).toBe("");
  });

  test("changes one param and keeps the others", () => {
    expect(withParams("/x", "termijn=2026-01-15&scenario=2", { termijn: "2026-02-15" })).toBe(
      "/x?termijn=2026-02-15&scenario=2",
    );
    expect(withParams("/x", "termijn=2026-01-15", { termijn: null })).toBe("/x");
    expect(withParams("/x", new URLSearchParams(), { weergave: "lijst" })).toBe("/x?weergave=lijst");
  });

  test("single values only", () => {
    expect(param({ a: "1", b: ["1", "2"] }, "a")).toBe("1");
    expect(param({ a: "1", b: ["1", "2"] }, "b")).toBeUndefined();
    expect(param({}, "c")).toBeUndefined();
  });
});
