import { html, nothing, css, unsafeCSS, type TemplateResult } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import type { HassState, HomeAssistant } from '../hass-types';
import { ArcaneCard, ConfigError, fireMoreInfo, isObject, registerCard, stubEntity, v } from './base';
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
  phases: Record<string, Phase>;
}

interface Model {
  phase: Phase;
  name: string;
  label: string;
  meta: string | null;
  segments: number | null;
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
  const lang = h.locale?.language ?? 'en';
  try {
    return new Intl.DateTimeFormat(lang, { ...opts, timeZone: clockZone(h.locale, h.config) }).format(t);
  } catch {
    return new Intl.DateTimeFormat(lang, opts).format(t);
  }
}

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
      .laundry{display:flex;gap:14px;align-items:center;box-sizing:border-box;background:${u(A.panel)};border:2px solid ${u(A.panelBorder)};border-radius:14px;padding:12px 16px 12px 10px;color:${u(A.text)};cursor:pointer;-webkit-tap-highlight-color:transparent}
      .laundry:focus-visible{outline:2px solid ${u(A.goldText)};outline-offset:2px}
      .laundry.active{border-color:${u(A.gold)}}
      .laundry.well{border-color:${u(A.wellDoneBorder)};background:${u(A.wellDoneBg)}}
      .laundry.error{border-color:${u(A.staminaLow)}}
      .machine{flex:none;width:102px;height:102px;overflow:visible}
      .txt{display:flex;flex-direction:column;gap:4px;flex:1;min-width:0}
      .name{font-weight:700;font-size:15px;overflow-wrap:anywhere}
      .phase{font:700 20px/1.1 ${u(FONT_PIXEL)}}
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
    return cfg;
  }

  protected signature(h: HomeAssistant): string {
    const c = this.config;
    const s = h.states[c.entity];
    const other = (id?: string) => (id ? (h.states[id]?.state ?? null) : null);
    return JSON.stringify([s?.state ?? null, s?.last_changed ?? null, s?.attributes.friendly_name ?? null, other(c.finish), other(c.total), h.locale?.language ?? null, Math.floor(Date.now() / MINUTE)]);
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

  /** The finish time and whole minutes left (rounded up) when it is a valid timestamp that has not passed, else null. */
  private finish(h: HomeAssistant): { at: number; left: number } | null {
    const id = this.config.finish;
    const at = id ? Date.parse(h.states[id]?.state ?? '') : NaN;
    const now = Date.now();
    return Number.isFinite(at) && at >= now ? { at, left: Math.ceil((at - now) / MINUTE) } : null;
  }

  private model(h: HomeAssistant, s: HassState): Model {
    const c = this.config;
    const phase = phaseOf(s.state, c.phases);
    const friendly = s.attributes.friendly_name;
    const name = c.name ?? (typeof friendly === 'string' && friendly ? friendly : c.entity.slice(c.entity.indexOf('.') + 1));
    const label = h.formatEntityState?.(s) ?? s.state;
    const finish = this.finish(h);
    let meta: string | null = null;
    if (phase === 'done') {
      const t = Date.parse(s.last_changed);
      if (Number.isFinite(t)) meta = fill(C.laundryFinished, { time: hhmm(t, h) });
    } else if (phase === 'error') meta = C.laundryError;
    else if (phase === 'pause') {
      if (finish) meta = fill(C.laundryPaused, { left: leftText(finish.left) });
    } else if (ACTIVE.has(phase)) {
      if (finish) meta = fill(C.laundryDoneAt, { time: hhmm(finish.at, h), left: leftText(finish.left) });
      else if (phase === 'weigh') meta = C.laundryWorking;
    }
    const timed = ACTIVE.has(phase) || phase === 'pause';
    const total = c.total ? num(h.states[c.total]?.state) : null;
    return { phase, name, label, meta, segments: timed ? progressSegments(finish?.left ?? null, total) : null };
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

  protected render(): TemplateResult | typeof nothing {
    const h = this._hass;
    if (!h || !this.config) return nothing;
    const s = h.states[this.config.entity];
    if (!s) return this.missing(this.config.entity);
    const m = this.model(h, s);
    const tone = ACTIVE.has(m.phase) ? 'active' : m.phase === 'done' ? 'well' : m.phase === 'error' ? 'error' : '';
    const color = PHASE_COLOR[m.phase];
    const filled = m.segments;
    return html`<div class="laundry ${tone}" role="button" tabindex="0" aria-label="${[m.name, m.label, m.meta].filter(Boolean).join(', ')}"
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
    </div>`;
  }
}

registerCard(TAG, CuestLaundryCard, { name: 'Cuest laundry', description: 'A pixel washing machine that acts out its phase.' });
