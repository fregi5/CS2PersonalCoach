import type { ReplayPlayer, ReplayRound, ReplayPlayerState } from "../../packages/replay-types/src/index.ts";
import { PROVISIONAL_SOUND_RADII, SOUND_WINDOWS } from "./config.ts";
import type { RadiusSource, SoundEmissionFact, SoundReceptionResult } from "./model.ts";

function listenerState(round: ReplayRound, slot: number, tick: number): { state: ReplayPlayerState; tick: number } | undefined {
  for (let index = round.frames.length - 1; index >= 0; index--) {
    const frame = round.frames[index]!; if (frame.tick > tick) continue;
    const state = frame.players.find(player => player.slot === slot); if (state) return { state, tick: frame.tick };
  }
  return undefined;
}
export function evaluateSoundReception(fact: SoundEmissionFact, listener: ReplayPlayer, round: ReplayRound, options: { maxStateAgeTicks?: number; allowProvisionalRadius?: boolean } = {}): SoundReceptionResult {
  const position = listenerState(round, listener.slot, fact.tick), maxAge = options.maxStateAgeTicks ?? SOUND_WINDOWS.maxListenerStateAgeTicks;
  const base = { receptionId: `reception-${fact.eventId}-${encodeURIComponent(listener.id)}`, soundEventId: fact.eventId, tick: fact.tick, roundNumber: fact.roundNumber, listenerPlayerId: listener.id, listenerTeamId: listener.teamId };
  if (!position || !position.state.alive || !("z" in position.state.world) || fact.emitterPlayerId === listener.id) return {
    ...base, distanceXY: Number.NaN, radiusSource: "unavailable", physicalAudibility: "unknown", listenerPositionTick: position?.tick ?? -1,
    listenerPositionAgeTicks: position ? fact.tick - position.tick : -1, confidence: 0, evidenceIds: [fact.eventId], unavailableContext: ["listener position/alive state unavailable or listener is emitter"],
  };
  const age = fact.tick - position.tick, distanceXY = Math.hypot(fact.position.x - position.state.world.x, fact.position.y - position.state.world.y);
  const provisional = PROVISIONAL_SOUND_RADII[fact.soundType], useEngine = fact.engineRadius !== undefined && fact.engineRadius > 0;
  const radius = useEngine ? fact.engineRadius : options.allowProvisionalRadius === false ? undefined : provisional?.radius;
  const radiusSource: RadiusSource = useEngine ? "engine_event" : radius === undefined ? "unavailable" : "provisional_config";
  if (age > maxAge || radius === undefined) return { ...base, distanceXY, ...(radius ? { audibleRadius: radius, radiusRatio: distanceXY / radius } : {}), radiusSource, physicalAudibility: "unknown",
    listenerPositionTick: position.tick, listenerPositionAgeTicks: age, confidence: 0.25, evidenceIds: [fact.eventId], unavailableContext: [age > maxAge ? "listener position is too old" : "audible radius unavailable"] };
  return { ...base, distanceXY, audibleRadius: radius, radiusRatio: distanceXY / radius, radiusSource, physicalAudibility: distanceXY <= radius ? "within_radius" : "outside_radius",
    listenerPositionTick: position.tick, listenerPositionAgeTicks: age, confidence: useEngine ? 0.85 : 0.55, evidenceIds: [fact.eventId],
    unavailableContext: ["XY distance only; geometry, floors, doors and final client mix unavailable", ...(useEngine ? ["PlayerSound.Radius semantics require client calibration"] : [`provisional radius ${provisional?.version ?? "unknown"}`])],
  };
}
