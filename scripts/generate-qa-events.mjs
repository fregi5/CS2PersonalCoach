import { readFile, writeFile } from "node:fs/promises";

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  throw new Error("usage: node scripts/generate-qa-events.mjs <match.json> <qa-events.json>");
}

const match = JSON.parse(await readFile(inputPath, "utf8"));
const events = match.rounds.flatMap((round) =>
  round.events.map((event) => ({ round, event }))
);

function player(round, id) {
  if (!id) return undefined;
  const found = round.players.find((candidate) => candidate.id === id);
  return { id, name: found?.name ?? "unknown" };
}

function qaEvent({ round, event }) {
  const players = {};
  if (event.attackerId) players.attacker = player(round, event.attackerId);
  if (event.victimId) players.victim = player(round, event.victimId);
  if (event.assisterId) players.assister = player(round, event.assisterId);
  if (event.throwerId ?? event.playerId) {
    players.actor = player(round, event.throwerId ?? event.playerId);
  }
  return {
    round: round.number,
    tick: event.tick,
    demoFrame: event.demoFrame,
    demoTimeMs: event.demoTimeMs,
    eventType: event.type === "utility" ? event.phase : event.type,
    players,
    weaponOrUtility: event.weapon ?? event.utilityKind ?? event.action,
    position: event.position ?? null,
    projectileId: event.projectileId,
    projectileCorrelationStatus: event.correlationStatus ?? "not_applicable",
    eventSource: event.eventSource,
  };
}

function take(predicate, count) {
  return events.filter(predicate).slice(0, count).map(qaEvent);
}

const kills = take(({ event }) => event.type === "elimination", 5);
const flashes = take(({ event }) => event.type === "flash", 3);

const smokeStarts = take(
  ({ event }) => event.type === "utility" && event.phase === "smoke_started",
  2,
);
const smokeEnds = take(
  ({ event }) => event.type === "utility" && event.phase === "smoke_expired",
  1,
);

const explosionOrFire = [
  ...take(({ event }) => event.type === "utility" && event.phase === "flash_exploded", 1),
  ...take(({ event }) => event.type === "utility" && event.phase === "he_exploded", 1),
  ...take(({ event }) => event.type === "utility" && event.phase === "fire_started", 1),
];

const boundaries = [];
for (const number of [1, 12, 24]) {
  const round = match.rounds.find((candidate) => candidate.number === number);
  if (!round) continue;
  boundaries.push({
    round: number,
    tick: round.startTick,
    demoFrame: round.startDemoFrame,
    demoTimeMs: round.startDemoTimeMs,
    eventType: "round_start",
    players: {},
    weaponOrUtility: null,
    position: null,
    projectileCorrelationStatus: "not_applicable",
    roundStatus: round.status,
  });
  if (round.resultTick) {
    boundaries.push({
      round: number,
      tick: round.resultTick,
      demoFrame: round.resultDemoFrame,
      demoTimeMs: round.resultDemoTimeMs,
      eventType: "round_result",
      players: {},
      weaponOrUtility: `endReason:${round.endReason};winnerTeamId:${round.winnerTeamId}`,
      position: null,
      projectileCorrelationStatus: "not_applicable",
      roundStatus: round.status,
    });
  }
  if (round.officialEndTick) {
    boundaries.push({
      round: number,
      tick: round.officialEndTick,
      demoFrame: round.officialEndDemoFrame,
      demoTimeMs: round.officialEndDemoTimeMs,
      eventType: "round_official_end",
      players: {},
      weaponOrUtility: null,
      position: null,
      projectileCorrelationStatus: "not_applicable",
      roundStatus: round.status,
    });
  }
}

const output = {
  verificationStatus: "pending_client_verification",
  sourceDemoSha256: match.sourceDemoSha256,
  matchId: match.id,
  generatedFrom: inputPath,
  categories: {
    kills,
    flashes,
    smoke: [...smokeStarts, ...smokeEnds],
    explosionOrFire,
    roundBoundaries: boundaries,
  },
};

await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
console.log(`wrote pending QA checklist to ${outputPath}`);
