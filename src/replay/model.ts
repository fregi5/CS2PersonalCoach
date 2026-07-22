// Compatibility export: Replay Bundle types are platform-neutral and live in replay-types.
export type * from "../../packages/replay-types/src/index.ts";

import type { RoundEvent } from "../domain/model.ts";
import type { RadarPosition, Vec2, Vec3 } from "../../packages/replay-types/src/index.ts";

// The builder accepts canonical events and adds slot/radar fields without changing event clocks.
export type ReplayEvent = Omit<RoundEvent, "playerId" | "attackerId" | "victimId" | "assisterId" | "throwerId"> & {
  world?: Vec2 | Vec3;
  radar?: RadarPosition;
  playerSlot?: number; attackerSlot?: number; victimSlot?: number; assisterSlot?: number; throwerSlot?: number;
  playerId?: string; attackerId?: string; victimId?: string; assisterId?: string; throwerId?: string;
};
