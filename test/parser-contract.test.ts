import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { MatchData } from "../src/domain/model.ts";

test("Go parser JSON matches the TypeScript match contract", async () => {
  const fixtureUrl = new URL("./fixtures/parsed-match.json", import.meta.url);
  const parsed = JSON.parse(await readFile(fixtureUrl, "utf8")) as MatchData;

  assert.equal(parsed.game, "cs2");
  assert.equal(parsed.id, parsed.sourceDemoSha256);
  assert.equal(parsed.mapIdSource, "argument");
  assert.equal(parsed.parserVersion, "demoinfocs-golang/v5.2.0");
  assert.equal(parsed.rounds[0].complete, true);
  assert.equal(parsed.rounds[0].status, "official");
  assert.equal(parsed.rounds[0].officialEndTick, 5000);
  assert.equal(parsed.rounds[0].officialEndDemoFrame, 4900);
  assert.equal(parsed.rounds[0].officialEndDemoTimeMs, 78125);
  assert.equal(parsed.parseQuality.completeRoundCount, 1);
  assert.equal(parsed.rounds[0].states[0].position.x, 100);
  assert.equal(parsed.rounds[0].states[0].demoFrame, 3100);

  const elimination = parsed.rounds[0].events.find(
    (event) => event.type === "elimination",
  );
  assert.ok(elimination);
  assert.equal(elimination.weapon, "M4A1");

  const flash = parsed.rounds[0].events.find(
    (event) => event.type === "flash",
  );
  assert.ok(flash);
  assert.equal(flash.projectileId, "grenade:r01:e42:t2800");
  assert.equal(flash.correlationStatus, "linked");

  const utility = parsed.rounds[0].events.find(
    (event) => event.type === "utility" && event.phase === "flash_exploded",
  );
  assert.ok(utility);
  assert.equal(utility.grenadeEntityId, 42);
  assert.equal(utility.eventSource, "game_event");
});
