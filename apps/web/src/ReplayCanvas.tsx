import { useEffect, useMemo, useRef } from "react";
import { buildOmniscientScene, buildRoundIndex, type PlaybackEngine, type PlaybackSnapshot, type RouteDisplayMode } from "../../../packages/replay-core/src/index.ts";
import type { ReplayPlayer, ReplayRound } from "../../../packages/replay-types/src/index.ts";
import { calculateContainTransform, radarToCanvas } from "./canvas-transform.ts";

interface Props { engine: PlaybackEngine; round: ReplayRound; players: ReplayPlayer[]; radarUrl: string | null; selectedSlot: number | null; routeMode: RouteDisplayMode;
  dimUnselected: boolean; onSelectPlayer(slot: number): void; onSnapshot(snapshot: PlaybackSnapshot): void; onMetrics?(metrics: DrawMetrics): void }
export interface DrawMetrics { drawTimeMs: number; routePointCount: number }

export function ReplayCanvas({ engine, round, players, radarUrl, selectedSlot, routeMode, dimUnselected, onSelectPlayer, onSnapshot, onMetrics }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null), imageRef = useRef<HTMLImageElement | null>(null), lastUiSync = useRef(0), markerPositions = useRef<Array<{ slot: number; x: number; y: number }>>([]);
  const index = useMemo(() => buildRoundIndex(round), [round]), playerMap = useMemo(() => new Map(players.map(player => [player.slot, player])), [players]);
  const sides = useMemo(() => new Map(round.participants?.map(player => [player.slot, player.side]) ?? []), [round]);

  useEffect(() => { imageRef.current = null; if (!radarUrl) return; const image = new Image(); image.onload = () => { imageRef.current = image; draw(); }; image.onerror = () => { imageRef.current = null; draw(); }; image.src = radarUrl;
    return () => { image.onload = null; image.onerror = null; }; }, [radarUrl]);

  function draw() {
    const started = performance.now(), canvas = canvasRef.current; if (!canvas) return; const rect = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * dpr)), height = Math.max(1, Math.round(rect.height * dpr)); if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const context = canvas.getContext("2d"); if (!context) return; context.setTransform(dpr, 0, 0, dpr, 0, 0); context.clearRect(0, 0, rect.width, rect.height);
    const image = imageRef.current, contentWidth = image?.naturalWidth || 1024, contentHeight = image?.naturalHeight || 1024, transform = calculateContainTransform(rect.width, rect.height, contentWidth, contentHeight);
    if (image) context.drawImage(image, transform.offsetX, transform.offsetY, transform.width, transform.height); else drawFallbackGrid(context, transform);
    const snapshot = engine.snapshot(), scene = buildOmniscientScene(snapshot, index, routeMode, selectedSlot, round.events); markerPositions.current = [];
    let routePointCount = 0;
    for (const route of scene.routes) for (const segment of route.segments) { routePointCount += segment.length; context.beginPath(); segment.forEach((item, pointIndex) => { const point = radarToCanvas(item.state.radar.x, item.state.radar.y, transform); pointIndex ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y); }); context.strokeStyle = sides.get(route.slot) === "T" ? "#f1a33c" : "#60a5fa"; context.lineWidth = route.slot === selectedSlot ? 4 : 2; context.globalAlpha = route.slot === selectedSlot ? 1 : .55; context.stroke(); }
    context.globalAlpha = 1;
    for (const effect of [...scene.effects, ...scene.highlights]) { const point = radarToCanvas(effect.radar.x, effect.radar.y, transform), phase = String(effect.event.phase ?? ""), activeArea = phase === "smoke_started" || phase === "fire_started"; context.beginPath(); context.arc(point.x, point.y, activeArea ? 28 : effect.event.type === "utility" ? 10 : 13, 0, Math.PI * 2); context.strokeStyle = effect.event.type === "elimination" ? "#ef4444" : phase.includes("smoke") ? "#94a3b8" : phase.includes("fire") ? "#f97316" : effect.event.type === "utility" ? "#22c55e" : "#fde047"; context.fillStyle = phase.includes("smoke") ? "rgba(148,163,184,.18)" : "rgba(249,115,22,.15)"; if (activeArea) context.fill(); context.lineWidth = 3; context.stroke(); }
    for (const state of scene.players) {
      const point = radarToCanvas(state.radar.x, state.radar.y, transform), side = sides.get(state.slot), selected = state.slot === selectedSlot;
      context.globalAlpha = dimUnselected && selectedSlot !== null && !selected ? .32 : state.alive ? 1 : .28;
      context.beginPath(); context.arc(point.x, point.y, selected ? 10 : 8, 0, Math.PI * 2); context.fillStyle = side === "T" ? "#f1a33c" : "#60a5fa"; context.fill(); context.lineWidth = selected ? 3 : 1.5; context.strokeStyle = selected ? "#fff" : "#111827"; context.stroke();
      const angle = ((state.yaw ?? 0) * Math.PI) / 180; context.beginPath(); context.moveTo(point.x, point.y); context.lineTo(point.x + Math.cos(angle) * 17, point.y + Math.sin(angle) * 17); context.strokeStyle = "#fff"; context.lineWidth = 2; context.stroke();
      context.font = "600 11px system-ui"; context.textAlign = "center"; context.fillStyle = "white"; context.strokeStyle = "#111827"; context.lineWidth = 3; const label = `${playerMap.get(state.slot)?.name ?? state.slot} · ${state.health}`; context.strokeText(label, point.x, point.y - 13); context.fillText(label, point.x, point.y - 13);
      if ((state.flashedMs ?? 0) > 0) { context.beginPath(); context.arc(point.x, point.y, 13, 0, Math.PI * 2); context.strokeStyle = "#fef08a"; context.lineWidth = 2; context.stroke(); }
      markerPositions.current.push({ slot: state.slot, ...point });
    }
    context.globalAlpha = 1; onMetrics?.({ drawTimeMs: performance.now() - started, routePointCount });
  }

  useEffect(() => { let animation = 0; const frame = (now: number) => { engine.update(now); draw(); if (now - lastUiSync.current > 100 || !engine.playing) { onSnapshot(engine.snapshot()); lastUiSync.current = now; } if (engine.playing) animation = requestAnimationFrame(frame); };
    draw(); onSnapshot(engine.snapshot()); if (engine.playing) animation = requestAnimationFrame(frame); const resize = new ResizeObserver(draw); if (canvasRef.current) resize.observe(canvasRef.current); return () => { cancelAnimationFrame(animation); resize.disconnect(); }; }, [engine, round, selectedSlot, routeMode, dimUnselected, radarUrl, engine.playing]);

  return <canvas ref={canvasRef} aria-label="回放地图" onClick={event => { const rect = event.currentTarget.getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top; const hit = markerPositions.current.find(marker => Math.hypot(marker.x - x, marker.y - y) <= 14); if (hit) onSelectPlayer(hit.slot); }} />;
}

function drawFallbackGrid(context: CanvasRenderingContext2D, transform: ReturnType<typeof calculateContainTransform>) {
  context.fillStyle = "#09111c"; context.fillRect(transform.offsetX, transform.offsetY, transform.width, transform.height); context.strokeStyle = "#26384c"; context.lineWidth = 1;
  for (let value = 0; value <= 1024; value += 128) { const a = radarToCanvas(value, 0, transform), b = radarToCanvas(value, 1024, transform); context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); context.stroke(); const c = radarToCanvas(0, value, transform), d = radarToCanvas(1024, value, transform); context.beginPath(); context.moveTo(c.x, c.y); context.lineTo(d.x, d.y); context.stroke(); }
  context.strokeStyle = "#6b7f95"; context.strokeRect(transform.offsetX, transform.offsetY, transform.width, transform.height);
}
