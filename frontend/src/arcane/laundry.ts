import { html, nothing, css, unsafeCSS, type TemplateResult } from 'lit';
import { localeOf } from '../lang';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import type { HassState, HomeAssistant } from '../hass-types';
import { ArcaneCard, ConfigError, callSafely, fireMoreInfo, isObject, registerCard, stubEntity, v } from './base';
import { ARCANE_COPY, fill } from './copy';
import { clockZone, domainOf, num } from './format';
import { ACTIVE, DEFAULT_PHASES, LAUNDRY_CSS, PHASES, laundrySprite, phaseOf, type Phase } from './laundry-sprite';
import { ARCANE, FONT_PIXEL } from './theme';

const C = ARCANE_COPY;
const A = ARCANE;
const u = unsafeCSS;
const TAG = 'cuest-laundry-card';
const SEGMENTS = 12;
const MINUTE = 60_000;

/** Colour of the phase name and the progress bar. */
const PHASE_COLOR: Record<Phase, string> = {
  weigh: '#F7D27A',
  wash: '#8FC8F2',
  spin: '#8FDCFF',
  dry: '#FFB27A',
  cool: '#BFE6FF',
  pause: '#A9A3BE',
  done: '#7FD17E',
  error: '#FF8A7A',
  off: '#A9A3BE',
};

interface LaundryConfig {
  entity: string;
  name?: string;
  finish?: string;
  total?: string;
  /** On while the laundry waits to be emptied: the card glows and shows the Emptied button. */
  waiting?: string;
  /** Dedupe key of the Cuest quest the Emptied button completes; `*` at the end matches a prefix. */
  quest_key?: string;
  phases: Record<string, Phase>;
}

interface Model {
  phase: Phase;
  name: string;
  label: string;
  meta: string | null;
  segments: number | null;
  waiting: boolean;
}

/** "38 min", "2 h 40 min", "1 h"; whole minutes rounded up, never below 1. */
export function leftText(minutes: number): string {
  const n = Math.max(1, Math.ceil(minutes));
  const h = Math.floor(n / 60);
  const m = n % 60;
  if (h === 0) return fill(C.laundryMin, { n });
  return m === 0 ? fill(C.laundryHours, { h }) : fill(C.laundryHoursMin, { h, m });
}

/** Filled segments of the 12-segment bar, or null when there is no bar to show. */
export function progressSegments(remainingMin: number | null, totalMin: number | null): number | null {
  if (remainingMin === null || totalMin === null || !Number.isFinite(remainingMin) || !Number.isFinite(totalMin) || totalMin <= 0) return null;
  return Math.round(SEGMENTS * Math.min(1, Math.max(0, 1 - remainingMin / totalMin)));
}

/** "11:31" in Home Assistant's zone and language; the browser's zone when that one is unknown. */
function hhmm(t: number, h: HomeAssistant): string {
  const opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  const lang = localeOf(h);
  try {
    return new Intl.DateTimeFormat(lang, { ...opts, timeZone: clockZone(h.locale, h.config) }).format(t);
  } catch {
    return new Intl.DateTimeFormat(lang, opts).format(t);
  }
}

/** Whole minutes from `from` to `at`, counted on the clock's minutes so "left" agrees with the shown time; at least 1. */
const minutesBetween = (from: number, at: number): number => Math.max(1, Math.floor(at / MINUTE) - Math.floor(from / MINUTE));

/** Minutes per unit of a duration sensor; no unit (or an unknown one) is minutes. */
const UNIT_MINUTES: Record<string, number> = { s: 1 / 60, min: 1, h: 60, d: 1440 };

/** A duration sensor's value in minutes, else null. */
function minutesOf(s: HassState | undefined): number | null {
  const n = num(s?.state);
  const unit = s?.attributes.unit_of_measurement;
  return n === null ? null : n * (typeof unit === 'string' && Object.prototype.hasOwnProperty.call(UNIT_MINUTES, unit) ? UNIT_MINUTES[unit] : 1);
}

/** A finite time from a timestamp string, else null. */
const timeOf = (x: string | undefined): number | null => {
  const t = Date.parse(x ?? '');
  return Number.isFinite(t) ? t : null;
};

/** Separator between the clauses of the laundry copy ("done at 11:31 · 38 min left"). */
const SEP = ' · ';

/** Each clause in a span that does not wrap: a narrow card breaks the line after a "·", never inside a time. */
const clauses = (meta: string): TemplateResult[] =>
  meta.split(SEP).map((part, i) => html`${i ? SEP : ''}<span class="nw">${part}</span>`);

function readPhases(x: unknown): Record<string, Phase> {
  if (x === undefined || x === null) return {};
  if (!isObject(x)) throw new ConfigError(`${TAG}: "phases" must be a map of state to phase`);
  const out: Record<string, Phase> = {};
  for (const [state, p] of Object.entries(x)) {
    if (!(PHASES as readonly unknown[]).includes(p)) throw new ConfigError(`${TAG}: "phases" "${state}" must be one of ${PHASES.join(', ')}`);
    out[state] = p as Phase;
  }
  return out;
}

export class CuestLaundryCard extends ArcaneCard<LaundryConfig> {
  readonly tag = TAG;

  static styles = [
    ...ArcaneCard.styles,
    css`
      :host{display:block;container:laundry/inline-size}
      .laundry{display:flex;gap:10px 14px;align-items:center;box-sizing:border-box;background:${u(A.panel)};border:2px solid ${u(A.panelBorder)};border-radius:14px;padding:12px 16px 12px 10px;color:${u(A.text)};flex-wrap:wrap}
      .main{display:flex;gap:14px;align-items:center;flex:999 1 250px;min-width:0;border-radius:10px;cursor:pointer;-webkit-tap-highlight-color:transparent}
      .main:focus-visible{outline:2px solid ${u(A.goldText)};outline-offset:2px}
      .laundry.active{border-color:${u(A.gold)}}
      .empty{flex:1 0 auto;min-height:44px;padding:0 14px;border:2px solid ${u(A.parchmentBorder)};border-radius:8px;background:${u(A.parchment)};color:${u(A.ink)};box-shadow:0 2px 0 ${u(A.parchmentShadow)};font:700 14px/1 ${u(FONT_PIXEL)};cursor:pointer;touch-action:manipulation}
      .empty:active{transform:translateY(2px);box-shadow:none}
      .empty:focus-visible{outline:2px solid ${u(A.goldText)};outline-offset:2px}
      .empty[aria-disabled='true']{opacity:.5;cursor:progress}
      @container laundry (max-width: 300px){.laundry,.main{flex-direction:column;align-items:flex-start}.laundry{align-items:stretch}.main{flex:none}}
      .laundry.well{border-color:${u(A.wellDoneBorder)};background:${u(A.wellDoneBg)}}
      .laundry.error{border-color:${u(A.staminaLow)}}
      .laundry.waiting{border-color:${u(A.gold)};animation:glow 3s ease-in-out infinite}
      @media (prefers-reduced-motion: reduce){.laundry.waiting{animation:none}}
      .note{flex-basis:100%;margin:0;font-size:12px;color:${u(A.soft)}}
      .machine{flex:none;width:102px;height:102px;overflow:visible}
      .txt{display:flex;flex-direction:column;gap:4px;flex:1;min-width:0}
      .name{font-weight:700;font-size:15px;overflow-wrap:anywhere}
      .phase{font:700 20px/1.1 ${u(FONT_PIXEL)};overflow-wrap:anywhere;hyphens:auto}
      .meta{font-size:13px;color:${u(A.muted)}}
      .nw{white-space:nowrap}
      .well .name,.well .meta{color:${u(A.wellDoneText)}}
      .bar{display:flex;gap:2px;margin-top:4px}
      .seg{flex:1;height:6px;background:${u(A.track)}}
      .seg.on{background:currentColor}
      ${u(LAUNDRY_CSS)}
    `,
  ];

  private _tick?: ReturnType<typeof setInterval>;
  /** The sprite string for the current phase; a new one restarts its animations, so it is built once per phase. */
  private _sprite?: { phase: Phase; svg: string };
  /** True while an Emptied call is on its way; further taps are ignored. */
  private _busy = false;
  /** True after an Emptied call failed, until the next tap. */
  private _note = false;

  static getStubConfig(h?: HomeAssistant): object {
    const washer = (id: string, s: HassState) => domainOf(id) === 'sensor' && Object.prototype.hasOwnProperty.call(DEFAULT_PHASES, s.state);
    return { entity: stubEntity(h, [washer], 'sensor.washer_status') };
  }

  protected validate(raw: Record<string, unknown>): LaundryConfig {
    const cfg: LaundryConfig = { entity: v.entity(raw, 'entity', TAG, undefined, true) as string, phases: readPhases(raw.phases) };
    const name = v.str(raw, 'name', TAG);
    if (name) cfg.name = name;
    const finish = v.entity(raw, 'finish', TAG);
    if (finish) cfg.finish = finish;
    const total = v.entity(raw, 'total', TAG);
    if (total) cfg.total = total;
    const waiting = v.entity(raw, 'waiting', TAG);
    if (waiting) cfg.waiting = waiting;
    const key = v.str(raw, 'quest_key', TAG);
    if (key) cfg.quest_key = key;
    return cfg;
  }

  protected signature(h: HomeAssistant): string {
    const c = this.config;
    const s = h.states[c.entity];
    const other = (id?: string) => (id ? [h.states[id]?.state ?? null, h.states[id]?.last_changed ?? null, h.states[id]?.attributes.unit_of_measurement ?? null] : null);
    // The formatted state is part of it: HA loads its state translations after the first render.
    const label = s ? h.formatEntityState?.(s) ?? null : null;
    return JSON.stringify([s?.state ?? null, label, s?.last_changed ?? null, s?.attributes.friendly_name ?? null, other(c.finish), other(c.total), c.waiting ? h.states[c.waiting]?.state ?? null : null, localeOf(h), Math.floor(Date.now() / MINUTE)]);
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.stopTick();
    this._tick = setInterval(() => this.requestUpdate(), MINUTE);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopTick();
  }

  private stopTick(): void {
    if (this._tick !== undefined) clearInterval(this._tick);
    this._tick = undefined;
  }

  /**
   * While paused the machine stops updating its finish time, so time left is frozen at the pause: counted from the
   * later of the phase's and the finish sensor's last change, not from now.
   */
  private pausedAt(s: HassState, fin: HassState | undefined): number {
    const t = [timeOf(s.last_changed), timeOf(fin?.last_changed)].filter((x): x is number => x !== null);
    return t.length ? Math.max(...t) : Date.now();
  }

  private model(h: HomeAssistant, s: HassState): Model {
    const c = this.config;
    const phase = phaseOf(s.state, c.phases);
    const friendly = s.attributes.friendly_name;
    const name = c.name ?? (typeof friendly === 'string' && friendly ? friendly : c.entity.slice(c.entity.indexOf('.') + 1));
    const label = h.formatEntityState?.(s) ?? s.state;
    const fin = c.finish ? h.states[c.finish] : undefined;
    const at = timeOf(fin?.state);
    const now = Date.now();
    const ahead = at !== null && at >= now ? at : null;
    let meta: string | null = null;
    let left: number | null = null;
    if (phase === 'done') {
      const t = timeOf(s.last_changed);
      if (t !== null) meta = fill(C.laundryFinished, { time: hhmm(t, h) });
    } else if (phase === 'error') meta = C.laundryError;
    else if (phase === 'pause') {
      if (s.state === 'reserved') {
        if (ahead !== null) meta = fill(C.laundryReserved, { time: hhmm(ahead, h) });
      } else {
        const since = this.pausedAt(s, fin);
        if (at !== null && at >= since) {
          left = minutesBetween(since, at);
          meta = fill(C.laundryPaused, { left: leftText(left) });
        }
      }
    } else if (ACTIVE.has(phase)) {
      if (ahead !== null) {
        left = minutesBetween(now, ahead);
        meta = fill(C.laundryDoneAt, { time: hhmm(ahead, h), left: leftText(left) });
      } else if (phase === 'weigh') meta = C.laundryWorking;
    }
    const waiting = !!c.waiting && h.states[c.waiting]?.state === 'on';
    if (waiting && meta === null) meta = C.laundryWaiting;
    const total = c.total ? minutesOf(h.states[c.total]) : null;
    return { phase, name, label, meta, segments: progressSegments(left, total), waiting };
  }

  private sprite(phase: Phase): string {
    if (this._sprite?.phase !== phase) this._sprite = { phase, svg: laundrySprite(phase) };
    return this._sprite.svg;
  }

  private open(): void {
    fireMoreInfo(this, this.config.entity);
  }

  private key(e: KeyboardEvent): void {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    this.open();
  }

  /** Completes the laundry quest; Cuest credits whoever is signed in. The waiting sensor then turns off. */
  private emptied(): void {
    const h = this._hass;
    if (!h || this._busy) return;
    const key = this.config.quest_key ?? `laundry:${this.config.entity}:*`;
    this._busy = true;
    this._note = false;
    this.requestUpdate();
    void callSafely(() => h.callService('cuest', 'complete_quest', { dedupe_key: key })).then((ok) => {
      this._busy = false;
      this._note = !ok;
      this.requestUpdate();
    });
  }

  protected render(): TemplateResult | typeof nothing {
    const h = this._hass;
    if (!h || !this.config) return nothing;
    const s = h.states[this.config.entity];
    if (!s) return this.missing(this.config.entity);
    const m = this.model(h, s);
    const tone = ACTIVE.has(m.phase) ? 'active' : m.phase === 'done' ? 'well' : m.phase === 'error' ? 'error' : '';
    const color = PHASE_COLOR[m.phase];
    const filled = m.segments;
    return html`<div class="laundry ${tone}${m.waiting ? ' waiting' : ''}">
      <div class="main" role="button" tabindex="0" aria-label="${[m.name, m.label, m.meta].filter(Boolean).join(', ')}"
        @click=${() => this.open()} @keydown=${(e: KeyboardEvent) => this.key(e)}>
      ${unsafeHTML(this.sprite(m.phase))}
      <div class="txt">
        <span class="name">${m.name}</span>
        <span class="phase" style="color:${color}">${m.label}</span>
        ${m.meta ? html`<span class="meta">${clauses(m.meta)}</span>` : nothing}
        ${filled === null
          ? nothing
          : html`<span class="bar" style="color:${color}" aria-hidden="true">${Array.from({ length: SEGMENTS }, (_, i) => html`<i class=${i < filled ? 'seg on' : 'seg'}></i>`)}</span>`}
      </div>
      </div>
      ${m.waiting
        ? html`<button type="button" class="empty" aria-label="${C.laundryEmptiedAria}" aria-disabled="${this._busy ? 'true' : 'false'}" @click=${() => this.emptied()}>${C.laundryEmptied}</button>${this._note ? html`<p class="note" role="status">${C.laundryEmptiedFailed}</p>` : nothing}`
        : nothing}
    </div>`;
  }
}

registerCard(TAG, CuestLaundryCard, { name: 'Cuest laundry', description: 'A pixel washing machine that acts out its phase.' });
