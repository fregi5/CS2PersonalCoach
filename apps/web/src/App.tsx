import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildRoundIndex, buildTimelineMarkers, filterEvents, HttpReplayDataSource, PlaybackEngine, resolveTacticalArea, roundEndReasonLabel, type ReplayDataSource, type PlaybackSnapshot, type ReplayScene, type RouteDisplayMode, type TacticalAreaResolution } from "../../../packages/replay-core/src/index.ts";
import type { AuditoryReplayRound, RawPerceptionRound, ReplayEvent, ReplayManifest, ReplayPlayer, ReplayRound, Vec3 } from "../../../packages/replay-types/src/index.ts";
import { buildInformationEvidence, buildPlayerInformationState, evaluateDirectVisualCandidate, PlayerInformationSceneBuilder, type PlayerInformationState } from "../../../src/information/index.ts";
import { buildAuditoryTracks, type AuditoryInformationEvidence } from "../../../src/sound/index.ts";
import { eventCategory, eventLabel } from "./event-label.ts";
import { ReplayCanvas, type TacticalAreaDebugProbe } from "./ReplayCanvas.tsx";
import { getMapConfig } from "./map-registry.ts";
import type { TacticalAreaDataset } from "./tactical-area-data.ts";

const emptySnapshot: PlaybackSnapshot = { currentTick: 0, currentTimeMs: 0, durationMs: 0, playing: false, playbackRate: 1, roundStartTick: 0, roundEndTick: 0, tickRate: 0, currentFrame: null, nextFrame: null, interpolatedPlayers: [], warnings: [] };
const defaultBaseUrl = new URLSearchParams(location.search).get("bundle") ?? import.meta.env.VITE_REPLAY_BASE_URL ?? "/replay-bundle/";
const defaultDataSourceFactory = (base: string): ReplayDataSource => new HttpReplayDataSource(base);
const tacticalAreaStorageKey = "tactical-fps-coach:tactical-area-debug";

function initialTacticalAreaDebug(): boolean {
  if (!import.meta.env.DEV) return false;
  try { return localStorage.getItem(tacticalAreaStorageKey) === "true"; } catch { return false; }
}

export interface AppProps { createDataSource?: (baseUrl: string) => ReplayDataSource; tacticalAreaDataset?: TacticalAreaDataset }

export function App({ createDataSource = defaultDataSourceFactory, tacticalAreaDataset: suppliedAreaDataset }: AppProps) {
  const [baseInput, setBaseInput] = useState(defaultBaseUrl), [baseUrl, setBaseUrl] = useState(defaultBaseUrl);
  const [manifest, setManifest] = useState<ReplayManifest | null>(null), [players, setPlayers] = useState<ReplayPlayer[]>([]), [round, setRound] = useState<ReplayRound | null>(null);
  const [roundNumber, setRoundNumber] = useState<number | null>(null), [snapshot, setSnapshot] = useState(emptySnapshot), [loading, setLoading] = useState(true), [error, setError] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null), [routeMode, setRouteMode] = useState<RouteDisplayMode>("all"), [dimUnselected, setDimUnselected] = useState(true), [radarUrl, setRadarUrl] = useState<string | null>(null);
  const [eventTypes, setEventTypes] = useState<Set<string>>(new Set()), [relatedOnly, setRelatedOnly] = useState(false), [drawMetrics, setDrawMetrics] = useState({ drawTimeMs: 0, routePointCount: 0 });
  const [tacticalAreaDebug, setTacticalAreaDebug] = useState(initialTacticalAreaDebug), [areaDataset, setAreaDataset] = useState<TacticalAreaDataset | null>(suppliedAreaDataset ?? null), [areaLoadError, setAreaLoadError] = useState<string | null>(null);
  const [debugProbe, setDebugProbe] = useState<TacticalAreaDebugProbe | null>(null), [debugProbeZ, setDebugProbeZ] = useState(0);
  const [rawPerception, setRawPerception] = useState<RawPerceptionRound | null>(null), [replayMode, setReplayMode] = useState<"omniscient" | "player_information">("omniscient");
  const [auditoryRound, setAuditoryRound] = useState<AuditoryReplayRound | null>(null);
  const [showCurrentSpotted, setShowCurrentSpotted] = useState(true), [showLastKnown, setShowLastKnown] = useState(true), [showPossibleAreas, setShowPossibleAreas] = useState(true), [showWorldTruth, setShowWorldTruth] = useState(false);
  const localRadarUrl = useRef<string | null>(null), engineRef = useRef(new PlaybackEngine()), source = useMemo(() => createDataSource(baseUrl), [baseUrl, createDataSource]);
  const lastAreaLog = useRef<string | null>(null);
  const playerMap = useMemo(() => new Map(players.map(player => [player.slot, player])), [players]);

  useEffect(() => { let cancelled = false; setLoading(true); setError(null); setManifest(null); setRound(null); setSelectedSlot(null);
    Promise.all([source.loadManifest(), source.loadPlayers(), source.getRadarImageSource()]).then(([nextManifest, nextPlayers, image]) => {
      if (cancelled) return;
      setManifest(nextManifest); setPlayers(nextPlayers); setRadarUrl(image); setRoundNumber(nextManifest.rounds[0]?.roundNumber ?? null);
    }).catch(reason => !cancelled && setError((reason as Error).message)).finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; }; }, [source]);

  useEffect(() => { if (roundNumber === null || !manifest) return; let cancelled = false; setLoading(true); setError(null); engineRef.current.pause(); setSnapshot(emptySnapshot); setRound(null); setRawPerception(null); setAuditoryRound(null);
    Promise.all([source.loadRound(roundNumber), source.loadRawPerceptionRound?.(roundNumber) ?? Promise.resolve(null), source.loadAuditoryRound?.(roundNumber) ?? Promise.resolve(null)]).then(([nextRound, nextPerception, nextAuditory]) => { if (cancelled) return; const entry = manifest.rounds.find(item => item.roundNumber === roundNumber)!;
      const engine = new PlaybackEngine({ tickRate: manifest.tickRate, sampleIntervalMs: manifest.sampleIntervalMs }); engine.loadRound(nextRound); engineRef.current = engine;
      setRound(nextRound); setRawPerception(nextPerception); setAuditoryRound(nextAuditory); setSnapshot(engine.snapshot()); setSelectedSlot(previous => previous !== null && nextRound.frames.some(frame => frame.players.some(player => player.slot === previous)) ? previous : null);
      if (entry.status !== nextRound.status) throw new Error(`回合 ${roundNumber} 状态与 manifest 不一致`);
    }).catch(reason => !cancelled && setError((reason as Error).message)).finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; }; }, [source, manifest, roundNumber]);

  useEffect(() => { const handler = (event: KeyboardEvent) => { const target = event.target as HTMLElement | null; if (target?.matches("input, textarea, select, button, [contenteditable=true]")) return;
    if (event.code === "Space") { event.preventDefault(); engineRef.current.toggle(performance.now()); setSnapshot(engineRef.current.snapshot()); }
    if (event.code === "ArrowRight") { event.preventDefault(); engineRef.current.stepForward(performance.now()); setSnapshot(engineRef.current.snapshot()); }
    if (event.code === "ArrowLeft") { event.preventDefault(); engineRef.current.stepBackward(performance.now()); setSnapshot(engineRef.current.snapshot()); } };
    window.addEventListener("keydown", handler); const visibility = () => { if (document.hidden) { engineRef.current.pause(performance.now()); setSnapshot(engineRef.current.snapshot()); } };
    document.addEventListener("visibilitychange", visibility); return () => { window.removeEventListener("keydown", handler); document.removeEventListener("visibilitychange", visibility); }; }, []);
  useEffect(() => () => { if (localRadarUrl.current) URL.revokeObjectURL(localRadarUrl.current); }, []);
  useEffect(() => {
    if (!import.meta.env.DEV || (!tacticalAreaDebug && replayMode !== "player_information") || areaDataset) return;
    let cancelled = false; setAreaLoadError(null);
    import("./tactical-area-data.ts").then(module => { if (!cancelled) setAreaDataset(module.mirageTacticalAreaDataset); })
      .catch(reason => { if (!cancelled) setAreaLoadError((reason as Error).message); });
    return () => { cancelled = true; };
  }, [tacticalAreaDebug, replayMode, areaDataset]);

  const currentPlayer = snapshot.interpolatedPlayers.find(player => player.slot === selectedSlot), roundEntry = manifest?.rounds.find(item => item.roundNumber === roundNumber);
  const selectedPlayer = selectedSlot === null ? undefined : players.find(player => player.slot === selectedSlot);
  const selectedWorld = currentPlayer?.world && "z" in currentPlayer.world ? currentPlayer.world as Vec3 : null;
  const areaResolution = useMemo(() => selectedWorld && areaDataset && manifest?.mapId === areaDataset.mapId ? resolveTacticalArea(selectedWorld, areaDataset.areas) : null, [selectedWorld, areaDataset, manifest?.mapId]);
  const informationEvidence = useMemo(() => round && rawPerception ? buildInformationEvidence({
    round, perception: rawPerception, players,
    resolveArea: areaDataset ? position => resolveTacticalArea(position, areaDataset.areas).selectedArea?.id : undefined,
  }) : [], [round, rawPerception, players, areaDataset]);
  const auditoryEvidence = useMemo(() => (auditoryRound?.evidence ?? []) as unknown as AuditoryInformationEvidence[], [auditoryRound]);
  const auditoryTracks = useMemo(() => buildAuditoryTracks(auditoryEvidence, snapshot.currentTick), [auditoryEvidence, snapshot.currentTick]);
  const directVisualEvaluations = useMemo(() => {
    if (!round || !selectedPlayer || selectedSlot === null) return [];
    const observer = snapshot.interpolatedPlayers.find(value => value.slot === selectedSlot); if (!observer) return [];
    const observerTeam = round.participants?.find(value => value.slot === selectedSlot)?.teamId ?? selectedPlayer.teamId;
    return snapshot.interpolatedPlayers.flatMap(enemy => {
      const identity = players.find(value => value.slot === enemy.slot), team = round.participants?.find(value => value.slot === enemy.slot)?.teamId ?? identity?.teamId;
      if (!identity || enemy.slot === selectedSlot || team === observerTeam) return [];
      return [evaluateDirectVisualCandidate({ roundNumber: round.roundNumber, tick: snapshot.currentTick, observerPlayerId: selectedPlayer.id, enemyPlayerId: identity.id, observer, enemy, capabilities: { mapGeometryAvailable: false, smokeEvaluationAvailable: false } })];
    });
  }, [round, selectedPlayer, selectedSlot, snapshot.currentTick, snapshot.interpolatedPlayers, players]);
  const informationState = useMemo(() => round && manifest && selectedPlayer && areaDataset ? buildPlayerInformationState({
    tick: snapshot.currentTick, round, observerPlayerId: selectedPlayer.id, players, evidence: informationEvidence,
    graph: areaDataset.tacticalGraph, tickRate: manifest.tickRate ?? 64, engineSpottedAvailable: rawPerception?.capabilities.engineSpotted !== "unavailable", directVisualEvaluations, auditoryEvidence, auditoryTracks,
  }) : null, [round, manifest, selectedPlayer, areaDataset, snapshot.currentTick, players, informationEvidence, rawPerception, directVisualEvaluations, auditoryEvidence, auditoryTracks]);
  const informationSceneBuilder = useMemo(() => new PlayerInformationSceneBuilder(), []);
  const buildInformationScene = useCallback((nextSnapshot: PlaybackSnapshot, route: ReturnType<typeof buildRoundIndex>, mode: RouteDisplayMode): ReplayScene | null => {
    if (replayMode !== "player_information" || !round || !manifest || !selectedPlayer || selectedSlot === null || !areaDataset) return null;
    const tracks = buildAuditoryTracks(auditoryEvidence, nextSnapshot.currentTick);
    const observerTeam = round.participants?.find(participant => participant.slot === selectedSlot)?.teamId ?? selectedPlayer.teamId;
    const observer = nextSnapshot.interpolatedPlayers.find(value => value.slot === selectedSlot);
    const visual = observer ? nextSnapshot.interpolatedPlayers.flatMap(enemy => { const identity=players.find(value=>value.slot===enemy.slot),team=round.participants?.find(value=>value.slot===enemy.slot)?.teamId??identity?.teamId;if(!identity||enemy.slot===selectedSlot||team===observerTeam)return [];return [evaluateDirectVisualCandidate({roundNumber:round.roundNumber,tick:nextSnapshot.currentTick,observerPlayerId:selectedPlayer.id,enemyPlayerId:identity.id,observer,enemy,capabilities:{mapGeometryAvailable:false,smokeEvaluationAvailable:false}})]; }) : [];
    const state = buildPlayerInformationState({ tick: nextSnapshot.currentTick, round, observerPlayerId: selectedPlayer.id, players, evidence: informationEvidence, graph: areaDataset.tacticalGraph, tickRate: manifest.tickRate ?? 64, engineSpottedAvailable: rawPerception?.capabilities.engineSpotted !== "unavailable", directVisualEvaluations: visual, auditoryEvidence, auditoryTracks: tracks });
    const friendlySlots = (round.participants ?? []).filter(participant => participant.teamId === observerTeam).map(participant => participant.slot);
    return informationSceneBuilder.build({ snapshot: nextSnapshot, index: route, routeMode: mode, observerSlot: selectedSlot, friendlySlots, information: state });
  }, [replayMode, round, manifest, selectedPlayer, selectedSlot, areaDataset, players, informationEvidence, rawPerception, auditoryEvidence, informationSceneBuilder]);
  const stateTick = selectedSlot === null || !snapshot.currentFrame?.players.some(player => player.slot === selectedSlot) ? null : snapshot.currentFrame.tick;
  const visibleEvents = useMemo(() => round ? filterEvents(round.events, eventTypes, selectedSlot, relatedOnly) : [], [round, eventTypes, selectedSlot, relatedOnly]);
  function sync() { setSnapshot(engineRef.current.snapshot()); }
  function selectLocalRadar(file?: File) { if (!file) return; if (localRadarUrl.current) URL.revokeObjectURL(localRadarUrl.current); localRadarUrl.current = URL.createObjectURL(file); setRadarUrl(localRadarUrl.current); }
  function seekEvent(event: ReplayEvent) { engineRef.current.seekToTick(event.tick, performance.now()); sync(); }
  function toggleTacticalAreaDebug() {
    const next = !tacticalAreaDebug; setTacticalAreaDebug(next);
    try { localStorage.setItem(tacticalAreaStorageKey, String(next)); } catch { /* localStorage may be unavailable in restricted browsers */ }
  }
  function placeDebugProbe(probe: TacticalAreaDebugProbe) {
    setDebugProbe(probe);
    if (selectedWorld) setDebugProbeZ(selectedWorld.z);
  }
  const currentIndex = manifest?.rounds.findIndex(item => item.roundNumber === roundNumber) ?? -1;
  useEffect(() => {
    if (!import.meta.env.DEV || !tacticalAreaDebug || !areaResolution || !selectedPlayer) return;
    const key = `${selectedPlayer.id}:${areaResolution.status}:${areaResolution.selectedArea?.id ?? areaResolution.candidateAreas.map(area => area.id).sort().join("|")}`;
    if (lastAreaLog.current === key) return; lastAreaLog.current = key;
    console.info("[TacticalAreaDebug]", { tick: snapshot.currentTick, playerId: selectedPlayer.id, status: areaResolution.status, area: areaResolution.selectedArea?.id, candidates: areaResolution.candidateAreas.map(area => area.id), reason: areaResolution.reason });
  }, [tacticalAreaDebug, areaResolution, selectedPlayer, snapshot.currentTick]);

  return <main className="app-shell">
    <header className="topbar">
      <div><span className="eyebrow">TACTICAL FPS COACH</span><h1>2D Replay Player</h1></div>
      <div className="mode-switch"><button className={replayMode === "omniscient" ? "selected" : ""} onClick={() => setReplayMode("omniscient")}>Omniscient</button>{import.meta.env.DEV ? <button className={replayMode === "player_information" ? "selected" : ""} onClick={() => setReplayMode("player_information")}>Player Information (Experimental)</button> : <button disabled>Player Information · 尚不可用</button>}</div>
    </header>
    <section className="source-bar">
      <label>Replay Bundle URL<input value={baseInput} onChange={event => setBaseInput(event.target.value)} /></label>
      <button onClick={() => setBaseUrl(baseInput)}>加载</button>
      <label className="file-button">选择本地 Mirage 雷达图<input type="file" accept="image/png,image/webp,image/jpeg" onChange={event => selectLocalRadar(event.target.files?.[0])} /></label>
      {import.meta.env.DEV && <button aria-pressed={tacticalAreaDebug} className={tacticalAreaDebug ? "debug-toggle active" : "debug-toggle"} onClick={toggleTacticalAreaDebug}>点位调试</button>}
    </section>
    {error && <div role="alert" className="error-panel"><strong>回放加载失败</strong><span>{error}</span></div>}
    {loading && <div role="status" className="loading">正在加载当前回合…</div>}
    {manifest && <section className="match-strip"><span>比赛 {manifest.matchId.slice(0, 12)}</span><span>{manifest.mapId}</span><span>{manifest.rounds.length} 回合</span><span>{manifest.tickRate ? `${manifest.tickRate} tick` : "tickRate 不可用"}</span><span>{manifest.sampleIntervalMs ? `${manifest.sampleIntervalMs} ms 采样` : "采样间隔不可用"}</span></section>}
    {manifest && !getMapConfig(manifest.mapId) && <div role="note" className="status-warning">地图 {manifest.mapId} 尚未配置可靠雷达；使用调试网格继续播放，坐标不会被伪装成已验证地图。</div>}
    {round && manifest && <>
      <section className="workspace">
        <div className="map-column">
          <div className="canvas-stage">
            <ReplayCanvas engine={engineRef.current} round={round} players={players} radarUrl={radarUrl} selectedSlot={selectedSlot} routeMode={routeMode} dimUnselected={dimUnselected} tacticalAreaDebug={import.meta.env.DEV && tacticalAreaDebug && areaDataset && manifest.mapId === areaDataset.mapId ? areaDataset : null} debugProbe={debugProbe} onDebugProbe={placeDebugProbe} informationAreaDataset={replayMode === "player_information" ? areaDataset : null} buildInformationScene={buildInformationScene} showLastKnown={showLastKnown} showPossibleAreas={showPossibleAreas} showWorldTruth={import.meta.env.DEV && showWorldTruth} onSelectPlayer={setSelectedSlot} onSnapshot={setSnapshot} onMetrics={setDrawMetrics} />
            {!radarUrl && <div className="missing-radar"><strong>缺少地图图片</strong><span>请选择你合法拥有的 de_mirage radar PNG。图片只在当前浏览器会话使用，不会上传。</span></div>}
          </div>
          <PlaybackControls snapshot={snapshot} engine={engineRef.current} sync={sync} round={round} />
          <div className="round-nav">
            <button disabled={currentIndex <= 0} onClick={() => setRoundNumber(manifest.rounds[currentIndex - 1]!.roundNumber)}>上一回合</button>
            <label>回合<select aria-label="回合选择" value={roundNumber ?? ""} onChange={event => setRoundNumber(Number(event.target.value))}>{manifest.rounds.map(item => <option key={item.roundNumber} value={item.roundNumber}>#{item.roundNumber} · {item.status}</option>)}</select></label>
            <button disabled={currentIndex >= manifest.rounds.length - 1} onClick={() => setRoundNumber(manifest.rounds[currentIndex + 1]!.roundNumber)}>下一回合</button>
            <label>路线<select aria-label="路线显示" value={routeMode} onChange={event => setRouteMode(event.target.value as RouteDisplayMode)}><option value="all">全部玩家</option><option value="selected">仅选中玩家</option><option value="hidden">隐藏路线</option></select></label>
            <label className="check-label"><input aria-label="降低未选中玩家透明度" type="checkbox" checked={dimUnselected} onChange={event => setDimUnselected(event.target.checked)} />聚焦选中玩家</label>
          </div>
          {routeMode === "selected" && selectedSlot === null && <p role="note" className="route-hint">请先选择玩家；当前不会绘制任何路线，其他玩家位置仍正常显示。</p>}
        </div>
        <aside className="info-column">
          <RoundPanel round={round} entry={roundEntry} />
          <PlayerPanel players={players} snapshot={snapshot} selectedSlot={selectedSlot} onSelect={setSelectedSlot} />
          {import.meta.env.DEV && tacticalAreaDebug && <TacticalAreaDebugPanel roundNumber={round.roundNumber} playbackTick={snapshot.currentTick} stateTick={stateTick} player={selectedPlayer} position={selectedWorld} resolution={areaResolution} dataset={areaDataset} loadError={areaLoadError} />}
          {import.meta.env.DEV && tacticalAreaDebug && areaDataset && <TacticalAreaProbePanel probe={debugProbe} z={debugProbeZ} setZ={setDebugProbeZ} dataset={areaDataset} />}
          {import.meta.env.DEV && replayMode === "player_information" && <InformationDebugPanel state={informationState} rawPerception={rawPerception} selectedPlayer={selectedPlayer} selectedSlot={selectedSlot} showCurrentSpotted={showCurrentSpotted} setShowCurrentSpotted={setShowCurrentSpotted} showLastKnown={showLastKnown} setShowLastKnown={setShowLastKnown} showPossibleAreas={showPossibleAreas} setShowPossibleAreas={setShowPossibleAreas} showWorldTruth={showWorldTruth} setShowWorldTruth={setShowWorldTruth} />}
          <EventPanel events={visibleEvents} allEvents={round.events} players={playerMap} selectedSlot={selectedSlot} relatedOnly={relatedOnly} onRelatedOnly={setRelatedOnly} eventTypes={eventTypes} onEventTypes={setEventTypes} onSeek={event => { seekEvent(event); const slot = typeof event.victimSlot === "number" ? event.victimSlot : typeof event.attackerSlot === "number" ? event.attackerSlot : typeof event.playerSlot === "number" ? event.playerSlot : event.throwerSlot; if (typeof slot === "number") setSelectedSlot(slot); }} />
          {import.meta.env.DEV && <section className="panel dev-panel"><h2>性能</h2><dl><dt>回合大小</dt><dd>{roundEntry ? `${(roundEntry.sizeBytes / 1024).toFixed(1)} KiB` : "未知"}</dd><dt>状态数量</dt><dd>{round.frames.reduce((sum, frame) => sum + frame.players.length, 0)}</dd><dt>事件数量</dt><dd>{round.events.length}</dd><dt>路线点</dt><dd>{drawMetrics.routePointCount}</dd><dt>绘制耗时</dt><dd>{drawMetrics.drawTimeMs.toFixed(2)} ms</dd><dt>当前 Tick</dt><dd>{snapshot.currentTick}</dd><dt>选中玩家</dt><dd>{currentPlayer?.slot ?? "无"}</dd><dt>路线模式</dt><dd>{routeMode}</dd></dl></section>}
        </aside>
      </section>
      {(snapshot.warnings.length > 0 || manifest.warnings.length > 0) && <section className="warnings">{[...manifest.warnings, ...snapshot.warnings].map(warning => <p key={warning}>{warning}</p>)}</section>}
    </>}
  </main>;
}

function InformationDebugPanel({ state, rawPerception, selectedPlayer, selectedSlot, showCurrentSpotted, setShowCurrentSpotted, showLastKnown, setShowLastKnown, showPossibleAreas, setShowPossibleAreas, showWorldTruth, setShowWorldTruth }: {
  state: PlayerInformationState | null; rawPerception: RawPerceptionRound | null; selectedPlayer?: ReplayPlayer; selectedSlot: number | null;
  showCurrentSpotted: boolean; setShowCurrentSpotted(value: boolean): void; showLastKnown: boolean; setShowLastKnown(value: boolean): void;
  showPossibleAreas: boolean; setShowPossibleAreas(value: boolean): void; showWorldTruth: boolean; setShowWorldTruth(value: boolean): void;
}) {
  if (!selectedPlayer || selectedSlot === null) return <section className="panel information-debug"><h2>Player Information (Experimental)</h2><p>必须先选择 observer player。</p></section>;
  const active = new Map<string, boolean>();
  for (const transition of rawPerception?.spottedTransitions ?? []) {
    if (transition.tick > (state?.tick ?? -1) || (transition.observerSlot !== selectedSlot && transition.observerId !== selectedPlayer.id)) continue;
    const target = transition.targetSlot === undefined ? transition.targetId : `slot:${transition.targetSlot}`;
    if (target) active.set(target, transition.spotted);
  }
  return <section className="panel information-debug"><h2>Player Information (Experimental)</h2>
    <p className="information-limits">基于 spotted 与可验证事件重建，不包含完整 FOV、地图几何 LOS、烟雾遮挡、声音及语音通信。</p>
    <div className="information-toggles">
      <label><input type="checkbox" checked={showCurrentSpotted} onChange={event => setShowCurrentSpotted(event.target.checked)} />Engine spotted/radar debug</label>
      <label><input type="checkbox" checked={showLastKnown} onChange={event => setShowLastKnown(event.target.checked)} />最后已知位置</label>
      <label><input type="checkbox" checked={showPossibleAreas} onChange={event => setShowPossibleAreas(event.target.checked)} />可能区域</label>
      <label className="world-truth-toggle"><input type="checkbox" checked={showWorldTruth} onChange={event => setShowWorldTruth(event.target.checked)} />world truth 对照（仅调试）</label>
    </div>
    <dl><dt>当前 Tick</dt><dd>{state?.tick ?? "不可用"}</dd><dt>Observer</dt><dd>{selectedPlayer.name}<small>{selectedPlayer.id}</small></dd><dt>当前 spotted edges</dt><dd>{showCurrentSpotted ? [...active.values()].filter(Boolean).length : "已隐藏"}</dd><dt>Engine spotted capability</dt><dd>{state?.capability.engineSpottedAvailable ? "available" : "unavailable"}</dd><dt>Direct visual</dt><dd>{state?.capability.directVisualEvaluationAvailable ? "available" : "unavailable（缺少碰撞几何/烟雾体积）"}</dd></dl>
    <div className="known-enemies">{state?.enemies.map(enemy => <article key={enemy.enemyPlayerId}>
      <strong>{enemy.enemyPlayerId}</strong><span>{enemy.status}</span><span>sources {enemy.activeSources.join(" + ") || "none"}</span>
      <span>acquired {enemy.acquiredTick ?? "—"} · updated {enemy.lastUpdatedTick ?? "—"} · age {enemy.informationAgeTicks}</span>
      <span>area {enemy.lastKnownAreaId ?? "unresolved"}</span>
      <span>possible {enemy.possibleAreaIds.join("、") || "无"}</span>
      <span>confidence {enemy.confidence.toFixed(2)}</span>
      <small>{enemy.evidenceIds.join(", ") || "no evidence"}</small><small>{enemy.unavailableContext.join(" · ")}</small>
    </article>)}</div>
    <h3>Auditory contacts</h3>
    <div className="known-enemies">{state?.auditoryContacts.map(contact => <article key={contact.contactId}>
      <strong>{contact.soundType} · {contact.noticeability}</strong>
      <span>last tick {contact.lastHeardTick} · age {contact.informationAgeTicks}</span>
      <span>{contact.distanceBand ?? "distance unknown"} · direction {contact.approximateDirectionDegrees?.toFixed(1) ?? "unknown"}°</span>
      <span>possible {contact.possibleSourceAreaIds.join("、") || "无区域"}</span>
      <span>confidence {contact.confidence.toFixed(2)}</span><small>{contact.evidenceIds.join(", ")}</small>
    </article>)}</div>
    {state && <p>未知敌人：{state.unknownEnemyIds.join("、") || "无"}</p>}
  </section>;
}

function TacticalAreaProbePanel({ probe, z, setZ, dataset }: { probe: TacticalAreaDebugProbe | null; z: number; setZ(value: number): void; dataset: TacticalAreaDataset }) {
  if (!probe) return <section className="panel tactical-area-probe"><h2>坐标探针</h2><p>点击雷达任意位置放置小点，立即获得雷达坐标和世界 X/Y。</p></section>;
  const position = { ...probe.world, z }, resolution = resolveTacticalArea(position, dataset.areas);
  const radarVertex = `[${probe.radar.x.toFixed(2)}, ${probe.radar.y.toFixed(2)}]`;
  const worldPoint = `{"x": ${probe.world.x.toFixed(2)}, "y": ${probe.world.y.toFixed(2)}, "z": ${z.toFixed(2)}}`;
  const copy = (value: string) => { void navigator.clipboard?.writeText(value); };
  return <section className={`panel tactical-area-probe ${resolution.status}`}><h2>坐标探针</h2>
    <p>点击地图可移动红色探针；世界 X/Y 由地图元数据反算。</p>
    <dl>
      <dt>雷达坐标</dt><dd>X={probe.radar.x.toFixed(2)} Y={probe.radar.y.toFixed(2)}</dd>
      <dt>世界坐标</dt><dd>X={probe.world.x.toFixed(2)} Y={probe.world.y.toFixed(2)}</dd>
      <dt>测试 Z</dt><dd><input aria-label="探针 Z 坐标" type="number" step="1" value={z} onChange={event => setZ(Number(event.target.value))} /></dd>
      <dt>识别结果</dt><dd>{resolution.selectedArea?.id ?? (resolution.status === "ambiguous" ? "区域重叠" : "未识别")}</dd>
      <dt>候选区域</dt><dd>{(resolution.candidateAreas.length ? resolution.candidateAreas : resolution.xyCandidateAreas).map(area => area.id).join("、") || "无"}</dd>
    </dl>
    <div className="probe-copy">
      <label>可粘贴到 polygon<textarea aria-label="雷达 polygon 顶点" readOnly value={radarVertex} /></label><button onClick={() => copy(radarVertex)}>复制雷达 XY</button>
      <label>世界坐标 JSON<textarea aria-label="世界坐标 JSON" readOnly value={worldPoint} /></label><button onClick={() => copy(worldPoint)}>复制世界 XYZ</button>
    </div>
  </section>;
}

function TacticalAreaDebugPanel({ roundNumber, playbackTick, stateTick, player, position, resolution, dataset, loadError }: { roundNumber: number; playbackTick: number; stateTick: number | null; player?: ReplayPlayer; position: Vec3 | null; resolution: TacticalAreaResolution | null; dataset: TacticalAreaDataset | null; loadError: string | null }) {
  if (!player) return <section className="panel tactical-area-debug"><h2>点位识别调试</h2><p>请选择一名玩家以检查点位</p></section>;
  const candidates = resolution?.candidateAreas.length ? resolution.candidateAreas : resolution?.xyCandidateAreas ?? [];
  const selected = resolution?.selectedArea;
  const stateAge = stateTick === null ? null : Math.max(0, playbackTick - stateTick);
  const statusText = !resolution ? "区域数据或三维位置不可用" : resolution.status === "unmatched" ? "没有区域覆盖" : resolution.status === "ambiguous" ? "多个区域重叠，无法唯一决定" : resolution.candidateAreas.length > 1 ? "多个区域重叠（已按规则选择）" : "唯一命中";
  return <section className={`panel tactical-area-debug ${resolution?.status ?? "unavailable"}`}><h2>点位识别调试</h2>
    <dl>
      <dt>播放 Tick</dt><dd>{playbackTick}</dd><dt>状态 Tick</dt><dd>{stateTick ?? "不可用"}</dd><dt>状态年龄</dt><dd>{stateAge === null ? "不可用" : `${stateAge} ticks`}</dd>
      <dt>回合</dt><dd>{roundNumber}</dd><dt>玩家</dt><dd>{player.id}<small>{player.name}</small></dd>
      <dt>位置</dt><dd>{position ? `X=${position.x.toFixed(2)} Y=${position.y.toFixed(2)} Z=${position.z.toFixed(2)}` : "缺少三维世界坐标"}</dd>
      <dt>命中区域</dt><dd>{selected?.id ?? "未识别"}</dd><dt>中文名称</dt><dd>{selected?.cn ?? "未识别"}</dd><dt>区域优先级</dt><dd>{selected?.priority ?? "—"}</dd>
      <dt>Z 范围</dt><dd>{selected ? `${selected.minZ ?? "不限"} ～ ${selected.maxZ ?? "不限"}` : "—"}</dd><dt>识别状态</dt><dd>{statusText}</dd>
      {candidates.length > 1 && <><dt>候选区域</dt><dd>{candidates.map(area => area.id).join("、")}</dd></>}
      {selected && candidates.length > 1 && <><dt>最终区域</dt><dd>{selected.id}</dd><dt>选择依据</dt><dd>Z 范围 + priority</dd></>}
      <dt>原因</dt><dd>{resolution?.reason ?? loadError ?? "等待区域数据"}</dd><dt>Polygon 来源</dt><dd>{dataset?.sourcePath ?? "正在加载"}</dd>
    </dl>
  </section>;
}

function PlaybackControls({ snapshot, engine, sync, round }: { snapshot: PlaybackSnapshot; engine: PlaybackEngine; sync(): void; round: ReplayRound }) {
  const markers = useMemo(() => buildTimelineMarkers(round.events), [round.events]);
  return <div className="controls">
    <button aria-label={snapshot.playing ? "暂停" : "播放"} onClick={() => { engine.toggle(performance.now()); sync(); }}>{snapshot.playing ? "❚❚ 暂停" : "▶ 播放"}</button>
    <button aria-label="后退一步" onClick={() => { engine.stepBackward(performance.now()); sync(); }}>│◀</button><button aria-label="前进一步" onClick={() => { engine.stepForward(performance.now()); sync(); }}>▶│</button><button aria-label="后退一秒" onClick={() => { engine.skipBy(-1000, performance.now()); sync(); }}>−1s</button><button aria-label="前进一秒" onClick={() => { engine.skipBy(1000, performance.now()); sync(); }}>+1s</button>
    <label>速度<select aria-label="播放速度" value={snapshot.playbackRate} onChange={event => { engine.setPlaybackRate(Number(event.target.value), performance.now()); sync(); }}>{[0.25, 0.5, 1, 2, 4].map(rate => <option key={rate} value={rate}>{rate}×</option>)}</select></label>
    <input aria-label="时间轴" className="scrubber" type="range" min={0} max={Math.max(1, snapshot.durationMs)} step={1} value={snapshot.currentTimeMs} onChange={event => { engine.seekToTime(Number(event.target.value), performance.now()); sync(); }} />
    <output>{formatTime(snapshot.currentTimeMs)} / {formatTime(snapshot.durationMs)} · tick {snapshot.currentTick}</output>
    <div className="event-markers" aria-label="事件时间轴">{markers.map((marker, index) => { const event = marker.events[0]!, origin = round.startTimeMs ?? round.frames[0]?.timeMs ?? 0, time = event.demoTimeMs === undefined ? (marker.tick - round.startTick) / Math.max(1, round.endTick - round.startTick) * snapshot.durationMs : event.demoTimeMs - origin;
      return <button key={`${marker.tick}-${index}`} title={`${marker.events.length > 1 ? `${marker.events.length} 个事件 · ` : ""}${event.type} · tick ${marker.tick}`} className={`marker ${eventCategory(event)}`} style={{ left: `${Math.max(0, Math.min(100, time / Math.max(1, snapshot.durationMs) * 100))}%` }} onClick={() => { engine.seekToTick(marker.tick, performance.now()); sync(); }} />; })}</div>
  </div>;
}

function RoundPanel({ round, entry }: { round: ReplayRound; entry: ReplayManifest["rounds"][number] | undefined }) {
  return <section className="panel"><h2>回合 #{round.roundNumber}</h2><dl><dt>状态</dt><dd>{round.status}</dd><dt>Tick</dt><dd>{round.startTick} – {round.endTick}</dd><dt>持续时间</dt><dd>{entry?.durationMs == null ? "数据不可用" : formatTime(entry.durationMs)}</dd><dt>胜方 Team ID</dt><dd>{round.winnerTeamId || entry?.winnerTeamId || "数据不可用"}</dd><dt>结束原因</dt><dd>{roundEndReasonLabel(round.endReason ?? entry?.endReason)}</dd></dl>
    {round.status !== "official" && <p role="note" className="status-warning">{round.status === "result_only" ? "已有胜负结果，但缺少 RoundEndOfficial。" : "该回合结果可能不完整。"}</p>}</section>;
}

function PlayerPanel({ players, snapshot, selectedSlot, onSelect }: { players: ReplayPlayer[]; snapshot: PlaybackSnapshot; selectedSlot: number | null; onSelect(slot: number): void }) {
  const states = new Map(snapshot.interpolatedPlayers.map(player => [player.slot, player])), selected = selectedSlot === null ? undefined : states.get(selectedSlot), player = selectedSlot === null ? undefined : players.find(item => item.slot === selectedSlot);
  return <section className="panel"><h2>玩家</h2><div className="player-grid">{players.map(item => { const state = states.get(item.slot); return <button aria-label={`选择玩家 ${item.name}`} className={item.slot === selectedSlot ? "selected" : ""} key={item.slot} onClick={() => onSelect(item.slot)}><span>{item.name}</span><small>{state ? `${state.health} HP` : "当前帧无数据"}</small></button>; })}</div>
    <dl className="player-detail"><dt>名称</dt><dd>{player?.name ?? "请选择玩家"}</dd><dt>队伍</dt><dd>{player ? `${player.side ?? "阵营不可用"} / ${player.teamId}` : "数据不可用"}</dd><dt>生命 / 护甲</dt><dd>{selected ? `${selected.health} / ${selected.armor ?? "数据不可用"}` : "数据不可用"}</dd><dt>武器</dt><dd>{selected?.weapon?.name ?? "数据不可用"}</dd><dt>世界坐标</dt><dd>{selected ? `${selected.world.x.toFixed(1)}, ${selected.world.y.toFixed(1)}${"z" in selected.world ? `, ${selected.world.z.toFixed(1)}` : ""}` : "数据不可用"}</dd><dt>Yaw / Pitch</dt><dd>{selected ? `${selected.yaw?.toFixed(1) ?? "数据不可用"} / ${selected.pitch?.toFixed(1) ?? "数据不可用"}` : "数据不可用"}</dd><dt>闪光</dt><dd>{selected ? `${selected.flashedMs ?? 0} ms` : "数据不可用"}</dd><dt>存活</dt><dd>{selected ? (selected.alive ? "是" : "否") : "数据不可用"}</dd></dl></section>;
}

function EventPanel({ events, allEvents, players, selectedSlot, relatedOnly, onRelatedOnly, eventTypes, onEventTypes, onSeek }: { events: ReplayEvent[]; allEvents: ReplayEvent[]; players: Map<number, ReplayPlayer>; selectedSlot: number | null; relatedOnly: boolean; onRelatedOnly(value: boolean): void; eventTypes: Set<string>; onEventTypes(value: Set<string>): void; onSeek(event: ReplayEvent): void }) {
  const categories = [...new Set(allEvents.map(event => event.type))].sort(), shown = events.slice(0, 300);
  return <section className="panel event-panel"><h2>事件 <small>{events.length}</small></h2><div className="event-filters"><button className={eventTypes.size === 0 ? "selected" : ""} onClick={() => onEventTypes(new Set())}>全部</button>{categories.map(type => <button key={type} className={eventTypes.has(type) ? "selected" : ""} onClick={() => { const next = new Set(eventTypes); next.has(type) ? next.delete(type) : next.add(type); onEventTypes(next); }}>{type}</button>)}<label className="check-label"><input type="checkbox" checked={relatedOnly} disabled={selectedSlot === null} onChange={event => onRelatedOnly(event.target.checked)} />仅相关</label></div><div className="event-list">{shown.map((event, index) => <button key={`${event.tick}-${index}`} onClick={() => onSeek(event)}><span className={`event-icon ${eventCategory(event)}`}>{eventCategory(event).slice(0, 1).toUpperCase()}</span><span>{eventLabel(event, players)}<small>tick {event.tick} · frame {event.demoFrame}</small></span></button>)}{events.length > shown.length && <p className="list-limit">仅显示前 {shown.length} 项，请使用筛选缩小范围。</p>}</div></section>;
}

function formatTime(milliseconds: number) { const total = Math.max(0, Math.round(milliseconds)); return `${Math.floor(total / 60000)}:${String(Math.floor(total / 1000) % 60).padStart(2, "0")}.${String(total % 1000).padStart(3, "0")}`; }
