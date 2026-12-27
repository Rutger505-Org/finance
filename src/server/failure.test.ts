import { bookings } from "@/lib/finance/schemas";
import { logFailure } from "@/server/failure";
import { HttpError } from "@/server/http-error";
import { describe, expect, test } from "bun:test";

function record(error: unknown) {
  const lines: { level: string; message: string; context?: Record<string, unknown> }[] = [];
  const at = (level: string) => (message: string, context?: Record<string, unknown>) => void lines.push({ level, message, context });
  logFailure({ debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") }, { action: "book" }, error);
  expect(lines).toHaveLength(1);
  return lines[0];
}

describe("logFailure", () => {
  test("a refusal logs its status and field, never its message", () => {
    expect(record(new HttpError(400, "[0].plan.date: 2026-10-05 is not a day of income 1 (Salaris)"))).toEqual({
      level: "warn",
      message: "refused",
      context: { action: "book", status: 400, field: "[0].plan.date" },
    });
    const booked = record(new HttpError(409, "Al geboekt: current|2026-10-05|500|480|Telefoon"));
    expect(booked.context).toEqual({ action: "book", status: 409, field: undefined });
  });

  test("invalid input logs fields and codes, not values", () => {
    const { error } = bookings.safeParse([{ lines: [{ key: "secret-key", date: "2026-10-05", amount: "Telefoon" }], plan: { kind: "fixed" } }]);
    const line = record(error);
    expect(line.level).toBe("warn");
    expect(JSON.stringify(line)).not.toMatch(/secret-key|Telefoon/);
    expect(line.context?.count).toBeGreaterThan(0);
  });

  test("anything unexpected is an error with its stack", () => {
    const line = record(new Error("boom"));
    expect(line.level).toBe("error");
    expect(line.context?.error).toContain("boom");
  });
});
