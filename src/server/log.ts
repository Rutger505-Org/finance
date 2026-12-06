import { env } from "@/env";

/** Minimal leveled server logger (`LOG_LEVEL`, default info). Log ids and decisions, never amounts or descriptions. */
const levels = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof levels;

function write(level: Level, scope: string, message: string, context?: Record<string, unknown>) {
  if (levels[level] < levels[env.LOG_LEVEL]) return;
  const line = `[${level}] ${scope}: ${message}${context ? ` ${JSON.stringify(context)}` : ""}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function logger(scope: string) {
  return {
    debug: (message: string, context?: Record<string, unknown>) => write("debug", scope, message, context),
    info: (message: string, context?: Record<string, unknown>) => write("info", scope, message, context),
    warn: (message: string, context?: Record<string, unknown>) => write("warn", scope, message, context),
    error: (message: string, context?: Record<string, unknown>) => write("error", scope, message, context),
  };
}
