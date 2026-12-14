import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { InterventionProtocol } from "@/lib/research/interventionProtocol";

export const runtime = "nodejs";

/** Serves only frozen, synthetic experiment files whose seed is in the protocol. */
export async function GET(request: Request) {
  const values = new URL(request.url).searchParams.getAll("seed");
  const value = values[0];
  if (values.length !== 1 || !value || !/^-?(?:0|[1-9]\d{0,15})$/.test(value)) return Response.json({ error: "Choose a recorded seed." }, { status: 400 });
  const seed = Number(value);
  if (!Number.isSafeInteger(seed)) return Response.json({ error: "Choose a recorded seed." }, { status: 400 });
  const directory = join(process.cwd(), "results", "intervention-reference");
  const { protocol } = JSON.parse(readFileSync(join(directory, "protocol.json"), "utf8")) as { protocol: InterventionProtocol };
  if (!protocol.seeds.includes(seed)) return Response.json({ error: "Seed is outside this experiment." }, { status: 404 });
  return new Response(readFileSync(join(directory, `seed-${seed}.json`), "utf8"), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate" },
  });
}
