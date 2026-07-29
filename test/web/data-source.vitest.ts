import { describe, expect, it, vi } from "vitest";
import { HttpReplayDataSource } from "../../packages/replay-core/src/data-source.ts";
import { manifest, players, replayRound } from "./fixtures.ts";

function source(responses: Record<string, unknown>) { const fetcher = vi.fn(async (input: URL | RequestInfo) => { const url = input.toString(), value = responses[url]; return value instanceof Response ? value : value === undefined ? new Response("missing", { status: 404 }) : Response.json(value); });
  return { data: new HttpReplayDataSource("https://example.test/bundles/match/", { fetch: fetcher as typeof fetch, maxCachedRounds: 2 }), fetcher }; }
const responses = { "https://example.test/bundles/match/manifest.json": manifest, "https://example.test/bundles/match/players.json": { players }, "https://example.test/bundles/match/rounds/round-001.json": replayRound(1) };

describe("HttpReplayDataSource", () => {
  it("resolves manifest-relative players and round paths", async () => { const { data, fetcher } = source(responses); await data.loadPlayers(); await data.loadRound(1); expect(fetcher.mock.calls.map(call => call[0].toString())).toContain("https://example.test/bundles/match/rounds/round-001.json"); });
  it("loads only the requested round", async () => { const { data, fetcher } = source(responses); await data.loadRound(1); expect(fetcher.mock.calls.some(call => call[0].toString().includes("round-002"))).toBe(false); });
  it("caches a previously loaded round", async () => { const { data, fetcher } = source(responses); await data.loadRound(1); await data.loadRound(1); expect(fetcher.mock.calls.filter(call => call[0].toString().includes("round-001")).length).toBe(1); });
  it("rejects unsupported bundle versions", async () => { const invalid = { ...manifest, version: "2.0" }; const { data } = source({ ...responses, "https://example.test/bundles/match/manifest.json": invalid }); await expect(data.loadManifest()).rejects.toThrow(/unsupported replay bundle version/); });
  it("reports network and invalid JSON errors clearly", async () => { const fetcher = vi.fn(async () => { throw new Error("offline"); }); const network = new HttpReplayDataSource("https://example.test/", { fetch: fetcher as typeof fetch }); await expect(network.loadManifest()).rejects.toThrow(/failed to load manifest.*offline/);
    const invalid = new HttpReplayDataSource("https://example.test/", { fetch: vi.fn(async () => new Response("{")) as typeof fetch }); await expect(invalid.loadManifest()).rejects.toThrow(/invalid JSON/); });
  it("returns null when manifest has no radar image", async () => { const { data } = source(responses); await expect(data.getRadarImageSource()).resolves.toBeNull(); });
});
