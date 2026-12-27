import { formatIssues } from "@/lib/finance/schemas";
import { logFailure } from "@/server/failure";
import { HttpError } from "@/server/http-error";
import { logger } from "@/server/log";
import { ZodError } from "zod";

export { HttpError };

const log = logger("api");

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

/** Turns thrown errors into JSON error responses and logs them, without the query (it can hold a line key). */
export async function handle(request: Request, fn: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    logFailure(log, { method: request.method, path: new URL(request.url).pathname }, error);
    if (error instanceof ZodError) {
      return json({ error: "Invalid input", issues: formatIssues(error) }, 400);
    }
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    return json({ error: "Internal server error" }, 500);
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return (await request.json()) as unknown;
  } catch {
    throw new HttpError(400, "Request body is not valid JSON");
  }
}

export function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, `Invalid id "${raw}"`);
  return id;
}

export type IdContext = { params: Promise<{ id: string }> };
