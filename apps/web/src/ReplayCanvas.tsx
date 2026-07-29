import { useEffect, useMemo, useRef } from "react";
import { buildOmniscientScene, buildRoundIndex, resolveTacticalArea, type PlaybackEngine, type PlaybackSnapshot, type ReplayScene, type RoundIndex, type RouteDisplayMode, type TacticalArea } from "../../../packages/replay-core/src/index.ts";
import type { ReplayPlayer, ReplayRound } from "../../../packages/replay-types/src/index.ts";
import { radarToWorld, worldToRadar } from "../../../src/replay/map.ts";
import { calculateContainTransform, canvasToRadar, radarToCanvas, worldYawToCanvasRadians } from "./canvas-transform.ts";
import type { TacticalAreaDataset } from "./tactical-area-data.ts";

interface Props { engine: PlaybackEngine; round: ReplayRound; players: ReplayPlayer[]; radarUrl: string | null; selectedSlot: number | null; routeMode: RouteDisplayMode;
  dimUnselected: boolean; tacticalAreaDebug: TacticalAreaDataset | null; debugProbe: TacticalAreaDebugProbe | null; onDebugProbe(probe: TacticalAreaDebugProbe): void;
  informationAreaDataset: TacticalAreaDataset | null; buildInformationScene(snapshot: PlaybackSnapshot, index: RoundIndex, routeMode: RouteDisplayMode): ReplayScene | null;
  showLastKnown: boolean; showPossibleAreas: boolean; showWorldTruth: boolean;
  onSelectPlayer(slot: number): void; onSnapshot(snapshot: PlaybackSnapshot): void; onMetrics?(metrics: DrawMetrics): void }
export interface DrawMetrics { drawTimeMs: number; routePointCount: number }
export interface TacticalAreaDebugProbe { radar: { x: number; y: number }; world: { x: number; y: number } }

export function ReplayCanvas({ engine, round, players, radarUrl, selectedSlot, routeMode, dimUnselected, tacticalAreaDebug, debugProbe, onDebugProbe, informationAreaDataset, buildInformationScene, showLastKnown, showPossibleAreas, showWorldTruth, onSelectPlayer, onSnapshot, onMetrics }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null), imageRef = useRef<HTMLImageElement | null>(null), lastUiSync = useRef(0), markerPositions = useRef<Array<{ slot: number; x: number; y: number }>>([]);
  const index = useMemo(() => buildRoundIndex(round), [round]), playerMap = useMemo(() => new Map(players.map(player => [player.slot, player])), [players]);
  const sides = useMemo(() => new Map(round.participants?.map(player => [player.slot, player.side]) ?? []), [round]);
  const radarAreaPolygons = useMemo(() => tacticalAreaDebug ? new Map(tacticalAreaDebug.areas.map(area => [area.id, area.polygon.map(point => worldToRadar(point, tacticalAreaDebug.mapMetadata))])) : new Map(), [tacticalAreaDebug]);
  const informationAreaPolygons = useMemo(() => informationAreaDataset ? new Map(informationAreaDataset.areas.map(area => [area.id, area.polygon.map(point => worldToRadar(point, informationAreaDataset.mapMetadata))])) : new Map(), [informationAreaDataset]);

  useEffect(() => { imageRef.current = null; if (!radarUrl) return; const image = new Image(); image.onload = () => { imageRef.current = image; draw(); }; image.onerror = () => { imageRef.current = null; draw(); }; image.src = radarUrl;
    return () => { image.onload = null; image.onerror = null; }; }, [radarUrl]);

  function draw() {
    const started = performance.now(), canvas = canvasRef.current; if (!canvas) return; const rect = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * dpr)), height = Math.max(1, Math.round(rect.height * dpr)); if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const context = canvas.getContext("2d"); if (!context) return; context.setTransform(dpr, 0, 0, dpr, 0, 0); context.clearRect(0, 0, rect.width, rect.height);
    const image = imageRef.current, contentWidth = image?.naturalWidth || 1024, contentHeight = image?.naturalHeight || 1024, transform = calculateContainTransform(rect.width, rect.height, contentWidth, contentHeight);
    if (image) context.drawImage(image, transform.offsetX, transform.offsetY, transform.width, transform.height); else drawFallbackGrid(context, transform);
    const snapshot = engine.snapshot(), informationScene = buildInformationScene(snapshot, index, routeMode);
    const scene = informationScene ?? buildOmniscientScene(snapshot, index, routeMode, selectedSlot, round.events); markerPositions.current = [];
    const selectedState = selectedSlot === null ? undefined : snapshot.interpolatedPlayers.find(player => player.slot === selectedSlot);
    const areaResolution = tacticalAreaDebug && selectedState?.world && "z" in selectedState.world ? resolveTacticalArea(selectedState.world, tacticalAreaDebug.areas) : null;
    if (tacticalAreaDebug) drawTacticalAreaOverlay(context, transform, tacticalAreaDebug.areas, radarAreaPolygons, areaResolution);
    if (tacticalAreaDebug && debugProbe) drawDebugProbe(context, transform, debugProbe);
    if (informationScene && informationAreaDataset && showPossibleAreas) drawInformationAreas(context, transform, scene.possibleAreaIds ?? [], informationAreaPolygons);
    let routePointCount = 0;
    for (const route of scene.routes) for (const segment of route.segments) { routePointCount += segment.length; context.beginPath(); segment.forEach((item, pointIndex) => { const point = radarToCanvas(item.state.radar.x, item.state.radar.y, transform); pointIndex ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y); }); context.strokeStyle = sides.get(route.slot) === "T" ? "#f1a33c" : "#60a5fa"; context.lineWidth = route.slot === selectedSlot ? 4 : 2; context.globalAlpha = route.slot === selectedSlot ? 1 : .55; context.stroke(); }
    context.globalAlpha = 1;
    for (const effect of [...scene.effects, ...scene.highlights]) { const point = radarToCanvas(effect.radar.x, effect.radar.y, transform), phase = String(effect.event.phase ?? ""), activeArea = phase === "smoke_started" || phase === "fire_started"; context.beginPath(); context.arc(point.x, point.y, activeArea ? 28 : effect.event.type === "utility" ? 10 : 13, 0, Math.PI * 2); context.strokeStyle = effect.event.type === "elimination" ? "#ef4444" : phase.includes("smoke") ? "#94a3b8" : phase.includes("fire") ? "#f97316" : effect.event.type === "utility" ? "#22c55e" : "#fde047"; context.fillStyle = phase.includes("smoke") ? "rgba(148,163,184,.18)" : "rgba(249,115,22,.15)"; if (activeArea) context.fill(); context.lineWidth = 3; context.stroke(); }
    if (informationScene && informationAreaDataset && showLastKnown) for (const marker of scene.informationMarkers ?? []) {
      if (!marker.world) continue;
      const radar = worldToRadar(marker.world, informationAreaDataset.mapMetadata), point = radarToCanvas(radar.x, radar.y, transform);
      context.save(); context.globalAlpha = Math.max(.25, marker.confidence); context.setLineDash([5, 4]); context.beginPath(); context.arc(point.x, point.y, 11, 0, Math.PI * 2);
      context.strokeStyle = marker.scope === "directly_observed" ? "#facc15" : "#fb923c"; context.lineWidth = 3; context.stroke(); context.setLineDash([]);
      context.fillStyle = "#fff"; context.font = "600 10px system-ui"; context.textAlign = "center"; context.fillText(`${playerName(players, marker.enemyPlayerId)} · ${marker.informationAgeTicks}t`, point.x, point.y - 15); context.restore();
    }
    for (const state of scene.players) {
      if (!state.alive) continue;
      const point = radarToCanvas(state.radar.x, state.radar.y, transform), side = sides.get(state.slot), selected = state.slot === selectedSlot;
      context.globalAlpha = dimUnselected && selectedSlot !== null && !selected ? .32 : 1;
      context.beginPath(); context.arc(point.x, point.y, selected ? 10 : 8, 0, Math.PI * 2);
      context.fillStyle = selected && tacticalAreaDebug && areaResolution?.status === "unmatched" ? "#ef4444" : selected && tacticalAreaDebug && areaResolution?.status === "ambiguous" ? "#f97316" : side === "T" ? "#f1a33c" : "#60a5fa";
      context.fill(); context.lineWidth = selected ? 3 : 1.5; context.strokeStyle = selected ? "#fff" : "#111827"; context.stroke();
      const angle = worldYawToCanvasRadians(state.yaw ?? 0); context.beginPath(); context.moveTo(point.x, point.y); context.lineTo(point.x + Math.cos(angle) * 17, point.y + Math.sin(angle) * 17); context.strokeStyle = "#fff"; context.lineWidth = 2; context.stroke();
      context.font = "600 11px system-ui"; context.textAlign = "center"; context.fillStyle = "white"; context.strokeStyle = "#111827"; context.lineWidth = 3; const label = `${playerMap.get(state.slot)?.name ?? state.slot} · ${state.health}`; context.strokeText(label, point.x, point.y - 13); context.fillText(label, point.x, point.y - 13);
      if ((state.flashedMs ?? 0) > 0) { context.beginPath(); context.arc(point.x, point.y, 13, 0, Math.PI * 2); context.strokeStyle = "#fef08a"; context.lineWidth = 2; context.stroke(); }
      markerPositions.current.push({ slot: state.slot, ...point });
    }
    if (informationScene && showWorldTruth) {
      const displayed = new Set(scene.players.map(player => player.slot));
      for (const truth of snapshot.interpolatedPlayers.filter(player => player.alive && !displayed.has(player.slot))) {
        const point = radarToCanvas(truth.radar.x, truth.radar.y, transform);
        context.save(); context.globalAlpha = .45; context.beginPath(); context.rect(point.x - 8, point.y - 8, 16, 16); context.strokeStyle = "#f0abfc"; context.lineWidth = 2; context.stroke();
        context.font = "700 9px system-ui"; context.textAlign = "center"; context.fillStyle = "#f0abfc"; context.fillText("WORLD TRUTH", point.x, point.y - 12); context.restore();
      }
    }
    context.globalAlpha = 1; onMetrics?.({ drawTimeMs: performance.now() - started, routePointCount });
  }

  useEffect(() => { let animation = 0; const frame = (now: number) => { engine.update(now); draw(); if (now - lastUiSync.current > 100 || !engine.playing) { onSnapshot(engine.snapshot()); lastUiSync.current = now; } if (engine.playing) animation = requestAnimationFrame(frame); };
    draw(); onSnapshot(engine.snapshot()); if (engine.playing) animation = requestAnimationFrame(frame); const resize = new ResizeObserver(draw); if (canvasRef.current) resize.observe(canvasRef.current); return () => { cancelAnimationFrame(animation); resize.disconnect(); }; }, [engine, round, selectedSlot, routeMode, dimUnselected, radarUrl, tacticalAreaDebug, radarAreaPolygons, debugProbe, informationAreaDataset, informationAreaPolygons, buildInformationScene, showLastKnown, showPossibleAreas, showWorldTruth, engine.playing]);

  return <canvas ref={canvasRef} aria-label="回放地图" onClick={event => {
    const rect = event.currentTarget.getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top;
    const hit = markerPositions.current.find(marker => Math.hypot(marker.x - x, marker.y - y) <= 14); if (hit) onSelectPlayer(hit.slot);
    if (!tacticalAreaDebug) return;
    const image = imageRef.current, transform = calculateContainTransform(rect.width, rect.height, image?.naturalWidth || 1024, image?.naturalHeight || 1024);
    const radar = canvasToRadar(x, y, transform, tacticalAreaDebug.mapMetadata.radarWidth, tacticalAreaDebug.mapMetadata.radarHeight);
    if (!radar.outOfBounds) onDebugProbe({ radar: { x: radar.x, y: radar.y }, world: radarToWorld(radar, tacticalAreaDebug.mapMetadata) });
  }} />;
}

function playerName(players: ReplayPlayer[], id: string): string { return players.find(player => player.id === id)?.name ?? id; }

function drawInformationAreas(context: CanvasRenderingContext2D, transform: ReturnType<typeof calculateContainTransform>, areaIds: string[], polygons: Map<string, Array<{ x: number; y: number }>>) {
  context.save();
  for (const areaId of areaIds) {
    const polygon = polygons.get(areaId); if (!polygon?.length) continue;
    context.beginPath(); polygon.forEach((point, index) => { const canvas = radarToCanvas(point.x, point.y, transform); index ? context.lineTo(canvas.x, canvas.y) : context.moveTo(canvas.x, canvas.y); }); context.closePath();
    context.fillStyle = "rgba(168,85,247,.14)"; context.strokeStyle = "rgba(216,180,254,.8)"; context.lineWidth = 2; context.fill(); context.stroke();
  }
  context.restore();
}

function drawDebugProbe(context: CanvasRenderingContext2D, transform: ReturnType<typeof calculateContainTransform>, probe: TacticalAreaDebugProbe) {
  const point = radarToCanvas(probe.radar.x, probe.radar.y, transform);
  context.save();
  context.beginPath(); context.arc(point.x, point.y, 6, 0, Math.PI * 2);
  context.fillStyle = "#f43f5e"; context.fill(); context.strokeStyle = "#fff"; context.lineWidth = 2; context.stroke();
  context.beginPath(); context.moveTo(point.x - 12, point.y); context.lineTo(point.x + 12, point.y); context.moveTo(point.x, point.y - 12); context.lineTo(point.x, point.y + 12);
  context.strokeStyle = "#f43f5e"; context.lineWidth = 1.5; context.stroke();
  context.restore();
}

function drawTacticalAreaOverlay(context: CanvasRenderingContext2D, transform: ReturnType<typeof calculateContainTransform>, areas: TacticalArea[], polygons: Map<string, Array<{ x: number; y: number }>>, resolution: ReturnType<typeof resolveTacticalArea> | null) {
  const candidates = new Set(resolution?.candidateAreas.map(area => area.id) ?? resolution?.xyCandidateAreas.map(area => area.id) ?? []);
  for (const area of areas) {
    const polygon = polygons.get(area.id);
    if (!polygon?.length) continue;
    const selected = resolution?.selectedArea?.id === area.id, candidate = candidates.has(area.id);
    context.beginPath();
    polygon.forEach((point, index) => { const canvasPoint = radarToCanvas(point.x, point.y, transform); index ? context.lineTo(canvasPoint.x, canvasPoint.y) : context.moveTo(canvasPoint.x, canvasPoint.y); });
    context.closePath();
    context.fillStyle = selected ? "rgba(34,197,94,.22)" : candidate ? "rgba(249,115,22,.12)" : "rgba(34,211,238,.035)";
    context.strokeStyle = selected ? "#22c55e" : candidate ? "#f97316" : "rgba(34,211,238,.58)";
    context.lineWidth = selected ? 3 : candidate ? 2.5 : 1;
    context.fill(); context.stroke();
  }
}

function drawFallbackGrid(context: CanvasRenderingContext2D, transform: ReturnType<typeof calculateContainTransform>) {
  context.fillStyle = "#09111c"; context.fillRect(transform.offsetX, transform.offsetY, transform.width, transform.height); context.strokeStyle = "#26384c"; context.lineWidth = 1;
  for (let value = 0; value <= 1024; value += 128) { const a = radarToCanvas(value, 0, transform), b = radarToCanvas(value, 1024, transform); context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); context.stroke(); const c = radarToCanvas(0, value, transform), d = radarToCanvas(1024, value, transform); context.beginPath(); context.moveTo(c.x, c.y); context.lineTo(d.x, d.y); context.stroke(); }
  context.strokeStyle = "#6b7f95"; context.strokeRect(transform.offsetX, transform.offsetY, transform.width, transform.height);
}
