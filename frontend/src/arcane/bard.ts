import { html, nothing, css, unsafeCSS, type TemplateResult } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import type { HassState, HomeAssistant } from '../hass-types';
import { ArcaneCard, ConfigError, callSafely, fireMoreInfo, isObject, parseService, registerCard, stubEntity, v } from './base';
import { BARD_CSS, bardScene, type Pose } from './bard-sprite';
import { ARCANE_COPY, fill } from './copy';
import { num } from './format';
import { areaOf } from './house';
import { ARCANE, FONT_BODY, FONT_PIXEL } from './theme';

const C = ARCANE_COPY;
const A = ARCANE;
const u = unsafeCSS;
const TAG = 'cuest-bard-card';
const EXPIRY_MS = 3000;
const MAX_SOURCES = 4;
const SEGMENTS = 12;
const VOLUME_STEPS = 10;
const SECOND = 1000;
const DEFAULT_STATUS = 'sensor.cuest_bard';
/** The integration's default wake-and-play timeout, for a failed run that does not report its own. */
const DEFAULT_TIMEOUT = 40;
/** How long the quest-done banner shows after `fanfare_at`. */
const BANNER_MS = 8000;
/** After the run reports playing, how long a player that does not play yet still shows the start step. */
const SETTLE_MS = 10_000;
/** localStorage key prefix for the selected speaker; the first speaker's player completes it. */
const STORE = 'cuest-bard-speaker:';
const PARCH_EDGE = '#B89A5E';
const SEAL = '#B8323A';
const SEAL_SHADE = '#7E1F28';
const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

/** Player states in which a speaker counts as awake (the integration uses the same set). */
export const AWAKE = new Set(['idle', 'on', 'playing', 'paused', 'buffering']);
/** Run states of `sensor.cuest_bard` while a speaker is being woken and started. */
const WAKING = ['waking', 'waiting', 'starting'];

export interface Speaker {
  player: string;
  name?: string;
  wake?: string[];
}

export interface Playlist {
  name: string;
  media_id: string;
}

interface Source {
  name: string;
  service: string;
  data?: Record<string, unknown>;
}

interface BardConfig {
  name?: string;
  speakers: Speaker[];
  playlists: 'favorites' | Playlist[];
  status_entity: string;
  variant: 'full' | 'compact';
  sources: Source[];
}

/** The latest `cuest.bard_play` run, as `sensor.cuest_bard` reports it. */
export interface BardRun {
  state: string;
  player: string;
  media_id: string | null;
  /** The media type the run played; null when the sensor does not say (the action's default then). */
  media_type: string | null;
  media_name: string | null;
  /** False when the speaker was already awake and the run only started the music; null when the sensor does not say. */
  woke: boolean | null;
  step_started: string | null;
  error: 'timeout' | 'play_failed' | null;
  timeout: number | null;
}

const text = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');
const textOrNull = (x: unknown): string | null => text(x) || null;

function readStore(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStore(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: just don't remember */
  }
}

/** "1:05": whole seconds as minutes and seconds. */
const mss = (sec: number): string => {
  const t = Math.max(0, Math.floor(sec));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

function readWake(x: unknown, where: string): string[] | undefined {
  if (x === undefined || x === null || x === '') return undefined;
  const list = Array.isArray(x) ? x : [x];
  if (!list.every((e) => typeof e === 'string' && ENTITY_ID.test(e))) {
    throw new ConfigError(`${where}: "wake" must be an entity id or a list of entity ids`);
  }
  return list.length ? (list as string[]) : undefined;
}

function readPlaylists(x: unknown): 'favorites' | Playlist[] {
  if (x === undefined || x === null || x === 'favorites') return 'favorites';
  if (!Array.isArray(x)) throw new ConfigError(`${TAG}: "playlists" must be favorites or a list of { name, media_id } items`);
  return x.map((item) => {
    if (!isObject(item)) throw new ConfigError(`${TAG}: "playlists" must be favorites or a list of { name, media_id } items`);
    const where = `${TAG}: "playlists" item`;
    const name = v.str(item, 'name', where, true) as string;
    const mediaId = v.str(item, 'media_id', where);
    if (!mediaId) throw new ConfigError(`${where}: "media_id" is required`);
    return { name, media_id: mediaId };
  });
}

/** Pixel transport glyphs on an 8×8 grid, as in the mockup. */
const ICON = {
  prev: html`<svg class="i-prev" viewBox="0 0 8 8" aria-hidden="true"><rect x="1" y="1" width="1" height="6" fill="${A.text}"/><path d="M7 1v6L3 4z" fill="${A.text}"/></svg>`,
  next: html`<svg class="i-next" viewBox="0 0 8 8" aria-hidden="true"><rect x="6" y="1" width="1" height="6" fill="${A.text}"/><path d="M1 1v6l4-3z" fill="${A.text}"/></svg>`,
  pause: html`<svg class="i-pause" viewBox="0 0 8 8" aria-hidden="true"><rect x="2" y="1" width="1.5" height="6" fill="${A.ink}"/><rect x="4.5" y="1" width="1.5" height="6" fill="${A.ink}"/></svg>`,
  play: html`<svg class="i-play" viewBox="0 0 8 8" aria-hidden="true"><path d="M2 1v6l5-3z" fill="${A.ink}"/></svg>`,
  vol: html`<svg class="i-vol" viewBox="0 0 8 8" aria-hidden="true"><rect x="0" y="3" width="2" height="2" fill="${A.soft}"/><path d="M2 3l3-2v6L2 5z" fill="${A.soft}"/><rect x="6" y="2" width="1" height="4" fill="${A.soft}"/></svg>`,
};

export class CuestBardCard extends ArcaneCard<BardConfig> {
  readonly tag = TAG;

  static styles = [
    ...ArcaneCard.styles,
    css`
      :host{display:block}
      .bard{display:flex;flex-direction:column;gap:12px;box-sizing:border-box;background:${u(A.panel)};border:2px solid ${u(A.panelBorder)};border-radius:14px;padding:12px;color:${u(A.text)}}
      .bard.on{border-color:${u(A.gold)}}
      .bard.failed{border-color:${u(A.staminaLow)}}
      .bard.glow{border-color:${u(A.gold)};box-shadow:0 0 14px rgba(247,210,122,.5);animation:bd-glow 3s ease-in-out infinite}
      @keyframes bd-glow{0%,100%{box-shadow:0 0 10px rgba(247,210,122,.3)}50%{box-shadow:0 0 24px rgba(247,210,122,.7)}}
      .banner{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 10px;padding:8px 12px;border-radius:10px;background:${u(A.litIconBg)};border:2px solid ${u(A.gold)}}
      .banner b{min-width:0;font:700 15px/1.2 ${u(FONT_PIXEL)};color:${u(A.goldText)};overflow-wrap:anywhere}
      .banner span{font:700 15px/1.2 ${u(FONT_PIXEL)};color:${u(A.staminaOk)};white-space:nowrap}
      .scene{aspect-ratio:64/30;width:100%;box-sizing:border-box;border-radius:10px;overflow:hidden;border:2px solid ${u(A.rim)};background:#0E1124}
      .scene svg{display:block;width:100%;height:100%}
      .txt{display:flex;flex-direction:column;gap:3px;min-width:0}
      .info{display:flex;flex-direction:column;justify-content:center;gap:3px;min-height:44px;width:100%;min-width:0;box-sizing:border-box;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
      .who{font-size:13px;color:${u(A.muted)};overflow-wrap:anywhere}
      .title{font-weight:700;font-size:17px;line-height:1.25;overflow-wrap:anywhere}
      .state{font:700 19px/1.15 ${u(FONT_PIXEL)};color:${u(A.goldText)};overflow-wrap:anywhere}
      .state.dim{color:${u(A.soft)}}
      .state.bad{color:${u(A.staminaLow)}}
      .sub{font-size:13px;color:${u(A.soft)};overflow-wrap:anywhere}
      .chip{align-self:flex-start;max-width:100%;min-height:44px;display:flex;align-items:center;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer;touch-action:manipulation}
      .spk{max-width:100%;box-sizing:border-box;font-size:13px;padding:5px 10px;border-radius:999px;border:2px solid ${u(A.controlBorder)};color:${u(A.soft)};display:inline-flex;gap:6px;align-items:center;overflow-wrap:anywhere}
      .spk.on{border-color:${u(A.gold)};color:${u(A.goldText)}}
      .spk b{font-weight:400;font-size:10px}
      .spk i,.pick i{flex:none;width:8px;height:8px;background:${u(A.controlBorder)}}
      .spk i.awake,.pick i.awake{background:${u(A.staminaOk)}}
      .spks{display:flex;flex-wrap:wrap;gap:6px}
      .pick{min-height:44px;max-width:100%;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;padding:0 12px;border-radius:999px;border:2px solid ${u(A.controlBorder)};background:${u(A.bardPanel)};color:${u(A.soft)};font:600 13px/1.2 ${u(FONT_BODY)};text-align:left;overflow-wrap:anywhere;cursor:pointer;touch-action:manipulation}
      .pick.cur{border-color:${u(A.gold)};color:${u(A.goldText)}}
      .act{display:flex;flex-wrap:wrap;gap:8px}
      .act button{min-height:44px;max-width:100%;padding:0 14px;border-radius:8px;border:2px solid ${u(A.gold)};background:${u(A.parchment)};color:${u(A.ink)};box-shadow:0 2px 0 ${u(A.rim)};font:700 14px/1.2 ${u(FONT_PIXEL)};overflow-wrap:anywhere;cursor:pointer;touch-action:manipulation}
      .act button.ghost{background:transparent;color:${u(A.soft)};border-color:${u(A.controlBorder)};box-shadow:none}
      .shelf{display:flex;gap:10px;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x proximity;padding:8px 8px 10px;scrollbar-width:thin;scrollbar-color:${u(A.controlBorder)} transparent}
      .scroll{scroll-snap-align:center;flex:none;position:relative;width:112px;min-height:62px;box-sizing:border-box;margin:0 6px;padding:12px 10px 10px;border:0;border-left:2px solid ${u(PARCH_EDGE)};border-right:2px solid ${u(PARCH_EDGE)};border-radius:0;background:linear-gradient(#F8F0DE,#EADCBC);color:${u(A.ink)};font:700 13px/1.15 ${u(FONT_PIXEL)};display:flex;align-items:center;justify-content:center;text-align:center;cursor:pointer;touch-action:manipulation}
      .scroll::before,.scroll::after{content:"";position:absolute;left:-6px;right:-6px;height:8px;border-radius:4px;background:linear-gradient(#D7B06A,#8A6A30);border:1px solid ${u(A.rim)}}
      .scroll::before{top:-4px}
      .scroll::after{bottom:-4px}
      .scroll .nm{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
      .scroll .seal{position:absolute;right:6px;bottom:6px;width:10px;height:10px;border-radius:50%;background:${u(SEAL)};box-shadow:inset -2px -2px 0 ${u(SEAL_SHADE)}}
      .scroll.on{outline:2px solid ${u(A.goldText)};outline-offset:5px}
      .scroll:focus-visible{outline:2px dashed ${u(A.text)};outline-offset:5px}
      .parch{margin:0;padding:10px 12px;background:${u(A.parchment)};color:${u(A.ink)};border-left:4px solid ${u(PARCH_EDGE)};border-right:4px solid ${u(PARCH_EDGE)};font:700 13px/1.3 ${u(FONT_PIXEL)}}
      .steps{display:flex;flex-direction:column;gap:3px;font-size:13px;margin-top:4px}
      .ok{color:${u(A.staminaOk)}}
      .now{color:${u(A.goldText)}}
      .wait{color:${u(A.muted)}}
      .song{display:flex;flex-direction:column;gap:4px}
      .bar{display:flex;gap:2px}
      .bar i{flex:1;height:6px;background:${u(A.track)}}
      .bar i.on{background:${u(A.goldText)}}
      .bar.blink i.on{animation:bd-blink 1s steps(2) infinite}
      @keyframes bd-blink{50%{opacity:.35}}
      .times{display:flex;justify-content:space-between;font-size:12px;color:${u(A.muted)};font-variant-numeric:tabular-nums}
      .ctl{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
      .btn{width:44px;height:44px;min-width:44px;min-height:44px;flex:none;box-sizing:border-box;display:grid;place-items:center;padding:0;border-radius:10px;border:2px solid ${u(A.controlBorder)};background:${u(A.bardPanel)};cursor:pointer;touch-action:manipulation}
      .btn.big{width:52px;height:52px;border-radius:12px;background:${u(A.gold)};border-color:${u(A.rim)};box-shadow:0 3px 0 ${u(A.rim)}}
      .btn.big:active{transform:translateY(3px);box-shadow:none}
      .btn svg{width:20px;height:20px}
      .vol{display:flex;flex:1 1 200px;align-items:center;min-width:0}
      .vol svg{flex:none;width:18px;height:18px;margin-right:6px}
      .vol button{flex:1;min-width:0;min-height:44px;padding:0 1px;border:0;background:none;display:flex;align-items:center;cursor:pointer;touch-action:manipulation}
      .vol button i{display:block;width:100%;height:12px;background:${u(A.track)}}
      .vol button.on i{background:${u(A.soft)}}
      button:focus-visible{outline:2px solid ${u(A.goldText)};outline-offset:2px}
      button[aria-disabled='true']{opacity:.5;cursor:progress}
      .ctl svg{shape-rendering:crispEdges}
      .msg{margin:0;font-size:13px;color:${u(A.soft)}}
      @media (prefers-reduced-motion: reduce){.bar.blink i.on{animation:none}.bard.glow{animation:none}}
      ${u(BARD_CSS)}
    `,
  ];

  /** Index of the selected speaker in `config.speakers`. */
  private _speaker = 0;
  /** The player picked in this card, kept across a new config while it is still configured. */
  private _picked?: string;
  /** True while the speaker list under the chip is open. */
  private _open = false;
  private _busy = new Set<string>();
  /** Clears the quest-done banner when its 8 s are up; `_bannerAt` is the `fanfare_at` it belongs to. */
  private _bannerTimer?: ReturnType<typeof setTimeout>;
  private _bannerAt: number | null = null;
  /** Re-renders when the start-step hold after a playing run ends; `_settleAt` is the `step_started` it belongs to. */
  private _settleTimer?: ReturnType<typeof setTimeout>;
  private _settleAt: number | null = null;
  /** True after a call failed, until the next tap. */
  private _note = false;
  private _volPending: number | null = null;
  private _volSent: number | null = null;
  private _volQueued: number | null = null;
  private _volInflight = false;
  private _volGen = 0;
  /** The player the volume queue belongs to; a different selected player starts it afresh. */
  private _volFor?: string;
  private _expiry?: ReturnType<typeof setTimeout>;
  /** Re-renders the song bar once a second while music plays. */
  private _tick?: ReturnType<typeof setInterval>;
  /** The scene string for the current pose and cover; a new one restarts its animations, so it is kept while they hold. */
  private _scene?: { pose: Pose; cover: string | null; svg: string };

  static getStubConfig(h?: HomeAssistant): object {
    return { entity: stubEntity(h, [(id) => id.startsWith('media_player.')], 'media_player.living_room') };
  }

  protected validate(raw: Record<string, unknown>): BardConfig {
    const speakers: Speaker[] = [];
    for (const item of v.list(raw, 'speakers', TAG)) {
      if (!isObject(item)) throw new ConfigError(`${TAG}: "speakers" must be a list of { player, name, wake } items`);
      const where = `${TAG}: "speakers" item`;
      const player = v.entity(item, 'player', where, ['media_player']);
      if (!player) throw new ConfigError(`${where}: "player" is required`);
      const sp: Speaker = { player };
      const sName = v.str(item, 'name', where);
      if (sName) sp.name = sName;
      const wake = readWake(item.wake, where);
      if (wake) sp.wake = wake;
      speakers.push(sp);
    }
    const entity = v.entity(raw, 'entity', TAG, ['media_player']);
    if (!speakers.length) {
      if (!entity) throw new ConfigError(`${TAG}: "speakers" is required (a list of { player } items, or the older "entity")`);
      speakers.push({ player: entity });
    }
    const cfg: BardConfig = {
      speakers,
      playlists: readPlaylists(raw.playlists),
      status_entity: v.entity(raw, 'status_entity', TAG, ['sensor']) ?? DEFAULT_STATUS,
      variant: v.oneOf(raw, 'variant', TAG, ['full', 'compact'] as const, 'full'),
      sources: [],
    };
    const name = v.str(raw, 'name', TAG);
    if (name) cfg.name = name;
    for (const item of v.list(raw, 'sources', TAG, MAX_SOURCES)) {
      if (!isObject(item)) throw new ConfigError(`${TAG}: "sources" must be a list of { name, service } items`);
      const where = `${TAG}: "sources" item`;
      const sName = v.str(item, 'name', where, true) as string;
      const service = v.str(item, 'service', where, true) as string;
      parseService(service, TAG);
      const src: Source = { name: sName, service };
      if (item.data !== undefined && item.data !== null) {
        if (!isObject(item.data)) throw new ConfigError(`${where}: "data" must be an object`);
        src.data = item.data;
      }
      cfg.sources.push(src);
    }
    return cfg;
  }

  setConfig(raw: unknown): void {
    super.setConfig(raw);
    const sp = this.config.speakers;
    const at = (id: string | null | undefined) => (id ? sp.findIndex((x) => x.player === id) : -1);
    const kept = at(this._picked);
    const saved = at(readStore(this.storeKey()));
    this._speaker = kept >= 0 ? kept : saved >= 0 ? saved : 0;
  }

  getCardSize(): number {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto' as const };
  }

  /** The selected speaker; the first one when the index is out of range. */
  private get selected(): Speaker {
    return this.config.speakers[this._speaker] ?? this.config.speakers[0];
  }

  protected signature(h: HomeAssistant): string {
    const c = this.config;
    const s = h.states[this.selected.player];
    const bard = h.states[c.status_entity];
    return JSON.stringify([
      this._speaker,
      s?.state ?? null,
      s?.attributes ?? null,
      bard?.state ?? null,
      bard?.attributes ?? null,
      c.speakers.map((sp) => [h.states[sp.player]?.state ?? null, this.speakerName(h, sp)]),
      this.nameFor(h),
    ]);
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.syncTick();
    this.syncBanner();
    this.syncSettle();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopTick();
    this.syncBanner();
    this.syncSettle();
    // A volume waiting behind an in-flight call goes out now; the in-flight reply is ignored after the reset.
    const queued = this._volQueued;
    const id = this._volFor;
    const h = this._hass;
    this.resetVolume();
    if (queued !== null && h && id) {
      void callSafely(() => h.callService('media_player', 'volume_set', { entity_id: id, volume_level: queued / 100 }));
    }
  }

  protected willUpdate(): void {
    if (!this.config) return;
    const id = this.selected.player;
    if (id !== this._volFor) {
      this.resetVolume();
      this._volFor = id;
    }
  }

  protected updated(): void {
    this.syncTick();
    this.syncBanner();
    this.syncSettle();
  }

  /** One timer per fanfare: it re-renders when the banner's 8 s are up; none without a current banner. */
  private syncBanner(): void {
    const at = this.isConnected && this._hass && this.config ? (this.fanfare(this._hass)?.at ?? null) : null;
    if (at === this._bannerAt && (at === null || this._bannerTimer !== undefined)) return;
    if (this._bannerTimer !== undefined) clearTimeout(this._bannerTimer);
    this._bannerTimer = undefined;
    this._bannerAt = at;
    if (at === null) return;
    this._bannerTimer = setTimeout(() => {
      this._bannerTimer = undefined;
      this.requestUpdate();
    }, Math.max(0, at + BANNER_MS - Date.now()));
  }

  /** One timer while a playing run holds the start step: it re-renders when the hold's 10 s are up. */
  private syncSettle(): void {
    const at = this.isConnected && this._hass && this.config ? this.settling(this._run()) : null;
    if (at === this._settleAt && (at === null || this._settleTimer !== undefined)) return;
    if (this._settleTimer !== undefined) clearTimeout(this._settleTimer);
    this._settleTimer = undefined;
    this._settleAt = at;
    if (at === null) return;
    this._settleTimer = setTimeout(() => {
      this._settleTimer = undefined;
      this.requestUpdate();
    }, Math.max(0, at + SETTLE_MS - Date.now()));
  }

  /**
   * Right after the run reports `playing` the player can still be idle for a moment; for up to 10 s after the run's
   * `step_started` the card keeps the start step instead of dozing off. The start time while that holds; null otherwise.
   */
  private settling(run: BardRun | null): number | null {
    if (run?.state !== 'playing' || !run.step_started) return null;
    const st = this._hass?.states[this.selected.player]?.state;
    if (st === 'playing' || st === 'paused') return null;
    const at = Date.parse(run.step_started);
    if (!Number.isFinite(at)) return null;
    const age = Date.now() - at;
    return age < SETTLE_MS && age > -SETTLE_MS ? at : null;
  }

  /** Ticks once a second while the selected player plays, so the song bar moves; no timer otherwise. */
  private syncTick(): void {
    const playing = this.isConnected && !!this.config && this._hass?.states[this.selected.player]?.state === 'playing';
    if (playing && this._tick === undefined) this._tick = setInterval(() => this.requestUpdate(), SECOND);
    else if (!playing) this.stopTick();
  }

  private stopTick(): void {
    if (this._tick !== undefined) clearInterval(this._tick);
    this._tick = undefined;
  }

  /** The status sensor's run, only when it is about the selected speaker; null otherwise. */
  _run(): BardRun | null {
    const h = this._hass;
    if (!h || !this.config) return null;
    const s = h.states[this.config.status_entity];
    const a = s?.attributes;
    if (!s || !a || a.player !== this.selected.player) return null;
    return {
      state: s.state,
      player: a.player as string,
      media_id: textOrNull(a.media_id),
      media_type: textOrNull(a.media_type),
      media_name: textOrNull(a.media_name),
      woke: typeof a.woke === 'boolean' ? a.woke : null,
      step_started: textOrNull(a.step_started),
      error: a.error === 'timeout' || a.error === 'play_failed' ? a.error : null,
      timeout: num(a.timeout),
    };
  }

  /**
   * Wakes `speaker` if needed and plays: `cuest.bard_play` with its player, its wake entities and `extra`. While a call
   * with the same `key` is in flight a second one sends nothing; the control for that key shows as busy meanwhile.
   */
  async _callPlay(speaker: Speaker, extra: Record<string, unknown>, key = 'play'): Promise<void> {
    const h = this._hass;
    if (!h || this._busy.has(key)) return;
    this._busy.add(key);
    this._note = false;
    this.requestUpdate();
    const data: Record<string, unknown> = { player: speaker.player, ...(speaker.wake ? { wake: speaker.wake } : {}), ...extra };
    const ok = await callSafely(() => h.callService('cuest', 'bard_play', data));
    this._busy.delete(key);
    if (!ok) this._note = true;
    this.requestUpdate();
  }

  private storeKey(): string {
    return STORE + this.config.speakers[0].player;
  }

  /** Selects speaker `i` and remembers it in this browser. */
  private select(i: number): void {
    const sp = this.config.speakers[i];
    this._speaker = i;
    this._picked = sp.player;
    writeStore(this.storeKey(), sp.player);
    this.requestUpdate();
  }

  /** From the list: another speaker while music plays takes the queue over; otherwise it is only selected. */
  private pick(i: number): void {
    const h = this._hass;
    const cur = this.selected;
    const next = this.config.speakers[i];
    this._open = false;
    this.requestUpdate();
    if (!h || !next || next === cur) return;
    const s = h.states[cur.player];
    if (s?.state === 'playing') {
      const name = this.playlistOf(s, this._run());
      void this._callPlay(next, { transfer_from: cur.player, ...(name ? { media_name: name } : {}) }, `spk:${next.player}`);
    }
    this.select(i);
  }

  /** The run while it is under way or has just started the music; a failed or idle run says nothing about now. */
  private live(run: BardRun | null): BardRun | null {
    return run && (WAKING.includes(run.state) || run.state === 'playing') ? run : null;
  }

  /** The playlist the player is on: its own attribute, else the name of the live run that started it. */
  private playlistOf(s: HassState, run: BardRun | null): string {
    return text(s.attributes.media_playlist) || this.live(run)?.media_name || '';
  }

  /** The configured playlists, else the favourites on the status sensor; malformed items are skipped. */
  private playlists(h: HomeAssistant): Playlist[] {
    if (this.config.playlists !== 'favorites') return this.config.playlists;
    const raw = h.states[this.config.status_entity]?.attributes.playlists;
    if (!Array.isArray(raw)) return [];
    const out: Playlist[] = [];
    for (const item of raw) {
      if (!isObject(item)) continue;
      const name = text(item.name);
      const mediaId = text(item.media_id);
      if (name && mediaId) out.push({ name, media_id: mediaId });
    }
    return out;
  }

  /** The quest-done fanfare while its banner shows (within 8 s of `fanfare_at`); null otherwise. */
  private fanfare(h: HomeAssistant): { at: number; title: string; xp: number | null } | null {
    const a = h.states[this.config.status_entity]?.attributes;
    const at = typeof a?.fanfare_at === 'string' ? Date.parse(a.fanfare_at) : NaN;
    if (!a || !Number.isFinite(at)) return null;
    const age = Date.now() - at;
    if (age >= BANNER_MS || age < -BANNER_MS) return null;
    const xp = num(a.fanfare_xp);
    return { at, title: text(a.fanfare_title), xp: xp === null ? null : Math.round(xp) };
  }

  /** The card's name: config, else the area of the first speaker, else its friendly name. */
  private nameFor(h: HomeAssistant): string {
    if (this.config.name) return this.config.name;
    const first = this.config.speakers[0].player;
    const area = areaOf(h, first);
    const an = area ? h.areas?.[area]?.name : undefined;
    return an || text(h.states[first]?.attributes.friendly_name) || first;
  }

  private speakerName(h: HomeAssistant, sp: Speaker): string {
    return sp.name || text(h.states[sp.player]?.attributes.friendly_name) || sp.player;
  }

  private resetVolume(): void {
    if (this._expiry !== undefined) clearTimeout(this._expiry);
    this._expiry = undefined;
    this._volPending = null;
    this._volSent = null;
    this._volQueued = null;
    this._volInflight = false;
    this._volGen++;
  }

  private run(key: string, call: () => Promise<unknown>): void {
    if (this._busy.has(key)) return;
    this._busy.add(key);
    this._note = false;
    this.requestUpdate();
    void callSafely(call).then((ok) => {
      if (!ok) this._note = true;
      this._busy.delete(key);
      this.requestUpdate();
    });
  }

  private callSource(src: Source, i: number): void {
    const h = this._hass;
    if (!h) return;
    const [domain, service] = parseService(src.service, TAG);
    this.run(`src${i}`, () => h.callService(domain, service, src.data ? { ...src.data } : {}));
  }

  private media(service: string, key: string): void {
    const h = this._hass;
    if (!h) return;
    const id = this.selected.player;
    this.run(key, () => h.callService('media_player', service, { entity_id: id }));
  }

  /** `pct` is 0–100; one volume segment is 10. */
  private changeVolume(pct: number): void {
    this._volPending = pct;
    this._note = false;
    if (this._expiry !== undefined) clearTimeout(this._expiry);
    this._expiry = undefined;
    if (this._volInflight) this._volQueued = pct;
    else this.sendVolume(pct);
    this.requestUpdate();
  }

  private sendVolume(pct: number): void {
    const h = this._hass;
    const id = this._volFor;
    if (!h || !id || pct === this._volSent) return this.armExpiry();
    this._volSent = pct;
    this._volInflight = true;
    const gen = this._volGen;
    void callSafely(() => h.callService('media_player', 'volume_set', { entity_id: id, volume_level: pct / 100 })).then((ok) => {
      if (gen !== this._volGen) return;
      this._volInflight = false;
      const q = this._volQueued;
      this._volQueued = null;
      const same = q === this._volSent;
      this._volSent = null;
      if (ok) {
        if (q !== null && !same) this.sendVolume(q);
        else this.armExpiry();
        return;
      }
      if (q !== null) {
        this.sendVolume(q);
        return;
      }
      this._note = true;
      this.resetVolume();
      this.requestUpdate();
    });
  }

  /** Without a hass echo the segments go back to the player's own level. */
  private armExpiry(): void {
    if (this._expiry !== undefined) clearTimeout(this._expiry);
    this._expiry = setTimeout(() => {
      this._expiry = undefined;
      this._volPending = null;
      this._volSent = null;
      this.requestUpdate();
    }, EXPIRY_MS);
  }

  /** Live position and duration in seconds; null without a usable duration. */
  private progress(s: HassState): { pos: number; dur: number } | null {
    const dur = num(s.attributes.media_duration);
    if (dur === null || dur <= 0) return null;
    let pos = num(s.attributes.media_position) ?? 0;
    const stamp = typeof s.attributes.media_position_updated_at === 'string' ? Date.parse(s.attributes.media_position_updated_at) : NaN;
    if (s.state === 'playing' && Number.isFinite(stamp)) pos += Math.max(0, (Date.now() - stamp) / SECOND);
    return { pos: Math.min(dur, Math.max(0, pos)), dur };
  }

  private scene(pose: Pose, cover: string | null): string {
    const sc = this._scene;
    if (sc?.pose !== pose || sc.cover !== cover) this._scene = { pose, cover, svg: bardScene(pose, cover) };
    return this._scene!.svg;
  }

  private busy(key: string): 'true' | typeof nothing {
    return this._busy.has(key) ? 'true' : nothing;
  }

  private awake(h: HomeAssistant, sp: Speaker): boolean {
    return AWAKE.has(h.states[sp.player]?.state ?? '');
  }

  /** The heading lines; a tap opens the selected player's more-info dialog. */
  private info(lines: TemplateResult): TemplateResult {
    return html`<button type="button" class="info" @click=${() => fireMoreInfo(this, this.selected.player)}>${lines}</button>`;
  }

  /** The speaker chip and, while open, the list of configured speakers. */
  private chip(h: HomeAssistant, sp: Speaker): TemplateResult {
    const awake = this.awake(h, sp);
    const toggle = () => {
      this._open = !this._open;
      this.requestUpdate();
    };
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      this._open = false;
      this.requestUpdate();
      void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLButtonElement>('button.chip')?.focus());
    };
    const list = this._open
      ? html`<div class="spks" role="group" aria-label="${C.bardSpeakers}" @keydown=${close}>${this.config.speakers.map((x, i) => {
          const name = this.speakerName(h, x);
          const up = this.awake(h, x);
          const cur = x === sp;
          return html`<button type="button" class="pick ${cur ? 'cur' : ''}" aria-label="${fill(up ? C.bardAwake : C.bardAsleep, { speaker: name })}" aria-current=${cur ? 'true' : nothing} aria-disabled=${this.busy(`spk:${x.player}`)} @click=${() => this.pick(i)}><i class=${up ? 'awake' : ''} aria-hidden="true"></i>${name}</button>`;
        })}</div>`
      : nothing;
    return html`<button type="button" class="chip" aria-expanded=${this._open ? 'true' : 'false'} @click=${toggle}><span class="spk ${awake ? 'on' : ''}"><i class=${awake ? 'awake' : ''} aria-hidden="true"></i>${this.speakerName(h, sp)}<b aria-hidden="true">▾</b></span></button>${list}`;
  }

  private segments(filled: number): TemplateResult {
    return html`${Array.from({ length: SEGMENTS }, (_, i) => html`<i class=${i < filled ? 'on' : ''}></i>`)}`;
  }

  /** The steps of a run under way; a speaker that was already awake (`woke` false) only has the start step. */
  private wakingText(h: HomeAssistant, sp: Speaker, run: BardRun, step: number): TemplateResult {
    const start = fill(C.bardStepStart, { name: run.media_name ?? run.media_id ?? '' }).trim();
    const skipped = run.woke === false;
    const labels = skipped ? [start] : [C.bardStepOn, C.bardStepWait, start];
    const at = skipped ? 0 : step;
    return html`<div class="txt">
      <span class="who">${fill(C.bardTitle, { name: this.nameFor(h) })}</span>
      <span class="state">${fill(skipped ? C.bardStarting : C.bardWaking, { speaker: this.speakerName(h, sp) })}</span>
      <div class="steps">${labels.map((label, i) =>
        i < at ? html`<span class="ok">✓ ${label}</span>` : i === at ? html`<span class="now">◆ ${label}</span>` : html`<span class="wait">◇ ${label}</span>`,
      )}</div>
    </div>`;
  }

  private idleText(h: HomeAssistant, sp: Speaker): TemplateResult {
    return html`<div class="txt">
      ${this.info(html`<span class="who">${fill(C.bardTitle, { name: this.nameFor(h) })}</span>
        <span class="state dim">${C.bardDozing}</span>
        <span class="sub">${C.bardPick}</span>`)}
      ${this.chip(h, sp)}
    </div>`;
  }

  private mediaText(h: HomeAssistant, sp: Speaker, s: HassState, run: BardRun | null): TemplateResult {
    const title = text(s.attributes.media_title) || fill(C.bardTitle, { name: this.nameFor(h) });
    const artist = text(s.attributes.media_artist);
    const playlist = this.playlistOf(s, run);
    return html`<div class="txt">
      ${this.info(html`<span class="title">${title}</span>
        ${artist ? html`<span class="sub">${artist}</span>` : nothing}
        ${playlist ? html`<span class="who">${fill(C.bardFrom, { playlist })}</span>` : nothing}`)}
      ${this.chip(h, sp)}
    </div>`;
  }

  /** A failed run: what went wrong in plain words, with the timeout the run really used. */
  private failedText(h: HomeAssistant, sp: Speaker, run: BardRun): TemplateResult {
    const speaker = this.speakerName(h, sp);
    const asleep = run.error === 'timeout';
    const seconds = Math.round(run.timeout ?? DEFAULT_TIMEOUT);
    return html`<div class="txt">
      ${this.info(html`<span class="who">${fill(C.bardTitle, { name: this.nameFor(h) })}</span>
        <span class="state bad">${fill(asleep ? C.bardAsleepTitle : C.bardPlayFailedTitle, { speaker })}</span>
        ${asleep ? html`<span class="sub">${fill(C.bardAsleepBody, { seconds })}</span>` : nothing}`)}
      ${this.chip(h, sp)}
    </div>`;
  }

  /** Try again, and with two or more speakers Play on the next one; nothing when the run has no media to repeat. */
  private failedActions(h: HomeAssistant, sp: Speaker, run: BardRun): TemplateResult | typeof nothing {
    if (!run.media_id) return nothing;
    const media = {
      media_id: run.media_id,
      ...(run.media_type ? { media_type: run.media_type } : {}),
      ...(run.media_name ? { media_name: run.media_name } : {}),
    };
    const all = this.config.speakers;
    const i = (all.indexOf(sp) + 1) % all.length;
    const next = all[i];
    const other = () => {
      void this._callPlay(next, media, 'other');
      this.select(i);
    };
    return html`<div class="act">
      <button type="button" aria-disabled=${this.busy('retry')} @click=${() => void this._callPlay(sp, media, 'retry')}>${C.bardRetry}</button>
      ${all.length >= 2
        ? html`<button type="button" class="ghost" aria-disabled=${this.busy('other')} @click=${other}>${fill(C.bardOther, { speaker: this.speakerName(h, next) })}</button>`
        : nothing}
    </div>`;
  }

  /** Playlists as sealed scrolls, then the old sources; one parchment note when there is nothing to play. */
  private shelf(h: HomeAssistant, sp: Speaker, s: HassState | undefined, run: BardRun | null): TemplateResult {
    const lists = this.playlists(h);
    const sources = this.config.sources;
    if (!lists.length && !sources.length) return html`<p class="parch">${C.bardNoPlaylists}</p>`;
    const live = this.live(run)?.media_id ?? null;
    const named = s && (s.state === 'playing' || s.state === 'paused') ? text(s.attributes.media_playlist) : '';
    const isOn = (p: Playlist) => (live ? p.media_id === live : !!named && p.name === named);
    return html`<div class="shelf" role="group" aria-label="${C.bardShelf}">
      ${lists.map((p) => {
        const on = isOn(p);
        const key = `pl:${p.media_id}`;
        const play = () => void this._callPlay(sp, { media_id: p.media_id, media_type: 'playlist', media_name: p.name }, key);
        return html`<button type="button" class="scroll ${on ? 'on' : ''}" aria-current=${on ? 'true' : nothing} aria-disabled=${this.busy(key)} @click=${play}><span class="nm">${p.name}</span><span class="seal" aria-hidden="true"></span></button>`;
      })}
      ${sources.map(
        (src, i) =>
          html`<button type="button" class="scroll src" aria-disabled=${this.busy(`src${i}`)} @click=${() => this.callSource(src, i)}><span class="nm">${src.name}</span></button>`,
      )}
    </div>`;
  }

  private banner(f: { title: string; xp: number | null }): TemplateResult {
    const quest = f.title ? fill(C.bardQuestDone, { title: f.title }) : fill(C.bardQuestDone, { title: '' }).replace(/\s*·\s*$/, '');
    return html`<div class="banner" role="status"><b>${quest}</b>${f.xp !== null ? html`<span>${fill(C.bardXp, { xp: f.xp })}</span>` : nothing}</div>`;
  }

  private song(s: HassState): TemplateResult | typeof nothing {
    const p = this.progress(s);
    if (!p) return nothing;
    const filled = Math.round((SEGMENTS * p.pos) / p.dur);
    return html`<div class="song">
      <div class="bar" role="progressbar" aria-label="${C.bardProgress}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((100 * p.pos) / p.dur)}">${this.segments(filled)}</div>
      <div class="times"><span>${mss(p.pos)}</span><span>${mss(p.dur)}</span></div>
    </div>`;
  }

  private controls(s: HassState): TemplateResult {
    const playing = s.state === 'playing';
    const busy = (k: string) => (this._busy.has(k) ? 'true' : nothing);
    const level = num(s.attributes.volume_level);
    const pct = this._volPending ?? (level === null ? 0 : Math.round(Math.min(1, Math.max(0, level)) * 100));
    const filled = Math.round(pct / 10);
    return html`<div class="ctl">
      <button type="button" class="btn" aria-label="${C.bardPrev}" aria-disabled=${busy('prev')} @click=${() => this.media('media_previous_track', 'prev')}>${ICON.prev}</button>
      <button type="button" class="btn big" aria-label="${playing ? C.bardPause : C.bardPlay}" aria-disabled=${busy('pp')} @click=${() => this.media('media_play_pause', 'pp')}>${playing ? ICON.pause : ICON.play}</button>
      <button type="button" class="btn" aria-label="${C.bardNext}" aria-disabled=${busy('next')} @click=${() => this.media('media_next_track', 'next')}>${ICON.next}</button>
      <div class="vol" role="group" aria-label="${C.bardVolume}">${ICON.vol}${Array.from({ length: VOLUME_STEPS }, (_, i) => {
        const n = i + 1;
        return html`<button type="button" class=${n <= filled ? 'on' : ''} aria-label="${fill(C.bardVolumeSet, { n })}" aria-pressed=${n === filled ? 'true' : 'false'} @click=${() => this.changeVolume(n * 10)}><i></i></button>`;
      })}</div>
    </div>`;
  }

  protected render(): TemplateResult | typeof nothing {
    const h = this._hass;
    if (!h || !this.config) return nothing;
    const sp = this.selected;
    const s = h.states[sp.player];
    const run = this._run();
    // A playing run whose player does not play yet holds the start step (the last one) for a moment.
    const step = run ? (this.settling(run) !== null ? WAKING.length - 1 : WAKING.indexOf(run.state)) : -1;
    const media = !!s && (s.state === 'playing' || s.state === 'paused');
    const fanfare = this.fanfare(h);
    let pose: Pose;
    let body: TemplateResult;
    let below: TemplateResult | typeof nothing = nothing;
    let failed = false;
    if (step >= 0) {
      pose = 'wake';
      body = this.wakingText(h, sp, run!, step);
      below = html`<div class="bar blink" aria-hidden="true">${this.segments(4 * (step + 1))}</div>`;
    } else if (s && media) {
      // Music started another way wins over a failed run, which the sensor keeps until the next call.
      pose = s.state === 'playing' ? (fanfare ? 'fanfare' : 'play') : 'wake';
      body = this.mediaText(h, sp, s, run);
      below = html`${this.song(s)}${this.controls(s)}`;
    } else if (run?.state === 'failed') {
      failed = true;
      pose = 'failed';
      body = this.failedText(h, sp, run);
      below = this.failedActions(h, sp, run);
    } else {
      pose = 'sleep';
      body = s ? this.idleText(h, sp) : this.missing(sp.player);
    }
    // Only the current music's cover goes into the painting; an idle player's last picture does not.
    const cover = media ? textOrNull(s!.attributes.entity_picture) : null;
    const on = step >= 0 || s?.state === 'playing';
    const cls = ['bard', on ? 'on' : '', failed ? 'failed' : '', fanfare ? 'glow' : ''].filter(Boolean).join(' ');
    return html`<div class=${cls}>
      ${fanfare ? this.banner(fanfare) : nothing}
      <div class="scene">${unsafeSVG(this.scene(pose, cover))}</div>
      ${body}
      ${below}
      ${this.shelf(h, sp, s, run)}
      ${this._note ? html`<p class="msg" role="status">${C.bardFailed}</p>` : nothing}
    </div>`;
  }
}

registerCard(TAG, CuestBardCard, { name: 'Cuest bard', description: 'A pixel bard on a tavern stage who plays your Music Assistant playlists.' });
