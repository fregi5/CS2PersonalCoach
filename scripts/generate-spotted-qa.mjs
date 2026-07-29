import { readFile, writeFile } from "node:fs/promises";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("usage: node scripts/generate-spotted-qa.mjs <canonical.json> <output.json>");
const match = JSON.parse(await readFile(input, "utf8"));
const candidates = [];

for (const round of match.rounds) {
  const names = new Map(round.players.map(player => [player.id, player.name]));
  const active = new Map(), completed = [];
  for (const transition of round.engineSpottedTransitions) {
    const key = `${transition.observerId}>${transition.targetId}`;
    if (transition.spotted) active.set(key, transition);
    else if (active.has(key)) { completed.push({ start: active.get(key), end: transition }); active.delete(key); }
  }
  const groups = new Map();
  for (const transition of round.engineSpottedTransitions.filter(item => item.spotted && !item.synthetic)) {
    const key = `${transition.tick}:${transition.targetId}`; const values = groups.get(key) ?? []; values.push(transition); groups.set(key, values);
  }
  const smokeTicks = round.events.filter(event => event.type === "utility" && (event.phase === "smoke_started" || event.phase === "smoke_expired")).map(event => event.tick);
  for (const edge of completed) {
    const observerState = nearestState(round.states, edge.start.observerId, edge.start.tick), targetState = nearestState(round.states, edge.start.targetId, edge.start.tick);
    const simultaneous = groups.get(`${edge.start.tick}:${edge.start.targetId}`)?.length ?? 1;
    const nearSmoke = smokeTicks.some(tick => Math.abs(tick - edge.start.tick) <= 64);
    const category = edge.end.synthetic && /Death$/.test(edge.end.reason ?? "") ? "death_cleanup"
      : simultaneous > 1 ? "multiple_observers"
      : (observerState?.flashedMs > 0 || targetState?.flashedMs > 0) ? "during_flash"
      : nearSmoke ? "near_smoke_event"
      : !edge.end.synthetic && edge.end.tick - edge.start.tick < 13 ? "short_peek_under_200ms" : "first_contact";
    candidates.push({ category, round: round.number, tick: edge.start.tick, demoFrame: edge.start.demoFrame, demoTimeMs: edge.start.demoTimeMs,
      observer: { id: edge.start.observerId, name: names.get(edge.start.observerId) ?? "unknown" }, target: { id: edge.start.targetId, name: names.get(edge.start.targetId) ?? "unknown" },
      close: { tick: edge.end.tick, spotted: edge.end.spotted, synthetic: edge.end.synthetic ?? false, reason: edge.end.reason ?? null }, durationTicks: edge.end.tick - edge.start.tick,
      simultaneousObserverCount: simultaneous, observerFlashedMs: observerState?.flashedMs ?? null, targetFlashedMs: targetState?.flashedMs ?? null,
      nearSmokeLifecycleEventWithin64Ticks: nearSmoke });
  }
}

const priority = ["short_peek_under_200ms", "multiple_observers", "during_flash", "near_smoke_event", "death_cleanup", "first_contact"];
const selected = [];
for (const category of priority) { const candidate = candidates.find(item => item.category === category && !selected.includes(item)); if (candidate) selected.push(candidate); }
for (const candidate of candidates) { if (selected.length >= 5) break; if (!selected.includes(candidate)) selected.push(candidate); }
await writeFile(output, JSON.stringify({ status: "pending_client_verification", disclaimer: "engineSpotted is an m_bSpottedByMask transition, not LOS, FOV, or perceivability. Smoke proximity is timing context only and does not prove occlusion.", events: selected.slice(0, 5) }, null, 2));

function nearestState(states, playerId, tick) {
  let best = null, distance = Infinity;
  for (const state of states) if (state.playerId === playerId && Math.abs(state.tick - tick) < distance) { best = state; distance = Math.abs(state.tick - tick); }
  return best;
}
