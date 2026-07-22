const reasons: Record<number, string> = {
  0: "Still in progress", 1: "Target bombed", 7: "Bomb defused", 8: "CT eliminated T", 9: "T eliminated CT", 10: "Round draw", 11: "Hostages rescued", 12: "Target saved", 13: "Hostages not rescued", 14: "T not escaped", 15: "VIP not escaped", 16: "Game start", 17: "T surrendered", 18: "CT surrendered",
};
export function roundEndReasonLabel(value: number | undefined): string { return value === undefined ? "数据不可用" : reasons[value] ?? `Unknown reason (${value})`; }
