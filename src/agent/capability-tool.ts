import { staticGeometryLosCapability } from "../collision/model.ts";
import { createTool } from "./tool-factory.ts";

function capabilities(mapId: string) {
  const geometry = staticGeometryLosCapability();
  return {
    mapId, scope: "current_agent_runtime_not_all_files_on_disk",
    facts: { roundContext: true, eventTimeline: true, deathContext: true },
    distanceScreening: { available: true, provesShootingOpportunity: false },
    flashSupport: { available: true, semantics: "retrospective_heuristic_requires_recorded_events" },
    geometry: { ...geometry, assetConnectedToAgent: false },
    smoke: { implementationExists: true, calibratedEvaluatorConnectedToAgent: false },
    shootingOpportunity: {
      status: "unavailable", conclusion: "unknown",
      blockers: [
        "No verified collision asset is supplied to the current agent tool context.",
        "Production geometry gate is disabled until coordinate alignment and visual groups are verified.",
        "No calibrated smoke evaluator is connected to this runtime.",
        "FOV, flash, weapon readiness and temporal sampling require additional validated integration.",
      ],
    },
    requirementsToEnable: [
      "Audit source/provenance and map identity; manually validate coordinate alignment and visual collision groups.",
      "Calibrate geometry rays and smoke behavior against game/client evidence.",
      "Connect server-controlled evaluators and expose exact rays, eye/target points, ticks and validation metadata.",
      "Validate multi-frame weapon/flash/state evidence before claiming an actionable shooting window.",
    ],
  };
}

export const getAnalysisCapabilitiesTool = createTool<Record<string, never>, ReturnType<typeof capabilities>>({
  name: "get_analysis_capabilities",
  description: "Check current runtime capabilities before investigating LOS or actual shooting opportunities. Reports runtime gates, not match facts. Current geometry/smoke production evaluators are not connected; do not infer true visibility from spotted or distance.",
  version: "analysis-capabilities-v1",
  inputSchema: { type: "object", properties: {}, required: [], additionalProperties: false },
  handler(_input, context) {
    return {
      result: capabilities(context.match.mapId),
      limitations: ["This successful capability query does not mean shooting opportunity is evaluable.",
        "No match-level evidence is generated. Local asset existence does not establish production readiness."],
    };
  },
});
