import type {
  DamageEvent,
  EliminationEvent,
  EngineSpottedTransition,
  FlashContactEvidence,
  FlashEvaluation,
  FlashEvent,
  FlashRelation,
  FlashVictimImpact,
  PlayerRef,
  RoundData,
  RoundEvent,
  RoundSceneFeatureV1,
  UtilityEvent,
  Vec2,
  Vec3,
  WeaponFireEvent,
} from "../domain/model.ts";

export const FLASH_ANALYSIS_VERSION = "flash-effectiveness-v1" as const;

export interface FlashEffectivenessConfig {
  /** MVP horizon after pop in which later contacts may be relevant. */
  contactHorizonMs: number;
  /** MVP threshold for treating an observed duration as tactically material. */
  significantDurationMs: number;
  /** Normalization ceiling, not an estimate of full-white time. */
  durationNormalizationMs: number;
  /** Weapon fire is medium evidence only when followed by reliable contact. */
  weaponFireFollowupMs: number;
  /** Maximum sampled-state age before confidence is reduced. */
  maxStateAgeMs: number;
  fallbackPositionQuantum: number;
  maxAlphaNormalization?: { min: number; max: number };
}

export const FLASH_EFFECTIVENESS_V1_CONFIG: Readonly<FlashEffectivenessConfig> = Object.freeze({
  contactHorizonMs: 5_000,
  significantDurationMs: 500,
  durationNormalizationMs: 5_000,
  weaponFireFollowupMs: 400,
  maxStateAgeMs: 400,
  fallbackPositionQuantum: 16,
});

interface FlashUse {
  flashId: string;
  throwerId?: string;
  popTick: number;
  position?: Vec2 | Vec3;
  popEventIndex?: number;
  victimEvents: Array<{ event: FlashEvent; index: number }>;
  limitations: string[];
  confidence: number;
}

function eventId(round: number, index: number, event: RoundEvent): string {
  return `round:${round}:event:${index}:${event.type}:t${event.tick}`;
}

function spottedId(round: number, index: number, event: EngineSpottedTransition): string {
  return event.eventId || `round:${round}:spotted:${index}:${event.spottedPlayerId}:t${event.tick}`;
}

function ticksForMs(round: RoundData, milliseconds: number): number {
  return Math.max(1, Math.round(milliseconds * round.tickRate / 1_000));
}

function relationOf(victim: PlayerRef | undefined, thrower: PlayerRef | undefined): FlashRelation {
  if (!victim || !thrower || !victim.teamId || !thrower.teamId) return "unknown";
  if (victim.id === thrower.id) return "self";
  return victim.teamId === thrower.teamId ? "teammate" : "enemy";
}

function quantized(position: Vec2 | Vec3 | undefined, quantum: number): string {
  if (!position) return "position-unknown";
  const z = "z" in position ? `:${Math.round(position.z / quantum)}` : "";
  return `${Math.round(position.x / quantum)}:${Math.round(position.y / quantum)}${z}`;
}

function fallbackFlashId(round: RoundData, pop: UtilityEvent, index: number, config: FlashEffectivenessConfig): string {
  return `flash:fallback:r${round.number}:p${pop.throwerId ?? "unknown"}:t${pop.tick}:q${quantized(pop.position, config.fallbackPositionQuantum)}:i${index}`;
}

function groupFlashUses(round: RoundData, config: FlashEffectivenessConfig): FlashUse[] {
  const uses = new Map<string, FlashUse>();
  const fallbackPops: FlashUse[] = [];
  round.events.forEach((event, index) => {
    if (event.type !== "utility" || event.phase !== "flash_exploded") return;
    const flashId = event.projectileId ?? fallbackFlashId(round, event, index, config);
    const use: FlashUse = {
      flashId,
      throwerId: event.throwerId ?? event.playerId,
      popTick: event.tick,
      position: event.position,
      popEventIndex: index,
      victimEvents: [],
      limitations: event.projectileId ? [] : ["projectile ID missing; deterministic fallback includes the unique pop event index"],
      confidence: event.projectileId ? 1 : 0.72,
    };
    uses.set(flashId, use);
    if (!event.projectileId) fallbackPops.push(use);
  });

  round.events.forEach((event, index) => {
    if (event.type !== "flash") return;
    let use = event.projectileId ? uses.get(event.projectileId) : undefined;
    if (!use && !event.projectileId) {
      const candidates = fallbackPops.filter((candidate) => candidate.popTick === event.tick && candidate.throwerId === event.attackerId);
      if (candidates.length === 1) use = candidates[0];
    }
    if (!use) {
      const flashId = event.projectileId ?? `flash:fallback:r${round.number}:p${event.attackerId ?? "unknown"}:t${event.tick}:victim${event.victimId}:i${index}`;
      use = {
        flashId,
        throwerId: event.attackerId,
        popTick: event.tick,
        victimEvents: [],
        limitations: event.projectileId
          ? ["flash explosion event missing; pop position unavailable"]
          : ["projectile ID and unambiguous explosion correlation missing; victim event kept separate"],
        confidence: event.projectileId ? 0.82 : 0.48,
      };
      uses.set(flashId, use);
    }
    use.victimEvents.push({ event, index });
  });

  return [...uses.values()].sort((a, b) => a.popTick - b.popTick || a.flashId.localeCompare(b.flashId));
}

function evidenceForEvent(round: RoundData, index: number, event: RoundEvent, playerId?: string, enemyId?: string): FlashContactEvidence {
  let evidenceType: FlashContactEvidence["evidenceType"] = "weapon_fire";
  let reliability: FlashContactEvidence["reliability"] = "low";
  if (event.type === "damage") {
    evidenceType = event.attackerId === playerId ? "damage_dealt" : "damage_received";
    reliability = "high";
  } else if (event.type === "elimination") {
    evidenceType = event.attackerId === playerId ? "kill" : "death";
    reliability = "high";
  } else if (event.type === "flash") {
    evidenceType = "flash_victim";
    reliability = "high";
  } else if (event.type === "utility") {
    evidenceType = "flash_pop";
    reliability = "high";
  }
  return { id: eventId(round.number, index, event), tick: event.tick, demoFrame: event.demoFrame, demoTimeMs: event.demoTimeMs, evidenceType, reliability, playerId, enemyId, sourceIndex: index };
}

function eventInvolvesPlayer(event: RoundEvent, playerId: string): string | undefined {
  if (event.type === "damage" || event.type === "elimination") {
    if (event.attackerId === playerId) return event.victimId;
    if (event.victimId === playerId) return event.attackerId;
  }
  return undefined;
}

function reliableContacts(round: RoundData, playerId: string, fromTick: number, toTick: number, config: FlashEffectivenessConfig): FlashContactEvidence[] {
  const contacts: FlashContactEvidence[] = [];
  round.events.forEach((event, index) => {
    if (event.tick < fromTick || event.tick > toTick) return;
    const enemyId = eventInvolvesPlayer(event, playerId);
    if (enemyId && (event.type === "damage" || event.type === "elimination")) contacts.push(evidenceForEvent(round, index, event, playerId, enemyId));
    if (event.type === "weapon_fire" && event.playerId === playerId) {
      const followupTicks = ticksForMs(round, config.weaponFireFollowupMs);
      const followed = round.events.some((candidate) => candidate.tick >= event.tick && candidate.tick <= event.tick + followupTicks && Boolean(eventInvolvesPlayer(candidate, playerId)));
      contacts.push({ ...evidenceForEvent(round, index, event, playerId), reliability: followed ? "medium" : "low" });
    }
  });
  round.engineSpottedTransitions.forEach((transition, index) => {
    if (transition.tick < fromTick || transition.tick > toTick) return;
    for (const observerId of transition.addedSpotterIds) {
      if (observerId !== playerId && transition.spottedPlayerId !== playerId) continue;
      const enemyId = observerId === playerId ? transition.spottedPlayerId : observerId;
      contacts.push({ id: `${spottedId(round.number, index, transition)}:${observerId}`, tick: transition.tick, demoFrame: transition.demoFrame, demoTimeMs: transition.demoTimeMs, evidenceType: "engine_spotted", reliability: "medium", playerId, enemyId, sourceIndex: index });
    }
  });
  return contacts.sort((a, b) => a.tick - b.tick || a.id.localeCompare(b.id));
}

function latestStateAgeMs(round: RoundData, playerId: string, tick: number): number | undefined {
  const state = round.states.filter((candidate) => candidate.playerId === playerId && candidate.tick <= tick).sort((a, b) => b.tick - a.tick)[0];
  return state ? (tick - state.tick) * 1_000 / round.tickRate : undefined;
}

function scoreDuration(durationMs: number, config: FlashEffectivenessConfig): number {
  return Math.min(1, Math.max(0, durationMs / config.durationNormalizationMs));
}

function roundScore(value: number): number { return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10; }

export function analyzeFlashEffectiveness(round: RoundData, options: Partial<FlashEffectivenessConfig> = {}): FlashEvaluation[] {
  const config = { ...FLASH_EFFECTIVENESS_V1_CONFIG, ...options };
  const players = new Map(round.players.map((player) => [player.id, player]));
  const horizonTicks = ticksForMs(round, config.contactHorizonMs);

  return groupFlashUses(round, config).map((use, useIndex) => {
    const thrower = use.throwerId ? players.get(use.throwerId) : undefined;
    const evidence: FlashContactEvidence[] = [];
    if (use.popEventIndex !== undefined) evidence.push(evidenceForEvent(round, use.popEventIndex, round.events[use.popEventIndex]!));
    const limitations = [...use.limitations];
    if (!use.throwerId) limitations.push("thrower unavailable");
    if (!thrower?.teamId) limitations.push("thrower team unavailable");
    if (round.status !== "official") limitations.push(`round status is ${round.status}`);

    let enemyImpactScore = 0, teammateCostScore = 0, exploitationScore = 0;
    let converted = false, harmfulOverlap = false, lateContact = false, onlyLowContact = false;
    const tags = new Set<string>();
    const victimImpacts: FlashVictimImpact[] = use.victimEvents
      .sort((a, b) => a.event.victimId.localeCompare(b.event.victimId) || a.index - b.index)
      .map(({ event, index }) => {
        const victim = players.get(event.victimId);
        const relation = relationOf(victim, thrower);
        const endTick = event.tick + ticksForMs(round, event.durationMs);
        const contacts = reliableContacts(round, event.victimId, event.tick, use.popTick + horizonTicks, config);
        const overlapping = contacts.filter((contact) => contact.tick <= endTick && contact.reliability !== "low");
        const after = contacts.filter((contact) => contact.tick > endTick && contact.reliability !== "low");
        const high = overlapping.filter((contact) => contact.reliability === "high");
        const contactOverlapMs = overlapping.length ? Math.max(0, (endTick - overlapping[0]!.tick) * 1_000 / round.tickRate) : undefined;
        const impactLimitations = ["flash duration is total engine-recorded affected time, not exact full-white time", "flashMaxAlpha unavailable in canonical input"];
        const age = latestStateAgeMs(round, event.victimId, event.tick);
        if (age === undefined) impactLimitations.push("sampled player state unavailable at flash start");
        else if (age > config.maxStateAgeMs) impactLimitations.push(`sampled player state is ${Math.round(age)}ms old`);
        if (relation === "unknown") impactLimitations.push("victim team relationship unavailable");
        evidence.push(evidenceForEvent(round, index, event, event.victimId));
        for (const contact of contacts) if (!evidence.some((item) => item.id === contact.id)) evidence.push(contact);
        const strength = scoreDuration(event.durationMs, config);
        if (relation === "enemy") {
          tags.add("enemyAffected");
          enemyImpactScore += strength * (overlapping.length ? 65 : 35);
          const friendlyConversions = high.filter((contact) => {
            const source = round.events[contact.sourceIndex];
            if (!source || (source.type !== "damage" && source.type !== "elimination")) return false;
            const attacker = players.get(source.attackerId);
            return source.victimId === event.victimId && Boolean(thrower?.teamId && attacker?.teamId === thrower.teamId);
          });
          if (friendlyConversions.length) {
            converted = true; tags.add("convertedToDamage");
            if (friendlyConversions.some((contact) => round.events[contact.sourceIndex]?.type === "elimination")) tags.add("convertedToKill");
            exploitationScore += friendlyConversions.reduce((sum, contact) => sum + (contact.evidenceType === "kill" ? 70 : 30), 0);
          } else if (after.length) lateContact = true;
        } else if (relation === "teammate" || relation === "self") {
          tags.add(relation === "self" ? "selfFlash" : "teamflash");
          const risky = high.filter((contact) => contact.evidenceType === "damage_received" || contact.evidenceType === "death");
          teammateCostScore += strength * (risky.some((contact) => contact.evidenceType === "death") ? 100 : risky.length ? 70 : overlapping.length ? 25 : 5);
          harmfulOverlap ||= risky.length > 0;
          if (!overlapping.length) tags.add("recoveredBeforeContact");
        }
        if (overlapping.length) tags.add("contactOverlap");
        if (contacts.length > 0 && contacts.every((contact) => contact.reliability === "low")) onlyLowContact = true;
        return {
          victimId: event.victimId,
          victimTeamId: victim?.teamId,
          relation,
          flashStartTick: event.tick,
          flashEndTick: endTick,
          durationMs: event.durationMs,
          contactOverlapMs,
          affectedAtContact: overlapping.length > 0,
          evidenceIds: [eventId(round.number, index, event), ...contacts.map((contact) => contact.id)],
          limitations: impactLimitations,
        };
      });

    if (victimImpacts.length === 0) limitations.push("no victim flash events were correlated to this pop");
    if (victimImpacts.some((impact) => impact.relation === "unknown")) limitations.push("one or more victim team relationships are unknown");
    if (victimImpacts.every((impact) => impact.maxAlpha === undefined)) { limitations.push("flashMaxAlpha unavailable; scoring uses duration only"); tags.add("missingMaxAlpha"); }
    if (use.limitations.some((item) => item.includes("projectile ID"))) tags.add("missingProjectileId");
    if (onlyLowContact) { limitations.push("contact evidence contains standalone weapon fire only"); tags.add("ambiguousContact"); }
    if (lateContact) tags.add("contactAfterEffect");
    if (!converted && victimImpacts.some((impact) => impact.relation === "enemy")) tags.add("noVerifiedConversion");

    enemyImpactScore = roundScore(enemyImpactScore);
    teammateCostScore = roundScore(teammateCostScore);
    exploitationScore = roundScore(exploitationScore);
    let primary: FlashEvaluation["primary"] = "uncertain";
    const enemySignificant = victimImpacts.some((impact) => impact.relation === "enemy" && impact.durationMs >= config.significantDurationMs);
    const teammateAffected = victimImpacts.some((impact) => impact.relation === "teammate" || impact.relation === "self");
    if (round.status !== "partial" && converted && (!harmfulOverlap || enemyImpactScore > teammateCostScore)) primary = "effective";
    else if (harmfulOverlap) primary = "harmful";
    else if (enemySignificant && lateContact) primary = "mistimed";
    else if (enemySignificant) primary = "unconverted";
    else if (teammateAffected) primary = "harmless_teamflash";

    let confidence = use.confidence;
    confidence -= Math.min(0.35, limitations.length * 0.04);
    if (victimImpacts.some((impact) => impact.limitations.some((item) => item.includes("sampled player state")))) confidence -= 0.1;
    if (onlyLowContact) confidence -= 0.15;
    if (round.status === "partial") { confidence -= 0.25; primary = "uncertain"; }
    confidence = Math.round(Math.max(0.1, Math.min(1, confidence)) * 100) / 100;
    const sortedEvidence = evidence.sort((a, b) => a.tick - b.tick || a.id.localeCompare(b.id));
    return {
      id: `flash-evaluation:r${round.number}:${useIndex}:${use.flashId}`,
      analysisVersion: FLASH_ANALYSIS_VERSION,
      roundNumber: round.number,
      flashId: use.flashId,
      throwerId: use.throwerId,
      popTick: use.popTick,
      position: use.position,
      primary,
      tags: [...tags].sort(),
      enemyImpactScore,
      teammateCostScore,
      exploitationScore,
      victimImpacts,
      confidence,
      evidenceIds: sortedEvidence.map((item) => item.id),
      evidence: sortedEvidence,
      limitations: [...new Set(limitations)].sort(),
    };
  });
}

export function buildRoundSceneFeatureV1(evaluations: FlashEvaluation[]): RoundSceneFeatureV1 {
  return {
    featureVersion: "round-scene-v1",
    analyzerVersion: FLASH_ANALYSIS_VERSION,
    flashCount: evaluations.length,
    enemyFlashImpactMs: evaluations.flatMap((item) => item.victimImpacts).filter((impact) => impact.relation === "enemy").reduce((sum, impact) => sum + impact.durationMs, 0),
    teammateFlashImpactMs: evaluations.flatMap((item) => item.victimImpacts).filter((impact) => impact.relation === "teammate" || impact.relation === "self").reduce((sum, impact) => sum + impact.durationMs, 0),
    effectiveFlashCount: evaluations.filter((item) => item.primary === "effective").length,
    harmfulFlashCount: evaluations.filter((item) => item.primary === "harmful").length,
    mistimedFlashCount: evaluations.filter((item) => item.primary === "mistimed").length,
    unconvertedFlashCount: evaluations.filter((item) => item.primary === "unconverted").length,
    flashContactOverlapCount: evaluations.flatMap((item) => item.victimImpacts).filter((impact) => impact.affectedAtContact).length,
  };
}
