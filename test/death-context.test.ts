import test from "node:test";
import assert from "node:assert/strict";
import fixture from "./fixtures/parsed-match.json" with { type: "json" };
import type { MatchData } from "../src/domain/model.ts";
import { getDeathContextTool } from "../src/agent/tools.ts";

const data = () => structuredClone(fixture) as MatchData;

test("death context preserves event clocks, references and sampled ages", async () => {
  const match = data();
  const output = await getDeathContextTool.invoke({ roundNumber: 1 }, { match });
  const result = output.result!;
  assert.equal(result.death?.event.tick, 3220);
  assert.equal(result.states[0].stateAgeTicks, 20);
  assert.equal(result.states[0].availability, "stale");
  assert.equal(output.status, "insufficient_data");
  const ids = new Set(output.evidence.map(e => e.id));
  for (const item of result.events) {
    assert.deepEqual(item.event, match.rounds[0].events[item.sourceIndex]);
    assert.ok(ids.has(item.evidenceId));
    assert.ok(item.relativeDemoTimeMs >= -3000 && item.relativeDemoTimeMs <= 2000);
  }
});

test("pagination and changed window retain source IDs, and zero window is inclusive", async () => {
  const context = { match: data() };
  const full = (await getDeathContextTool.invoke({ roundNumber: 1 }, context)).result!;
  const first = (await getDeathContextTool.invoke({ roundNumber: 1, limit: 1 }, context)).result!;
  assert.equal(first.events.length, 1);
  assert.equal(first.hasMore, true);
  const rest = (await getDeathContextTool.invoke({ roundNumber: 1, offset: first.nextOffset }, context)).result!;
  assert.deepEqual([...first.events, ...rest.events], full.events);
  const exact = (await getDeathContextTool.invoke({ roundNumber: 1, beforeMs: 0, afterMs: 0 }, context)).result!;
  assert.ok(exact.events.every(e => e.relativeDemoTimeMs === 0));
  assert.ok(exact.events.some(e => e.evidenceId === full.death!.evidenceId));
});

test("missing, ambiguous and invalid selection stay explicit", async () => {
  const match = data();
  assert.equal((await getDeathContextTool.invoke({ roundNumber: 999 }, { match })).status, "unavailable");
  assert.equal((await getDeathContextTool.invoke({ roundNumber: 1, victimId: "absent" }, { match })).result?.selection, "no_matching_death_recorded");
  assert.equal((await getDeathContextTool.invoke({ roundNumber: 1, beforeMs: 10001 }, { match })).error?.code, "INVALID_ARGUMENTS");
  assert.equal((await getDeathContextTool.invoke({ roundNumber: 1, deathEventIndex: 999 }, { match })).error?.code, "INVALID_ARGUMENTS");
  const round = match.rounds[0];
  const death = round.events.find(e => e.type === "elimination")!;
  round.events.push(structuredClone(death));
  const ambiguous = await getDeathContextTool.invoke({ roundNumber: 1 }, { match });
  assert.equal(ambiguous.result?.selection, "ambiguous_death");
  assert.equal(ambiguous.result?.events.length, 0);
  const chosen = await getDeathContextTool.invoke({ roundNumber: 1, deathEventIndex: round.events.length - 1 }, { match });
  assert.equal(chosen.result?.selection, "selected");
});

test("future states excluded, unrelated events retained without attribution, rounds isolated", async () => {
  const match = data(), round = match.rounds[0];
  const death = round.events.find(e => e.type === "elimination")!;
  round.states[0].demoFrame = death.demoFrame + 1;
  round.events.push({ type: "weapon_fire", playerId: "unrelated", weapon: "AK-47",
    tick: death.tick, demoFrame: death.demoFrame, demoTimeMs: death.demoTimeMs });
  match.rounds.push({ ...structuredClone(round), number: 2 });
  const result = (await getDeathContextTool.invoke({ roundNumber: 1 }, { match })).result!;
  assert.equal(result.states[0].availability, "missing");
  assert.equal(result.events.filter(e => e.event.type === "weapon_fire").length, 1);
  assert.match(result.eventScope, /not_proven_related/);
  assert.ok(result.events.every(e => e.evidenceId.includes(":round:1:")));
});
