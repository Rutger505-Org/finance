import { formatIssues } from "@/lib/finance/schemas";
import { HttpError } from "@/server/http-error";
import type { logger } from "@/server/log";
import { ZodError } from "zod";

/** The `lines[0].amount: ` prefix of an `HttpError` message. */
const FIELD = /^([\w.[\]]+): /;
const MAX_ISSUES = 10;

/**
 * Logs why a request or action didn't go through: refusals as warn, anything unexpected as error. Refusals log only
 * where it went wrong: their messages can hold names, amounts and line keys, and a line key holds balances.
 */
export function logFailure(log: ReturnType<typeof logger>, context: Record<string, unknown>, error: unknown): void {
  if (error instanceof ZodError) {
    const issues = formatIssues(error)
      .slice(0, MAX_ISSUES)
      .map((issue, index) => ({ field: issue.path, code: error.issues[index].code }));
    log.warn("refused: invalid input", { ...context, count: error.issues.length, issues });
  } else if (error instanceof HttpError) {
    log.warn("refused", { ...context, status: error.status, field: FIELD.exec(error.message)?.[1] });
  } else {
    log.error("failed", { ...context, error: error instanceof Error ? error.stack : String(error) });
  }
}
