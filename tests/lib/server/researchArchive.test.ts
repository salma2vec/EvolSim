import { describe, expect, it } from "vitest";
import { GET } from "../../../app/api/research/interventions/route";

describe("frozen research archive API", () => {
  it("serves the selected recorded seed with current archive validation", async () => {
    const response = await GET(new Request("http://localhost/api/research/interventions?seed=11"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toContain("must-revalidate");
    const record = await response.json();
    expect(record.seed).toBe(11);
    expect(record.runs).toHaveLength(24);
    expect(record.runs.every((run: { seed: number }) => run.seed === 11)).toBe(true);
  });
  it("rejects ambiguous and malformed parameters before reading a seed file", async () => {
    for (const query of ["", "?seed=", "?seed=11&seed=23", "?seed=../../package.json", "?seed=1e1", "?seed=011", "?seed=9007199254740999"]) {
      expect((await GET(new Request("http://localhost/api/research/interventions" + query))).status).toBe(400);
    }
    expect((await GET(new Request("http://localhost/api/research/interventions?seed=999999"))).status).toBe(404);
  });
});
