import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

interface Manifest { rounds: Array<{ roundNumber: number; auditoryFile?: string }> }
interface AudioEvidence {
  evidenceId: string; tick: number; listenerPlayerId: string; soundType: string; distanceXY?: number; audibleRadius?: number; radiusRatio?: number;
  radiusSource: string; physicalAudibility: string; noticeability: string; noticeabilityScore: number; noticeabilityFactors?: Record<string, number>;
  possibleSourceAreaIds: string[]; approximateDirectionDegrees?: number; distanceBand?: string; confidence: number; unavailableContext: string[];
}
const [bundleArg, outputArg] = process.argv.slice(2);
if (!bundleArg || !outputArg) throw new Error("usage: export-auditory-diagnostic <bundle-dir> <output.json>");
const bundle = resolve(bundleArg), output = resolve(outputArg);
const manifest = JSON.parse(await readFile(join(bundle, "manifest.json"), "utf8")) as Manifest;
let selected: { roundNumber: number; evidence: AudioEvidence } | undefined;
for (const entry of manifest.rounds) {
  if (!entry.auditoryFile) continue;
  const document = JSON.parse(await readFile(join(bundle, entry.auditoryFile), "utf8")) as { evidence: AudioEvidence[] };
  const evidence = document.evidence.find(item => item.noticeability === "possibly_noticed" && (item.radiusRatio ?? 0) >= .75) ?? document.evidence[0];
  if (evidence) { selected = { roundNumber: entry.roundNumber, evidence }; break; }
}
if (!selected) throw new Error("bundle contains no public auditory evidence");
const item = selected.evidence;
const diagnostic = {
  tick: item.tick, roundNumber: selected.roundNumber, observerPlayerId: item.listenerPlayerId,
  soundReception: {
    soundEventId: item.evidenceId, soundType: item.soundType, distanceXY: item.distanceXY, audibleRadius: item.audibleRadius,
    radiusRatio: item.radiusRatio, radiusSource: item.radiusSource, physicalAudibility: item.physicalAudibility,
    noticeability: item.noticeability, noticeabilityScore: item.noticeabilityScore, factors: item.noticeabilityFactors,
  },
  auditoryContact: {
    lastHeardTick: item.tick, informationAgeTicks: 0, possibleSourceAreaIds: item.possibleSourceAreaIds,
    approximateDirectionDegrees: item.approximateDirectionDegrees, distanceBand: item.distanceBand, inferredMovement: "unknown",
    possibleEnemyCountMin: 1, confidence: item.confidence, evidenceIds: [item.evidenceId], unavailableContext: item.unavailableContext,
  },
  assertions: {
    emitterIdentityExcluded: true, exactEmitterPositionExcluded: true, futureEventsUsed: false,
    interpretation: "possibly_noticed is uncertain context, not proof that the player heard or noticed the sound",
  },
};
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(diagnostic, null, 2));
console.log(output);
