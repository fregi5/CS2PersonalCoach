import type { AuditoryReplayRound, RawPerceptionRound, ReplayManifest, ReplayPlayer, ReplayRound } from "../../replay-types/src/index.ts";
import { parseAuditoryReplayRound, parseManifest, parsePlayers, parseRawPerceptionRound, parseRound } from "../../replay-types/src/validation.ts";

export interface ReplayDataSource {
  loadManifest(): Promise<ReplayManifest>;
  loadPlayers(): Promise<ReplayPlayer[]>;
  loadRound(roundNumber: number): Promise<ReplayRound>;
  loadRawPerceptionRound?(roundNumber: number): Promise<RawPerceptionRound | null>;
  loadAuditoryRound?(roundNumber: number): Promise<AuditoryReplayRound | null>;
  getRadarImageSource(): Promise<string | null>;
}

export interface HttpReplayDataSourceOptions { fetch?: typeof fetch; maxCachedRounds?: number }

export class HttpReplayDataSource implements ReplayDataSource {
  readonly baseUrl: URL;
  private readonly fetcher: typeof fetch;
  private readonly maxCachedRounds: number;
  private manifestPromise?: Promise<ReplayManifest>;
  private playersPromise?: Promise<ReplayPlayer[]>;
  private readonly rounds = new Map<number, Promise<ReplayRound>>();
  private readonly rawPerceptionRounds = new Map<number, Promise<RawPerceptionRound | null>>();
  private readonly auditoryRounds = new Map<number, Promise<AuditoryReplayRound | null>>();

  constructor(baseUrl: string | URL, options: HttpReplayDataSourceOptions = {}) {
    this.baseUrl = new URL(baseUrl.toString().replace(/\/?$/, "/"), typeof location === "undefined" ? "http://localhost/" : location.href);
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis); this.maxCachedRounds = options.maxCachedRounds ?? 4;
  }

  loadManifest(): Promise<ReplayManifest> {
    return this.manifestPromise ??= this.fetchJson(new URL("manifest.json", this.baseUrl), "manifest").then(parseManifest).catch(error => { this.manifestPromise = undefined; throw error; });
  }

  loadPlayers(): Promise<ReplayPlayer[]> {
    return this.playersPromise ??= this.loadManifest().then(manifest => this.fetchJson(new URL(manifest.playersFile, this.baseUrl), "players")).then(parsePlayers).then(document => document.players)
      .catch(error => { this.playersPromise = undefined; throw error; });
  }

  async loadRound(roundNumber: number): Promise<ReplayRound> {
    const cached = this.rounds.get(roundNumber); if (cached) { this.rounds.delete(roundNumber); this.rounds.set(roundNumber, cached); return cached; }
    const promise = this.loadManifest().then(manifest => {
      const entry = manifest.rounds.find(round => round.roundNumber === roundNumber); if (!entry) throw new Error(`round ${roundNumber} is not listed in manifest`);
      return this.fetchJson(new URL(entry.file, this.baseUrl), `round ${roundNumber}`).then(parseRound);
    }).catch(error => { this.rounds.delete(roundNumber); throw error; });
    this.rounds.set(roundNumber, promise);
    while (this.rounds.size > this.maxCachedRounds) this.rounds.delete(this.rounds.keys().next().value!);
    return promise;
  }

  async getRadarImageSource(): Promise<string | null> {
    const manifest = await this.loadManifest(); return manifest.radarImage ? new URL(manifest.radarImage, this.baseUrl).toString() : null;
  }

  async loadRawPerceptionRound(roundNumber: number): Promise<RawPerceptionRound | null> {
    const cached = this.rawPerceptionRounds.get(roundNumber); if (cached) return cached;
    const promise = this.loadManifest().then(manifest => {
      const entry = manifest.rounds.find(round => round.roundNumber === roundNumber);
      if (!entry) throw new Error(`round ${roundNumber} is not listed in manifest`);
      if (!entry.rawPerceptionFile) return null;
      return this.fetchJson(new URL(entry.rawPerceptionFile, this.baseUrl), `raw perception round ${roundNumber}`).then(parseRawPerceptionRound);
    }).catch(error => { this.rawPerceptionRounds.delete(roundNumber); throw error; });
    this.rawPerceptionRounds.set(roundNumber, promise);
    return promise;
  }

  async loadAuditoryRound(roundNumber: number): Promise<AuditoryReplayRound | null> {
    const cached = this.auditoryRounds.get(roundNumber); if (cached) return cached;
    const promise = this.loadManifest().then(manifest => {
      const entry = manifest.rounds.find(round => round.roundNumber === roundNumber);
      if (!entry?.auditoryFile) return null;
      return this.fetchJson(new URL(entry.auditoryFile, this.baseUrl), `auditory round ${roundNumber}`).then(parseAuditoryReplayRound);
    }).catch(error => { this.auditoryRounds.delete(roundNumber); throw error; });
    this.auditoryRounds.set(roundNumber, promise); return promise;
  }

  private async fetchJson(url: URL, label: string): Promise<unknown> {
    let response: Response;
    try { response = await this.fetcher(url); } catch (error) { throw new Error(`failed to load ${label} from ${url}: ${(error as Error).message}`); }
    if (!response.ok) throw new Error(`failed to load ${label} from ${url}: HTTP ${response.status}`);
    try { return await response.json(); } catch (error) { throw new Error(`invalid JSON for ${label} from ${url}: ${(error as Error).message}`); }
  }
}
