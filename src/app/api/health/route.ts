import { client } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  await client`select 1`;
  return Response.json({ status: "ok" });
}
