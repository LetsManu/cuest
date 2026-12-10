import { html, nothing, svg, css, unsafeCSS, type TemplateResult } from 'lit';
import type { HassState, HomeAssistant } from '../hass-types';
import { ArcaneCard, ConfigError, callSafely, registerCard, stubEntity, v } from './base';
import { ARCANE_COPY, fill } from './copy';
import { fmtNumber, fmtTemp, num } from './format';
import { plausibleCelsius } from './house';
import { localeOf } from '../lang';
import { ARCANE, FONT_BODY } from './theme';

const C = ARCANE_COPY;
const A = ARCANE;
const u = unsafeCSS;
const TAG = 'cuest-rune-gauge';
const CIRCUMFERENCE = 277;
const DEBOUNCE_MS = 800;
const EXPIRY_MS = 8000;

export type RuneKind = 'fire' | 'water' | 'arcane';
const RUNES: readonly RuneKind[] = ['fire', 'water', 'arcane'];
const PRESET: Record<RuneKind, { arc: string; text: string; ring: string }> = {
  fire: { arc: A.ember, text: A.lantern, ring: A.rim },
  water: { arc: A.manaFrom, text: A.waterText, ring: A.waterRing },
  arcane: { arc: A.arcane, text: A.arcaneText, ring: A.rim },
};

interface RuneConfig {
  entity: string;
  /** input_number only: the thermostat whose reading and action are shown. */
  climate?: string;
  /** input_number only: a sensor (or climate) for the room reading; wins over `climate`. */
  current?: string;
  rune?: RuneKind;
  name?: string;
  min?: number;
  max?: number;
  controls: boolean;
  /** Windows (or doors) of the room: a line under the label says when one is open. */
  windows?: string[];
  window_text?: string;
  window_closed_text?: string;
}

export interface RuneView {
  rune: RuneKind;
  p: number;
  centre: string;
  sub: string;
  label: string;
  /** Climate target the +/- buttons start from; null when there are no buttons. */
  adjust: { target: number; min: number; max: number; step: number } | null;
}

/** A climate `hvac_action` in the user's language; one the copy table does not know is shown as it comes. */
const actionText = (action: string): string => {
  const words: Readonly<Record<string, string>> = C.runeActions;
  return Object.prototype.hasOwnProperty.call(words, action) ? words[action] : action;
};
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const frac = (x: number | null, min: number, max: number): number => (x === null || !(max > min) ? 0 : clamp((x - min) / (max - min), 0, 1));
const unavailable = (s: HassState): boolean => s.state === 'unavailable' || s.state === 'unknown';
/** An impossible reading (a sensor's -327.7 error value) is not shown; same rule as the house scans. */
const honest = (x: number | null, unit: unknown): number | null => (x === null ? null : plausibleCelsius(x, unit) === null ? null : x);
const unitOf = (s: HassState): string => (typeof s.attributes.unit_of_measurement === 'string' ? s.attributes.unit_of_measurement : '');

function climateView(s: HassState, cfg: RuneConfig, target: number | null, lang: string): RuneView {
  const rune = cfg.rune ?? 'fire';
  const rn = C.runeNames[rune];
  const a = s.attributes;
  let min = num(a.min_temp) ?? 7;
  let max = num(a.max_temp) ?? 35;
  if (!(max > min)) [min, max] = [7, 35];
  const step = num(a.target_temp_step) || 0.5;
  const cur = honest(num(a.current_temperature), unitOf(s));
  const resting = fill(C.runeResting, { Rune: rn });
  if (unavailable(s)) return { rune, p: 0, centre: '—', sub: '', label: resting, adjust: null };
  if (s.state === 'off') return { rune, p: 0, centre: fmtTemp(cur, lang), sub: '', label: resting, adjust: null };
  const action = typeof a.hvac_action === 'string' && a.hvac_action ? a.hvac_action : 'idle';
  const title = fill(C.runeTitle, { Rune: rn, action: actionText(action) });
  const now = fill(C.runeNow, { v: fmtTemp(cur, lang) });
  const tgt = target ?? num(a.temperature);
  if (tgt === null) {
    const lo = num(a.target_temp_low);
    const hi = num(a.target_temp_high);
    if (lo !== null && hi !== null) {
      return { rune, p: frac(hi, min, max), centre: `${fmtNumber(lo, lang)}–${fmtTemp(hi, lang)}`, sub: now, label: title, adjust: null };
    }
    return { rune, p: 0, centre: '—', sub: now, label: title, adjust: null };
  }
  const p = frac(tgt, min, max);
  if (!cfg.controls) return { rune, p, centre: fmtTemp(cur, lang), sub: '', label: fill(C.runeTo, { Rune: rn, t: fmtTemp(tgt, lang) }), adjust: null };
  return { rune, p, centre: fmtTemp(tgt, lang), sub: now, label: title, adjust: { target: tgt, min, max, step } };
}

function sensorView(s: HassState, cfg: RuneConfig, lang: string): RuneView {
  const rune = cfg.rune ?? (s.attributes.device_class === 'humidity' ? 'water' : 'arcane');
  const rn = C.runeNames[rune];
  const fn = typeof s.attributes.friendly_name === 'string' ? s.attributes.friendly_name : '';
  const name = cfg.name ?? fn;
  const min = cfg.min ?? 0;
  const max = cfg.max ?? 100;
  const raw = num(s.state);
  const temp = s.attributes.device_class === 'temperature' || unitOf(s) === '°C' || unitOf(s) === '°F';
  const x = temp ? honest(raw, unitOf(s)) : raw;
  if (x === null) return { rune, p: 0, centre: '—', sub: '', label: fill(C.runeResting, { Rune: rn }), adjust: null };
  return { rune, p: frac(x, min, max), centre: `${fmtNumber(x, lang)}${unitOf(s)}`, sub: '', label: fill(C.runeTitle, { Rune: rn, action: name }).replace(/ · $/, ''), adjust: null };
}

/** Room readings for a target helper: the thermostat (action, reading) and an optional room sensor. */
export interface HelperContext {
  climate?: HassState;
  current?: HassState;
}

/**
 * A number helper that holds a room's target (kept on the thermostat by an
 * automation): shown like a thermostat, with the room's reading and action.
 */
function helperView(s: HassState, cfg: RuneConfig, target: number | null, ctx: HelperContext, lang: string): RuneView {
  const a = s.attributes;
  const c = ctx.climate;
  const cur = ctx.current;
  const curClimate = cfg.current?.startsWith('climate.') ?? false;
  const reading = cur ? (curClimate ? cur.attributes.current_temperature : cur.state) : c?.attributes.current_temperature;
  const unit = cur && !curClimate ? unitOf(cur) || '°C' : '°C';
  const action = !c ? 'idle' : c.state === 'off' ? 'off' : unavailable(c) ? 'resting' : c.attributes.hvac_action;
  const fake: HassState = {
    ...s,
    state: unavailable(s) ? s.state : 'heat',
    attributes: {
      temperature: num(s.state),
      min_temp: a.min,
      max_temp: a.max,
      target_temp_step: a.step,
      current_temperature: num(reading),
      unit_of_measurement: unit,
      hvac_action: action,
    },
  };
  return climateView(fake, cfg, target, lang);
}

export function runeView(s: HassState, entity: string, cfg: RuneConfig, target: number | null = null, ctx: HelperContext = {}, lang = 'en'): RuneView {
  if (entity.startsWith('input_number.')) return helperView(s, cfg, target, ctx, lang);
  return entity.startsWith('climate.') ? climateView(s, cfg, target, lang) : sensorView(s, cfg, lang);
}

const round4 = (n: number): number => Math.round(n * 10000) / 10000;

export class CuestRuneGauge extends ArcaneCard<RuneConfig> {
  readonly tag = TAG;

  static styles = [
    ...ArcaneCard.styles,
    css`
      .rune{display:flex;align-items:center;gap:12px}
      .rune.compact{flex-direction:column;justify-content:center;text-align:center;gap:4px}
      .panel.compact{padding:12px}
      .compact .label{font-size:13px;font-weight:400}
      .side{flex:1;display:flex;flex-direction:column;gap:8px;min-width:0}
      .label{font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}
      .btns{display:flex;gap:8px}
      .btn{width:48px;height:48px;min-width:48px;min-height:48px;border-radius:12px;border:2px solid ${u(A.panelBorder)};background:${u(A.bg)};font:700 20px ${u(FONT_BODY)};cursor:pointer;padding:0}
      .btn.cool{color:${u(A.manaFrom)}}
      .btn.warm{color:${u(A.emberText)};border-color:${u(A.rim)}}
      .win{font-size:12px;color:${u(A.muted)}}
      .win.open{color:${u(A.emberText)};font-weight:700}
      .gauge-sub{font-family:${u(FONT_BODY)};font-variant-numeric:tabular-nums}
    `,
  ];

  private _pending: number | null = null;
  private _base: number | null = null;
  private _lastSent: number | null = null;
  private _sent = new Set<number>();
  private _timer?: ReturnType<typeof setTimeout>;
  private _expiry?: ReturnType<typeof setTimeout>;

  static getStubConfig(h?: HomeAssistant): object {
    return {
      entity: stubEntity(h, [(id) => id.startsWith('climate.'), (id, s) => id.startsWith('sensor.') && num(s.state) !== null], 'climate.living_room'),
    };
  }

  protected validate(raw: Record<string, unknown>): RuneConfig {
    const entity = v.entity(raw, 'entity', TAG, ['climate', 'sensor', 'input_number'], true) as string;
    const cfg: RuneConfig = { entity, controls: v.bool(raw, 'controls', TAG, true) };
    const climate = v.entity(raw, 'climate', TAG, ['climate']);
    const current = v.entity(raw, 'current', TAG, ['sensor', 'climate']);
    if ((climate || current) && !entity.startsWith('input_number.')) {
      throw new ConfigError(`${TAG}: "climate" and "current" only go with an input_number entity`);
    }
    if (climate) cfg.climate = climate;
    if (current) cfg.current = current;
    if (raw.rune !== undefined && raw.rune !== null) cfg.rune = v.oneOf(raw, 'rune', TAG, RUNES, 'fire');
    const name = v.str(raw, 'name', TAG);
    if (name) cfg.name = name;
    if (raw.min !== undefined && raw.min !== null) cfg.min = v.num(raw, 'min', TAG, { def: 0 });
    if (raw.max !== undefined && raw.max !== null) cfg.max = v.num(raw, 'max', TAG, { def: 100 });
    if ((cfg.min ?? 0) >= (cfg.max ?? 100)) throw new ConfigError(`${TAG}: "min" must be below "max"`);
    const w = raw.windows;
    if (w !== undefined && w !== null && w !== '') {
      const list = typeof w === 'string' ? [w] : v.list(raw, 'windows', TAG);
      cfg.windows = list.map((x) => v.entity({ windows: x }, 'windows', TAG, ['binary_sensor'], true) as string);
      const open = v.str(raw, 'window_text', TAG);
      if (open) cfg.window_text = open;
      const closed = v.str(raw, 'window_closed_text', TAG);
      if (closed) cfg.window_closed_text = closed;
    }
    return cfg;
  }

  setConfig(raw: unknown): void {
    const prev = this.config?.entity;
    super.setConfig(raw);
    if (prev !== this.config.entity) this.cancel();
  }

  protected signature(h: HomeAssistant): string {
    const ids = [this.config.entity, this.config.climate, this.config.current, ...(this.config.windows ?? [])].filter((x): x is string => !!x);
    return JSON.stringify(ids.map((id) => { const s = h.states[id]; return s ? [s.state, s.attributes] : null; }));
  }

  private get helper(): boolean {
    return this.config.entity.startsWith('input_number.');
  }

  getCardSize(): number {
    return 3;
  }

  getGridOptions() {
    return this.config?.controls === false ? { columns: 6, rows: 'auto' as const } : { columns: 12, rows: 'auto' as const };
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    // A tap still inside the debounce goes out now rather than being lost (navigating away, a re-layout).
    if (this._timer !== undefined) {
      clearTimeout(this._timer);
      this.send();
    }
    this.cancel();
  }

  private cancel(): void {
    if (this._timer !== undefined) clearTimeout(this._timer);
    this._timer = undefined;
    if (this._expiry !== undefined) clearTimeout(this._expiry);
    this._expiry = undefined;
    this._pending = null;
    this._base = null;
    this._lastSent = null;
    this._sent.clear();
  }

  private tap(dir: 1 | -1, view: RuneView): void {
    const a = view.adjust;
    if (!a) return;
    const from = this._pending ?? a.target;
    if (this._pending === null) this._base = a.target;
    this._pending = clamp(round4(from + dir * a.step), a.min, a.max);
    if (this._timer !== undefined) clearTimeout(this._timer);
    if (this._expiry !== undefined) clearTimeout(this._expiry);
    this._expiry = undefined;
    this._timer = setTimeout(() => this.send(), DEBOUNCE_MS);
    this.requestUpdate();
  }

  private send(): void {
    this._timer = undefined;
    const target = this._pending;
    const h = this._hass;
    if (target === null || !h || target === (this._lastSent ?? this._base)) {
      if (this._lastSent === null) this.cancel();
      else this.armExpiry();
      this.requestUpdate();
      return;
    }
    this._lastSent = target;
    this._sent.add(target);
    this.armExpiry();
    const call = this.helper
      ? () => h.callService('input_number', 'set_value', { entity_id: this.config.entity, value: target })
      : () => h.callService('climate', 'set_temperature', { entity_id: this.config.entity, temperature: target });
    void callSafely(call).then((ok) => {
      if (ok) return;
      // Only the newest call may undo the pending value; an older failure must not wipe a newer tap.
      this._sent.delete(target);
      if (this._lastSent !== target) return;
      if (this._timer === undefined) {
        this.cancel();
        this.requestUpdate();
      } else {
        this._lastSent = this._base;
      }
    });
  }

  /** Without a hass echo the card goes back to the device's own target. */
  private armExpiry(): void {
    if (this._expiry !== undefined) clearTimeout(this._expiry);
    this._expiry = setTimeout(() => {
      this.cancel();
      this.requestUpdate();
    }, EXPIRY_MS);
  }

  /** The pending tap wins until the thermostat reports a different target than the one tapped from. */
  private shown(s: HassState): number | null {
    if (this._pending === null) return null;
    if (this._timer === undefined) {
      const echo = this.helper ? num(s.state) : num(s.attributes.temperature);
      // Keep the pending value while the device still reports the start or an older sent value.
      const stale = echo === this._base || (echo !== null && echo !== this._pending && this._sent.has(echo));
      if (!stale) {
        this.cancel();
        return null;
      }
    }
    return this._pending;
  }

  /** "Window open" while any listed window is open; unavailable ones count as unknown, not open. */
  private windowLine(h: HomeAssistant): TemplateResult | typeof nothing {
    const ws = this.config.windows;
    if (!ws?.length) return nothing;
    if (ws.some((id) => h.states[id]?.state === 'on')) return html`<span class="win open" role="status">${this.config.window_text ?? C.runeWindowOpen}</span>`;
    const closed = this.config.window_closed_text;
    return closed && ws.some((id) => h.states[id]?.state === 'off') ? html`<span class="win">${closed}</span>` : nothing;
  }

  protected render(): TemplateResult | typeof nothing {
    const h = this._hass;
    if (!h || !this.config) return nothing;
    const id = this.config.entity;
    const s = h.states[id];
    if (!s) return html`${this.missing(id)}`;
    const ctx: HelperContext = {};
    if (this.config.climate && h.states[this.config.climate]) ctx.climate = h.states[this.config.climate];
    if (this.config.current && h.states[this.config.current]) ctx.current = h.states[this.config.current];
    const view = runeView(s, id, this.config, this.shown(s), ctx, localeOf(h));
    const pr = PRESET[view.rune];
    const compact = !view.adjust && (this.config.controls === false || !(id.startsWith('climate.') || this.helper));
    const aria = fill(view.sub ? C.runeAriaSub : C.runeAria, { Rune: C.runeNames[view.rune], centre: view.centre, sub: view.sub });
    const dash = `${Number((CIRCUMFERENCE * view.p).toFixed(1))} ${CIRCUMFERENCE}`;
    const y = view.sub ? 58 : 66;
    return html`<div class="panel ${compact ? 'compact' : ''}"><div class="rune ${compact ? 'compact' : ''}">
      <svg width="110" height="110" viewBox="0 0 120 120" role="img" aria-label="${aria}">
        <circle class="spin" cx="60" cy="60" r="56" fill="none" stroke="${pr.ring}" stroke-width="2" stroke-dasharray="1 7"/>
        ${view.rune === 'arcane' ? svg`<polygon class="spinr" points="60,14 100,83 20,83" fill="none" stroke="${A.arcaneRing}" stroke-width="1.5"/>` : nothing}
        <circle cx="60" cy="60" r="44" fill="none" stroke="${A.track}" stroke-width="10"/>
        <circle data-arc cx="60" cy="60" r="44" fill="none" stroke="${pr.arc}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${dash}" transform="rotate(-90 60 60)"/>
        <text class="num" x="60" y="${y}" text-anchor="middle" font-size="22" fill="${pr.text}">${view.centre}</text>
        ${view.sub ? svg`<text class="gauge-sub" x="60" y="78" text-anchor="middle" font-size="11" fill="${A.muted}">${view.sub}</text>` : nothing}
      </svg>
      <div class="side">
        <span class="label">${view.label}</span>
        ${this.windowLine(h)}
        ${view.adjust
          ? html`<div class="btns">
              <button type="button" class="btn cool" aria-label="${C.runeCooler}" @click=${() => this.tap(-1, view)}>−</button>
              <button type="button" class="btn warm" aria-label="${C.runeWarmer}" @click=${() => this.tap(1, view)}>+</button>
            </div>`
          : nothing}
      </div>
    </div></div>`;
  }
}

registerCard(TAG, CuestRuneGauge, { name: 'Cuest rune gauge', description: 'A fire, water or arcane rune for a thermostat or sensor.' });
