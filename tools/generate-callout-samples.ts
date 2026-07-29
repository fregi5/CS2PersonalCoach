import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

interface ManifestRound {
  roundNumber: number;
  file: string;
}

interface Manifest {
  matchId: string;
  mapId: string;
  rounds: ManifestRound[];
}

interface Player {
  slot: number;
  id: string;
  name: string;
  teamId: string;
  side?: string;
}

interface PlayerState {
  slot: number;
  world: { x: number; y: number; z?: number };
  radar: { x: number; y: number; level?: string; outOfBounds?: boolean };
  yaw?: number;
  health: number;
  alive: boolean;
  weapon?: { name: string };
}

interface Frame {
  tick: number;
  demoFrame: number;
  timeMs?: number;
  players: PlayerState[];
}

interface ReplayRound {
  roundNumber: number;
  startTick: number;
  endTick: number;
  frames: Frame[];
}

interface Candidate {
  round: number;
  tick: number;
  demoFrame: number;
  demoTimeMs: number | null;
  roundTimeMs: number | null;
  player: Player;
  state: PlayerState;
  cellCount: number;
}

interface OutputSample {
  sampleId: string;
  round: number;
  tick: number;
  demoFrame: number;
  demoTimeMs: number | null;
  demoTimeSeconds: number | null;
  demoTime: string;
  roundTimeMs: number | null;
  roundTime: string;
  playerSlot: number;
  playerId: string;
  playerName: string;
  side: string | null;
  worldX: number;
  worldY: number;
  worldZ: number | null;
  radarX: number;
  radarY: number;
  radarLevel: string | null;
  yaw: number | null;
  health: number;
  weapon: string | null;
  spatialCellOccurrences: number;
  confirmedCalloutId: string;
  confirmedCalloutName: string;
  notes: string;
}

function argument(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1]! : fallback;
}

function numericArgument(name: string, fallback: number): number {
  const value = Number(argument(name, String(fallback)));
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
  return value;
}

function squaredDistance(a: Candidate, b: Candidate): number {
  const dx = a.state.radar.x - b.state.radar.x;
  const dy = a.state.radar.y - b.state.radar.y;
  return dx * dx + dy * dy;
}

function chooseSpatiallyDiverse(candidates: Candidate[], count: number): Candidate[] {
  if (candidates.length <= count) return [...candidates];
  const remaining = [...candidates];
  remaining.sort((a, b) => b.cellCount - a.cellCount || a.round - b.round || a.tick - b.tick);
  const selected = [remaining.shift()!];
  while (selected.length < count && remaining.length) {
    let bestIndex = 0;
    let bestScore = -1;
    for (let index = 0; index < remaining.length; index++) {
      const candidate = remaining[index]!;
      const distance = Math.min(...selected.map(item => squaredDistance(candidate, item)));
      const score = distance * (1 + Math.log2(candidate.cellCount + 1) * 0.12);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    selected.push(remaining.splice(bestIndex, 1)[0]!);
  }
  return selected;
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function formatClock(milliseconds: number | null): string {
  if (milliseconds === null) return "";
  const total = Math.max(0, Math.round(milliseconds));
  const minutes = Math.floor(total / 60_000);
  const seconds = Math.floor(total / 1_000) % 60;
  const millis = total % 1_000;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

function xml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

async function main(): Promise<void> {
  const bundle = resolve(argument("--bundle", "output/9214543212454230284_0-player-v1-radar"));
  const output = resolve(argument("--output", "diagnostics/mirage-callout-samples"));
  const mapImage = resolve(argument("--map-image", "maps/mirage/de_mirage_radar_psd.png"));
  const count = Math.round(numericArgument("--count", 36));
  const gridSize = numericArgument("--grid-size", 48);
  const frameStride = Math.round(numericArgument("--frame-stride", 5));

  const manifest = JSON.parse(await readFile(join(bundle, "manifest.json"), "utf8")) as Manifest;
  if (manifest.mapId !== "de_mirage") throw new Error(`expected de_mirage bundle, got ${manifest.mapId}`);
  const playersDocument = JSON.parse(await readFile(join(bundle, "players.json"), "utf8")) as { players: Player[] };
  const players = new Map(playersDocument.players.map(player => [player.slot, player]));
  const cells = new Map<string, Candidate[]>();

  for (const entry of manifest.rounds) {
    const round = JSON.parse(await readFile(join(bundle, entry.file), "utf8")) as ReplayRound;
    const origin = round.frames.find(frame => typeof frame.timeMs === "number")?.timeMs;
    for (let frameIndex = 0; frameIndex < round.frames.length; frameIndex += frameStride) {
      const frame = round.frames[frameIndex]!;
      for (const state of frame.players) {
        if (!state.alive || state.radar.outOfBounds || !Number.isFinite(state.radar.x) || !Number.isFinite(state.radar.y)) continue;
        const player = players.get(state.slot);
        if (!player) continue;
        const key = `${Math.floor(state.radar.x / gridSize)}:${Math.floor(state.radar.y / gridSize)}`;
        const list = cells.get(key) ?? [];
        list.push({
          round: round.roundNumber,
          tick: frame.tick,
          demoFrame: frame.demoFrame,
          demoTimeMs: typeof frame.timeMs === "number" ? frame.timeMs : null,
          roundTimeMs: typeof frame.timeMs === "number" && typeof origin === "number" ? frame.timeMs - origin : null,
          player,
          state,
          cellCount: 0,
        });
        cells.set(key, list);
      }
    }
  }

  const representatives: Candidate[] = [];
  for (const list of cells.values()) {
    const centerX = list.reduce((sum, item) => sum + item.state.radar.x, 0) / list.length;
    const centerY = list.reduce((sum, item) => sum + item.state.radar.y, 0) / list.length;
    const representative = [...list].sort((a, b) => {
      const ad = (a.state.radar.x - centerX) ** 2 + (a.state.radar.y - centerY) ** 2;
      const bd = (b.state.radar.x - centerX) ** 2 + (b.state.radar.y - centerY) ** 2;
      return ad - bd || a.round - b.round || a.tick - b.tick;
    })[0]!;
    representatives.push({ ...representative, cellCount: list.length });
  }

  const chosen = chooseSpatiallyDiverse(representatives, count);
  const samples: OutputSample[] = chosen.map((item, index) => ({
    sampleId: `M${String(index + 1).padStart(2, "0")}`,
    round: item.round,
    tick: item.tick,
    demoFrame: item.demoFrame,
    demoTimeMs: item.demoTimeMs,
    demoTimeSeconds: item.demoTimeMs === null ? null : item.demoTimeMs / 1_000,
    demoTime: formatClock(item.demoTimeMs),
    roundTimeMs: item.roundTimeMs,
    roundTime: formatClock(item.roundTimeMs),
    playerSlot: item.player.slot,
    playerId: item.player.id,
    playerName: item.player.name,
    side: item.player.side ?? null,
    worldX: item.state.world.x,
    worldY: item.state.world.y,
    worldZ: item.state.world.z ?? null,
    radarX: item.state.radar.x,
    radarY: item.state.radar.y,
    radarLevel: item.state.radar.level ?? null,
    yaw: item.state.yaw ?? null,
    health: item.state.health,
    weapon: item.state.weapon?.name ?? null,
    spatialCellOccurrences: item.cellCount,
    confirmedCalloutId: "",
    confirmedCalloutName: "",
    notes: "",
  }));

  await mkdir(dirname(output), { recursive: true });
  const document = {
    format: "tactical-fps-callout-samples",
    version: "1.0",
    sourceMatchId: manifest.matchId,
    mapId: manifest.mapId,
    selection: {
      method: "occupied radar-grid representatives with deterministic farthest-point coverage",
      count: samples.length,
      gridSize,
      frameStride,
      note: "Names are intentionally blank. Confirm them against the CS2 client or trusted callout image.",
    },
    samples,
  };
  await writeFile(`${output}.json`, `${JSON.stringify(document, null, 2)}\n`);

  const headers = Object.keys(samples[0] ?? {}) as Array<keyof OutputSample>;
  const csv = [headers.join(","), ...samples.map(sample => headers.map(header => csvCell(sample[header])).join(","))].join("\n");
  // UTF-8 BOM keeps Chinese player names readable when the CSV is opened
  // directly in Excel on Windows.
  await writeFile(`${output}.csv`, `\uFEFF${csv}\n`, "utf8");
  const playerHeaders: Array<keyof Player> = ["slot", "id", "name", "teamId", "side"];
  const playerCsv = [
    playerHeaders.join(","),
    ...playersDocument.players
      .sort((a, b) => a.slot - b.slot)
      .map(player => playerHeaders.map(header => csvCell(player[header])).join(",")),
  ].join("\n");
  await writeFile(`${output}-players.csv`, `\uFEFF${playerCsv}\n`, "utf8");

  const imageData = (await readFile(mapImage)).toString("base64");
  const points = samples.map(sample => {
    const x = sample.radarX;
    const y = sample.radarY;
    return `<g><circle cx="${x}" cy="${y}" r="11" fill="#00d4ff" fill-opacity="0.9" stroke="#001018" stroke-width="3"/><text x="${x}" y="${y + 4}" text-anchor="middle" font-family="Arial,sans-serif" font-size="10" font-weight="700" fill="#001018">${xml(sample.sampleId.replace("M", ""))}</text></g>`;
  }).join("");
  const legend = samples.map((sample, index) => {
    const column = Math.floor(index / 18);
    const row = index % 18;
    const x = 1038 + column * 285;
    const y = 30 + row * 30;
    return `<text x="${x}" y="${y}" font-family="Arial,sans-serif" font-size="14" fill="#e6edf3">${xml(sample.sampleId)} · Demo ${xml(sample.demoTime)} · R${sample.round} T${sample.tick} · ${xml(sample.playerName)}</text>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1620" height="1024" viewBox="0 0 1620 1024">
<rect width="1620" height="1024" fill="#080d14"/>
<image href="data:image/png;base64,${imageData}" x="0" y="0" width="1024" height="1024"/>
${points}
<text x="1038" y="990" font-family="Arial,sans-serif" font-size="13" fill="#9fb0c3">填写 ${xml(basename(`${output}.csv`))} 的 confirmedCalloutId / Name。</text>
${legend}
</svg>`;
  await writeFile(`${output}.svg`, svg);

  console.log(JSON.stringify({
    bundle,
    mapImage,
    occupiedCells: cells.size,
    samples: samples.length,
    json: `${output}.json`,
    csv: `${output}.csv`,
    playersCsv: `${output}-players.csv`,
    svg: `${output}.svg`,
    firstSamples: samples.slice(0, 5).map(sample => ({
      sampleId: sample.sampleId,
      round: sample.round,
      tick: sample.tick,
      demoTime: sample.demoTime,
      player: sample.playerName,
      world: [sample.worldX, sample.worldY, sample.worldZ],
      radar: [sample.radarX, sample.radarY],
      roundTime: formatClock(sample.roundTimeMs),
    })),
  }, null, 2));
}

await main();
