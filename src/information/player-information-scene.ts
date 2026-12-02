import type { PlaybackSnapshot, ReplayScene, ReplaySceneBuilder, RoundIndex, RouteDisplayMode } from "../../packages/replay-core/src/index.ts";
import type { PlayerInformationState } from "./model.ts";

export interface PlayerInformationSceneInput {
  snapshot: PlaybackSnapshot;
  index: RoundIndex;
  routeMode: RouteDisplayMode;
  observerSlot: number;
  friendlySlots: number[];
  information: PlayerInformationState;
}

function beforeTick<T extends { tick: number }>(points: T[], tick: number): T[] {
  return points.filter(point => point.tick <= tick);
}

export class PlayerInformationSceneBuilder implements ReplaySceneBuilder<PlayerInformationSceneInput> {
  build(input: PlayerInformationSceneInput): ReplayScene {
    const friendly = new Set(input.friendlySlots);
    friendly.add(input.observerSlot);
    const players = input.snapshot.interpolatedPlayers.filter(player => player.alive && friendly.has(player.slot));
    const routeSlots = input.routeMode === "hidden" ? [] : input.routeMode === "selected" ? [input.observerSlot] : [...friendly];
    const routes = routeSlots.flatMap(slot => {
      const segments = (input.index.routesByPlayer.get(slot) ?? []).map(segment => beforeTick(segment.points, input.snapshot.currentTick)).filter(points => points.length > 1);
      return segments.length ? [{ slot, segments }] : [];
    });
    return {
      tick: input.snapshot.currentTick,
      players,
      routes,
      projectiles: [],
      effects: [],
      highlights: [],
      informationMarkers: input.information.knownEnemies.map(enemy => ({
        enemyPlayerId: enemy.enemyPlayerId,
        ...(enemy.lastKnownPosition ? { world: { ...enemy.lastKnownPosition } } : {}),
        source: enemy.source,
        scope: enemy.scope,
        lastKnownTick: enemy.lastKnownTick ?? input.snapshot.currentTick,
        informationAgeTicks: enemy.informationAgeTicks,
        confidence: enemy.confidence,
        evidenceIds: [...enemy.evidenceIds],
        status: enemy.status,
        activeSources: [...enemy.activeSources],
      })),
      possibleAreaIds: [...new Set([
        ...input.information.knownEnemies.flatMap(enemy => enemy.possibleAreaIds),
        ...input.information.auditoryContacts.flatMap(contact => contact.possibleSourceAreaIds),
      ])].sort(),
      auditoryContacts: input.information.auditoryContacts.filter((contact): contact is typeof contact & { noticeability: "likely_noticed" | "possibly_noticed" } => contact.noticeability === "likely_noticed" || contact.noticeability === "possibly_noticed").map(contact => ({
        contactId: contact.contactId, ...(contact.approximateDirectionDegrees === undefined ? {} : { approximateDirectionDegrees: contact.approximateDirectionDegrees }),
        ...(contact.distanceBand === undefined ? {} : { distanceBand: contact.distanceBand }), possibleAreaIds: [...contact.possibleSourceAreaIds],
        noticeability: contact.noticeability, informationAgeTicks: contact.informationAgeTicks, confidence: contact.confidence, evidenceIds: [...contact.evidenceIds],
      })),
    };
  }
}
