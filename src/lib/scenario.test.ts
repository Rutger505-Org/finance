import { describe, expect, test } from "bun:test";
import { pickScenario } from "./scenario";

const scenarios = [
  { id: 1, real: false },
  { id: 2, real: true },
  { id: 3, real: false },
];

describe("pickScenario", () => {
  test("param, then cookie, then the real one", () => {
    expect(pickScenario(scenarios, "3", "1")).toEqual({ selected: scenarios[2], source: "param" });
    expect(pickScenario(scenarios, undefined, "1")).toEqual({ selected: scenarios[0], source: "cookie" });
    expect(pickScenario(scenarios, undefined, undefined)).toEqual({ selected: scenarios[1], source: "default" });
  });

  test("unknown or invalid ids fall through", () => {
    expect(pickScenario(scenarios, "9", "x")?.source).toBe("default");
    expect(pickScenario(scenarios, "1.5", "3")?.selected.id).toBe(3);
    expect(pickScenario([{ id: 4, real: false }], undefined, undefined)?.selected.id).toBe(4);
    expect(pickScenario([], "1", "1")).toBeNull();
  });
});
