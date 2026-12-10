import { html, nothing, css, unsafeCSS, type TemplateResult } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import type { HassState, HomeAssistant } from '../hass-types';
import { ArcaneCard, ConfigError, callSafely, isObject, parseService, registerCard, stubEntity, v } from './base';
import { BARD_CSS, bardScene, type Pose } from './bard-sprite';
import { ARCANE_COPY, fill } from './copy';
import { num } from './format';
import { areaOf } from './house';
import { ARCANE, FONT_PIXEL } from './theme';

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
  media_name: string | null;
  step_started: string | null;
  error: 'timeout' | 'play_failed' | null;
  timeout: number | null;
}

const text = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');
const textOrNull = (x: unknown): string | null => text(x) || null;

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
      .scene{aspect-ratio:64/30;width:100%;box-sizing:border-box;border-radius:10px;overflow:hidden;border:2px solid ${u(A.rim)};background:#0E1124}
      .scene svg{display:block;width:100%;height:100%}
      .txt{display:flex;flex-direction:column;gap:3px;min-width:0}
      .who{font-size:13px;color:${u(A.muted)};overflow-wrap:anywhere}
      .title{font-weight:700;font-size:17px;line-height:1.25;overflow-wrap:anywhere}
      .state{font:700 19px/1.15 ${u(FONT_PIXEL)};color:${u(A.goldText)};overflow-wrap:anywhere}
      .state.dim{color:${u(A.soft)}}
      .sub{font-size:13px;color:${u(A.soft)};overflow-wrap:anywhere}
      .spk{align-self:flex-start;max-width:100%;box-sizing:border-box;margin-top:4px;font-size:13px;padding:5px 10px;border-radius:999px;border:2px solid ${u(A.controlBorder)};color:${u(A.soft)};display:inline-flex;gap:6px;align-items:center;overflow-wrap:anywhere}
      .spk.on{border-color:${u(A.gold)};color:${u(A.goldText)}}
      .spk i{flex:none;width:8px;height:8px;background:${u(A.controlBorder)}}
      .spk.on i{background:${u(A.staminaOk)}}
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
      @media (prefers-reduced-motion: reduce){.bar.blink i.on{animation:none}}
      ${u(BARD_CSS)}
    `,
  ];

  /** Index of the selected speaker in `config.speakers`. */
  private _speaker = 0;
  private _busy = new Set<string>();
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
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopTick();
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
      media_name: textOrNull(a.media_name),
      step_started: textOrNull(a.step_started),
      error: a.error === 'timeout' || a.error === 'play_failed' ? a.error : null,
      timeout: num(a.timeout),
    };
  }

  /** Wakes `speaker` if needed and plays: `cuest.bard_play` with its player, its wake entities and `extra`. */
  async _callPlay(speaker: Speaker, extra: Record<string, unknown>): Promise<void> {
    const h = this._hass;
    if (!h) return;
    this._note = false;
    this.requestUpdate();
    const data: Record<string, unknown> = { player: speaker.player, ...(speaker.wake ? { wake: speaker.wake } : {}), ...extra };
    const ok = await callSafely(() => h.callService('cuest', 'bard_play', data));
    if (!ok) {
      this._note = true;
      this.requestUpdate();
    }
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

  private chip(h: HomeAssistant, sp: Speaker): TemplateResult {
    const awake = AWAKE.has(h.states[sp.player]?.state ?? '');
    return html`<span class="spk ${awake ? 'on' : ''}"><i aria-hidden="true"></i>${this.speakerName(h, sp)}</span>`;
  }

  private segments(filled: number): TemplateResult {
    return html`${Array.from({ length: SEGMENTS }, (_, i) => html`<i class=${i < filled ? 'on' : ''}></i>`)}`;
  }

  private wakingText(h: HomeAssistant, sp: Speaker, run: BardRun): TemplateResult {
    const step = WAKING.indexOf(run.state);
    const labels = [C.bardStepOn, C.bardStepWait, fill(C.bardStepStart, { name: run.media_name ?? run.media_id ?? '' }).trim()];
    return html`<div class="txt">
      <span class="who">${fill(C.bardTitle, { name: this.nameFor(h) })}</span>
      <span class="state">${fill(C.bardWaking, { speaker: this.speakerName(h, sp) })}</span>
      <div class="steps">${labels.map((label, i) =>
        i < step ? html`<span class="ok">✓ ${label}</span>` : i === step ? html`<span class="now">◆ ${label}</span>` : html`<span class="wait">◇ ${label}</span>`,
      )}</div>
    </div>`;
  }

  private idleText(h: HomeAssistant, sp: Speaker): TemplateResult {
    return html`<div class="txt">
      <span class="who">${fill(C.bardTitle, { name: this.nameFor(h) })}</span>
      <span class="state dim">${C.bardDozing}</span>
      <span class="sub">${C.bardPick}</span>
      ${this.chip(h, sp)}
    </div>`;
  }

  private mediaText(h: HomeAssistant, sp: Speaker, s: HassState, run: BardRun | null): TemplateResult {
    const title = text(s.attributes.media_title) || fill(C.bardTitle, { name: this.nameFor(h) });
    const artist = text(s.attributes.media_artist);
    const playlist = text(s.attributes.media_playlist) || run?.media_name || '';
    return html`<div class="txt">
      <span class="title">${title}</span>
      ${artist ? html`<span class="sub">${artist}</span>` : nothing}
      ${playlist ? html`<span class="who">${fill(C.bardFrom, { playlist })}</span>` : nothing}
      ${this.chip(h, sp)}
    </div>`;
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
        return html`<button type="button" class=${n <= filled ? 'on' : ''} aria-label="${fill(C.bardVolumeSet, { n })}" @click=${() => this.changeVolume(n * 10)}><i></i></button>`;
      })}</div>
    </div>`;
  }

  protected render(): TemplateResult | typeof nothing {
    const h = this._hass;
    if (!h || !this.config) return nothing;
    const sp = this.selected;
    const s = h.states[sp.player];
    const run = this._run();
    const step = run ? WAKING.indexOf(run.state) : -1;
    const media = !!s && (s.state === 'playing' || s.state === 'paused');
    let pose: Pose;
    let body: TemplateResult;
    let below: TemplateResult | typeof nothing = nothing;
    if (step >= 0) {
      pose = 'wake';
      body = this.wakingText(h, sp, run!);
      below = html`<div class="bar blink" aria-hidden="true">${this.segments(4 * (step + 1))}</div>`;
    } else if (s && media) {
      // Music started another way wins over a failed run, which the sensor keeps until the next call.
      pose = s.state === 'playing' ? 'play' : 'wake';
      body = this.mediaText(h, sp, s, run);
      below = html`${this.song(s)}${this.controls(s)}`;
    } else if (run?.state === 'failed') {
      pose = 'failed';
      body = s ? this.idleText(h, sp) : this.missing(sp.player);
    } else {
      pose = 'sleep';
      body = s ? this.idleText(h, sp) : this.missing(sp.player);
    }
    const cover = textOrNull(s?.attributes.entity_picture);
    const on = step >= 0 || s?.state === 'playing';
    // The fanfare banner goes above the scene; the scroll shelf after the controls, before the note.
    return html`<div class="bard ${on ? 'on' : ''}">
      <div class="scene">${unsafeSVG(this.scene(pose, cover))}</div>
      ${body}
      ${below}
      ${this._note ? html`<p class="msg" role="status">${C.bardFailed}</p>` : nothing}
    </div>`;
  }
}

registerCard(TAG, CuestBardCard, { name: 'Cuest bard', description: 'A pixel bard on a tavern stage who plays your Music Assistant playlists.' });
