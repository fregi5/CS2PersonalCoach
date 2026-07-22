import type { ReplayEvent, ReplayPlayer } from "../../../packages/replay-types/src/index.ts";

export function eventCategory(event: ReplayEvent): "kill" | "damage" | "weapon" | "flash" | "grenade" | "objective" | "other" {
  if (event.type === "elimination") return "kill"; if (event.type === "damage") return "damage"; if (event.type === "weapon_fire") return "weapon";
  if (event.type === "flash") return "flash"; if (event.type === "utility") return "grenade"; if (event.type === "objective") return "objective"; return "other";
}
export function eventLabel(event: ReplayEvent, players: Map<number, ReplayPlayer>): string {
  const name = (slot: unknown, raw: unknown) => typeof slot === "number" ? players.get(slot)?.name ?? `玩家 ${slot}` : typeof raw === "string" ? (raw === "world" ? "环境" : raw) : "未知";
  switch (eventCategory(event)) {
    case "kill": return `${name(event.attackerSlot, event.attackerId)} 击杀 ${name(event.victimSlot, event.victimId)} · ${event.weapon ?? "武器未知"}`;
    case "damage": return `${name(event.attackerSlot, event.attackerId)} → ${name(event.victimSlot, event.victimId)} · ${event.amount ?? "?"} 伤害`;
    case "weapon": return `${name(event.playerSlot, event.playerId)} 开火 · ${event.weapon ?? "武器未知"}`;
    case "flash": return `${name(event.attackerSlot, event.attackerId)} 闪光 ${name(event.victimSlot, event.victimId)}`;
    case "grenade": return `${name(event.throwerSlot ?? event.playerSlot, event.throwerId ?? event.playerId)} · ${event.utilityKind ?? "道具"} ${event.phase ?? ""}`;
    case "objective": return `${name(event.playerSlot, event.playerId)} · ${event.action ?? "目标事件"}`;
    default: return event.type;
  }
}
