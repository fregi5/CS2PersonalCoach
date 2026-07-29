import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReplayDataSource } from "../../packages/replay-core/src/data-source.ts";
import { App } from "../../apps/web/src/App.tsx";
import type { TacticalAreaDataset } from "../../apps/web/src/tactical-area-data.ts";
import { manifest, players, replayRound } from "./fixtures.ts";

function makeSource(): ReplayDataSource & { loadRound: ReturnType<typeof vi.fn> } {
  return { loadManifest: vi.fn(async () => manifest), loadPlayers: vi.fn(async () => players), getRadarImageSource: vi.fn(async () => null),
    loadRound: vi.fn(async (number: number) => replayRound(number, number === 2 ? "result_only" : "official")) };
}
function setup() { const source = makeSource(); render(<App createDataSource={() => source} />); return source; }
const debugDataset: TacticalAreaDataset = {
  mapId: "de_mirage", version: "test", sourcePath: "test-callouts.json", sourceCoordinateSystem: "radar",
  mapMetadata: { mapId: "de_mirage", posX: 0, posY: 0, scale: 1, rotate: 0, zoom: 1, radarWidth: 1024, radarHeight: 1024, lowerLevelMaxUnits: null, source: "test", attribution: "test" },
  tacticalGraph: { mapId: "de_mirage", areaIds: ["test_mid"], connections: [], source: "test", status: "unavailable" },
  areas: [{ id: "test_mid", name: "Test Mid", cn: "测试中路", polygon: [{ x: -10, y: -10 }, { x: 210, y: -10 }, { x: 210, y: 10 }, { x: -10, y: 10 }], minZ: -10, maxZ: 10, priority: 20 }],
};

describe("Replay Player UI", () => {
  it("shows the map canvas and round information after loading", async () => { setup(); expect(await screen.findByText("回合 #1")).toBeInTheDocument(); expect(screen.getByLabelText("回放地图")).toBeInTheDocument(); expect(screen.getByText("de_mirage")).toBeInTheDocument(); });
  it("play button changes playback state", async () => { setup(); const button = await screen.findByRole("button", { name: "播放" }); fireEvent.click(button); expect(await screen.findByRole("button", { name: "暂停" })).toBeInTheDocument(); });
  it("scrubbing the timeline updates current time", async () => { setup(); await screen.findByText("回合 #1"); fireEvent.change(screen.getByLabelText("时间轴"), { target: { value: "500" } }); expect(screen.getByText(/0:00\.500/)).toBeInTheDocument(); });
  it("switching rounds loads only the selected round", async () => { const source = setup(); await screen.findByText("回合 #1"); fireEvent.change(screen.getByLabelText("回合选择"), { target: { value: "2" } }); expect(await screen.findByText("回合 #2")).toBeInTheDocument(); expect(source.loadRound).toHaveBeenCalledWith(2); });
  it("clicking an event seeks to its exact tick", async () => { setup(); await screen.findByText("回合 #1"); fireEvent.click(screen.getByText(/Alpha 击杀 Bravo/)); await waitFor(() => expect(screen.getAllByText(/tick 150/).length).toBeGreaterThan(1)); });
  it("shows a missing radar message instead of crashing", async () => { setup(); expect(await screen.findByText("缺少地图图片")).toBeInTheDocument(); expect(screen.getByText(/不会上传/)).toBeInTheDocument(); });
  it("shows a warning for result_only rounds", async () => { setup(); await screen.findByText("回合 #1"); fireEvent.change(screen.getByLabelText("回合选择"), { target: { value: "2" } }); expect(await screen.findByText(/缺少 RoundEndOfficial/)).toBeInTheDocument(); });
  it("selects a player without changing the replay clock", async () => { setup(); await screen.findByText("回合 #1"); fireEvent.change(screen.getByLabelText("时间轴"), { target: { value: "500" } }); fireEvent.click(screen.getByRole("button", { name: "选择玩家 Alpha" })); expect(screen.getByText(/0:00\.500/)).toBeInTheDocument(); expect(screen.getByText("100 / 50")).toBeInTheDocument(); });
  it("supports all selected and hidden route display modes", async () => { setup(); await screen.findByText("回合 #1"); const select = screen.getByLabelText("路线显示"); fireEvent.change(select, { target: { value: "selected" } }); expect(screen.getByText(/请先选择玩家/)).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "选择玩家 Alpha" })); expect(screen.queryByText(/请先选择玩家/)).not.toBeInTheDocument(); fireEvent.change(select, { target: { value: "hidden" } }); expect(select).toHaveValue("hidden"); });
  it("filters events related to the selected player", async () => { setup(); await screen.findByText("回合 #1"); fireEvent.click(screen.getByRole("button", { name: "选择玩家 Alpha" })); fireEvent.click(screen.getByLabelText("仅相关")); expect(screen.getByText(/Alpha 击杀 Bravo/)).toBeInTheDocument(); });
  it("keeps the page usable for an unconfigured map", async () => { const source = makeSource(); source.loadManifest = vi.fn(async () => ({ ...manifest, mapId: "unknown" })); render(<App createDataSource={() => source} />); expect(await screen.findByText(/尚未配置可靠雷达/)).toBeInTheDocument(); expect(await screen.findByLabelText("回放地图")).toBeInTheDocument(); expect(screen.queryByRole("alert")).not.toBeInTheDocument(); });
  it("clears a selected player safely when absent from the next round", async () => { const source = makeSource(); source.loadRound = vi.fn(async (number: number) => { const value = replayRound(number); if (number === 2) value.frames = value.frames.map(item => ({ ...item, players: [] })); return value; }); render(<App createDataSource={() => source} />); await screen.findByText("回合 #1"); fireEvent.click(screen.getByRole("button", { name: "选择玩家 Alpha" })); fireEvent.change(screen.getByLabelText("回合选择"), { target: { value: "2" } }); await screen.findByText("回合 #2"); expect(screen.getByText("请选择玩家")).toBeInTheDocument(); });
  it("keeps tactical-area debug off by default and persists the development toggle", async () => {
    const source = makeSource(); render(<App createDataSource={() => source} tacticalAreaDataset={debugDataset} />); await screen.findByText("回合 #1");
    expect(screen.queryByText("点位识别调试")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "点位调试" }));
    expect(screen.getByText("点位识别调试")).toBeInTheDocument();
    expect(screen.getByText("请选择一名玩家以检查点位")).toBeInTheDocument();
    expect(localStorage.getItem("tactical-fps-coach:tactical-area-debug")).toBe("true");
  });
  it("updates tactical-area resolution from the selected player and shared replay clock", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {}), source = makeSource();
    render(<App createDataSource={() => source} tacticalAreaDataset={debugDataset} />); await screen.findByText("回合 #1");
    fireEvent.click(screen.getByRole("button", { name: "点位调试" })); fireEvent.click(screen.getByRole("button", { name: "选择玩家 Alpha" }));
    expect(screen.getByText("test_mid")).toBeInTheDocument(); expect(screen.getByText("测试中路")).toBeInTheDocument(); expect(screen.getByText("唯一命中")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("时间轴"), { target: { value: "250" } });
    expect(screen.getByText("25 ticks")).toBeInTheDocument(); expect(screen.getByText(/X=50\.00 Y=0\.00 Z=0\.00/)).toBeInTheDocument();
    expect(log).toHaveBeenCalledWith("[TacticalAreaDebug]", expect.objectContaining({ area: "test_mid" })); log.mockRestore();
  });
  it("shows a visible unmatched tactical-area result", async () => {
    const source = makeSource(), unmatched = { ...debugDataset, areas: [{ ...debugDataset.areas[0]!, polygon: [{ x: 500, y: 500 }, { x: 510, y: 500 }, { x: 510, y: 510 }, { x: 500, y: 510 }] }] };
    render(<App createDataSource={() => source} tacticalAreaDataset={unmatched} />); await screen.findByText("回合 #1");
    fireEvent.click(screen.getByRole("button", { name: "点位调试" })); fireEvent.click(screen.getByRole("button", { name: "选择玩家 Alpha" }));
    expect(screen.getByText("没有区域覆盖")).toBeInTheDocument(); expect(screen.getAllByText("未识别").length).toBeGreaterThan(0);
  });
  it("places a coordinate probe on the radar and exposes copyable radar/world coordinates", async () => {
    const source = makeSource(); render(<App createDataSource={() => source} tacticalAreaDataset={debugDataset} />); await screen.findByText("回合 #1");
    fireEvent.click(screen.getByRole("button", { name: "点位调试" }));
    const canvas = screen.getByLabelText("回放地图");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 1024, bottom: 1024, width: 1024, height: 1024, toJSON: () => ({}) });
    fireEvent.click(canvas, { clientX: 100, clientY: 200 });
    expect(screen.getByText("X=100.00 Y=200.00")).toBeInTheDocument();
    expect(screen.getByText("X=100.00 Y=-200.00")).toBeInTheDocument();
    expect(screen.getByLabelText("雷达 polygon 顶点")).toHaveValue("[100.00, 200.00]");
  });
});
