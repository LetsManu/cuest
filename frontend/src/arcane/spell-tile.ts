import { html, nothing, css, unsafeCSS, type TemplateResult } from 'lit';
import type { HassState, HomeAssistant } from '../hass-types';
import { ArcaneCard, ConfigError, callSafely, fireMoreInfo, isObject, navigate, parseService, registerCard, stubEntity, v } from './base';
import { ARCANE_COPY } from './copy';
import { domainOf, num } from './format';
import { isLightGroup } from './house';
import { ICON_COLOR, TILE_ICONS, isTileIcon, tileIcon, type TileIcon } from './icons';
import { ARCANE, FONT_BODY } from './theme';

const C = ARCANE_COPY;
const A = ARCANE;
const u = unsafeCSS;
const TAG = 'cuest-spell-tile';
const HOLD_MS = 500;
/** How long a hold must last before a guarded action (unlock, hold_to_run) runs. */
const RUN_HOLD_MS = 1000;
const HINT_MS = 3000;
const MINUTE = 60_000;
/** A click this soon after a hold ended belongs to that hold (touch fires pointerleave before click). */
const CLICK_GRACE_MS = 400;
/** A helper set before this was never set by a ring (a new date-time helper starts at midnight or 1970). */
const NEVER_BEFORE = Date.UTC(2000, 0, 1);

export interface Ago {
  key: 'now' | 'min' | 'hour' | 'day' | 'day1';
  n?: number;
}

/** How long ago, in whole units: under a minute (or in the future) is now, then minutes, hours, days. */
export function agoParts(ms: number): Ago {
  const min = Math.floor(ms / MINUTE);
  if (min < 1) return { key: 'now' };
  if (min < 60) return { key: 'min', n: min };
  const hours = Math.floor(min / 60);
  if (hours < 24) return { key: 'hour', n: hours };
  const days = Math.floor(hours / 24);
  return days === 1 ? { key: 'day1' } : { key: 'day', n: days };
}

/** Epoch ms of a time entity (an input_datetime with date and time, or a timestamp sensor); null when it is none; NaN when unreadable. */
function timeOf(id: string | undefined, s: HassState | undefined): number | null {
  if (!id || !s) return null;
  const d = domainOf(id);
  if (d === 'input_datetime') {
    if (s.attributes.has_date !== true || s.attributes.has_time !== true) return null;
    const t = num(s.attributes.timestamp);
    return t === null ? NaN : t * 1000;
  }
  if (d === 'sensor' && s.attributes.device_class === 'timestamp') return Date.parse(s.state);
  return null;
}

type Variant = 'icon' | 'wide' | 'scene';
type Action = 'toggle' | 'call-service' | 'more-info' | 'navigate' | 'none';
const ACTIONS: readonly Action[] = ['toggle', 'call-service', 'more-info', 'navigate', 'none'];
type HoldAction = 'more-info' | 'navigate' | 'none';
const HOLD_ACTIONS: readonly HoldAction[] = ['more-info', 'navigate', 'none'];
const TOGGLE_DOMAINS = ['light', 'switch', 'input_boolean', 'fan'];
const ON_STATES = ['on', 'playing', 'cleaning'];

interface TapAction {
  action: Action;
  service?: string;
  data?: Record<string, unknown>;
  navigation_path?: string;
}

interface Hold {
  action: HoldAction;
  navigation_path?: string;
}

interface TileConfig {
  entity?: string;
  name?: string;
  icon?: string;
  variant: Variant;
  tone: 'gold' | 'green';
  state_text?: string;
  tap_action?: TapAction;
  hold_to_run?: boolean;
  hold_action?: Hold;
  spin?: Match;
  glow?: Match;
}

/** A state match on the tile's own entity or another one (spin / glow). */
interface Match {
  entity?: string;
  state: string[];
}

/** True while the match's entity (default: the tile's) exists and is in one of the listed states. */
export function matches(h: HomeAssistant, m: Match | undefined, fallback?: string): boolean {
  const id = m ? m.entity ?? fallback : undefined;
  const s = id ? h.states[id] : undefined;
  return !!m && !!s && m.state.includes(s.state);
}

const readMatch = (x: unknown, key: 'spin' | 'glow'): Match | undefined => {
  if (x === undefined || x === null) return undefined;
  if (!isObject(x)) throw new ConfigError(`${TAG}: "${key}" must be an object with state and an optional entity`);
  const where = `${TAG}: "${key}"`;
  const entity = v.entity(x, 'entity', where);
  const st = x.state;
  const state = typeof st === 'string' ? [st] : Array.isArray(st) && st.every((y) => typeof y === 'string') ? (st as string[]) : [];
  if (!state.length || state.some((y) => !y)) throw new ConfigError(`${TAG}: "${key}" needs a "state" (text or a list of text)`);
  return entity ? { entity, state } : { state };
};

const str = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');

type Effective = 'toggle' | 'turn_on' | 'press' | 'service' | 'lock' | 'more-info' | 'navigate' | 'none';
/** Lock states a tap may lock from; a locked lock unlocks only on a run-hold. */
const LOCKABLE = ['unlocked', 'open'];
const LOCK_WORDS = ['locked', 'unlocked', 'locking', 'unlocking', 'open', 'opening', 'jammed'] as const;
type LockWord = (typeof LOCK_WORDS)[number];

/** Reads `navigation_path`: an app path that starts with a single "/". */
const navPath = (o: Record<string, unknown>, where: string): string => {
  const p = v.str(o, 'navigation_path', where);
  if (!p || !p.startsWith('/') || p.startsWith('//')) throw new ConfigError(`${where}: "navigation_path" must be a path starting with /`);
  return p;
};

interface Parts {
  pre: string;
  n?: string;
  post: string;
}
const plain = (p: Parts): string => `${p.pre}${p.n ?? ''}${p.post}`;
/** Splits a copy template around its `{n}` so the number can sit in its own span. */
const withN = (template: string, n: number): Parts => {
  const [pre, post = ''] = template.split('{n}');
  return { pre, n: String(n), post };
};

export class CuestSpellTile extends ArcaneCard<TileConfig> {
  readonly tag = TAG;

  static styles = [
    ...ArcaneCard.styles,
    css`
      .tile{width:100%;box-sizing:border-box;min-height:56px;display:flex;align-items:center;justify-content:center;gap:6px;padding:8px 10px;border:2px solid ${u(A.panelBorder)};background:${u(A.panel)};color:${u(A.text)};border-radius:14px;font:600 12px ${u(FONT_BODY)};cursor:pointer;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:manipulation}
      .tile.icon{min-height:80px;flex-direction:column;text-align:center}
      .tile.wide{min-height:80px;flex-direction:row;justify-content:flex-start;gap:12px;padding:12px;text-align:left;font-weight:400}
      .tile.scene{min-height:56px;flex-direction:row;gap:8px;padding:0 8px;border-radius:12px;font-size:13px}
      .tile[aria-disabled="true"]{opacity:.6;cursor:default}
      .tile.lit{border-color:${u(A.gold)};color:${u(A.litText)}}
      .tile.lit.icon,.tile.lit.scene{background:${u(A.litIconBg)}}
      .tile.lit.wide{background:${u(A.litWideBg)}}
      .tile.green{border-color:${u(A.wellDoneBorder)};background:${u(A.wellDoneBg)};color:${u(A.wellDoneText)}}
      .tile.green.lit{animation:none;box-shadow:0 0 14px rgba(127,209,126,.4)}
      .text{display:flex;flex-direction:column;min-width:0;gap:2px}
      .name{display:block;font-size:12px;overflow-wrap:anywhere}
      .wide .name{font-size:15px;font-weight:700;color:${u(A.text)}}
      .scene .name{font-size:13px}
      .state{display:block;font-size:13px;font-weight:400;color:${u(A.muted)}}
      .lit .name,.lit .state{color:${u(A.litText)}}
      .green .name,.green .state{color:${u(A.wellDoneText)}}
      .glyph{flex:none;display:flex;align-items:center;justify-content:center}
      ha-icon.glyph{--mdc-icon-size:24px;width:24px;height:24px}
      .note{margin:6px 0 0;font-size:12px;color:${u(A.soft)}}
      .glyph.spinning{animation:spin 2.4s linear infinite}
      .tile.glowing{border-color:${u(A.gold)};animation:glow 3s ease-in-out infinite}
      .tile{position:relative;overflow:hidden}
      .tile::after{content:'';position:absolute;inset:auto 0 0 0;height:4px;background:${u(A.gold)};transform:scaleX(0);transform-origin:left;pointer-events:none}
      .tile.arming::after{transform:scaleX(1);transition:transform ${RUN_HOLD_MS}ms linear}
      @media (prefers-reduced-motion: reduce){.glyph.spinning,.tile.glowing{animation:none}.tile.arming::after{transition:none}}
    `,
  ];

  private _busy = false;
  private _note = false;
  private _held = false;
  private _heldUntil = 0;
  private _holdTimer?: ReturnType<typeof setTimeout>;
  private _arming = false;
  private _hint = false;
  private _hintTimer?: ReturnType<typeof setTimeout>;
  private _tick?: ReturnType<typeof setInterval>;

  static getStubConfig(h?: HomeAssistant): object {
    const domains = [...TOGGLE_DOMAINS, 'scene', 'script', 'button'];
    return { entity: stubEntity(h, domains.map((d) => (id: string) => domainOf(id) === d), 'light.living_room') };
  }

  protected validate(raw: Record<string, unknown>): TileConfig {
    const entity = v.entity(raw, 'entity', TAG);
    const cfg: TileConfig = {
      variant: v.oneOf(raw, 'variant', TAG, ['icon', 'wide', 'scene'] as const, 'icon'),
      tone: v.oneOf(raw, 'tone', TAG, ['gold', 'green'] as const, 'gold'),
    };
    if (entity) cfg.entity = entity;
    const name = v.str(raw, 'name', TAG);
    if (name) cfg.name = name;
    const icon = v.str(raw, 'icon', TAG);
    if (icon) {
      if (!isTileIcon(icon) && !/^mdi:[a-z0-9-]+$/.test(icon)) throw new ConfigError(`${TAG}: "icon" must be one of ${TILE_ICONS.join(', ')} or an mdi: name`);
      cfg.icon = icon;
    }
    const st = v.str(raw, 'state_text', TAG);
    if (st) cfg.state_text = st;
    if (v.bool(raw, 'hold_to_run', TAG, false)) cfg.hold_to_run = true;
    const spin = readMatch(raw.spin, 'spin');
    if (spin) cfg.spin = spin;
    const glow = readMatch(raw.glow, 'glow');
    if (glow) cfg.glow = glow;
    const ta = raw.tap_action;
    if (ta !== undefined && ta !== null) {
      if (!isObject(ta)) throw new ConfigError(`${TAG}: "tap_action" must be an object`);
      const where = `${TAG}: "tap_action"`;
      let action: Action;
      if (ta.action === undefined || ta.action === null || ta.action === '') {
        // Without an action a toggleable tile toggles; anything else must say what to do.
        if (ta.service !== undefined || !entity || !TOGGLE_DOMAINS.includes(domainOf(entity))) throw new ConfigError(`${where}: "action" is required`);
        action = 'toggle';
      } else {
        action = v.oneOf(ta, 'action', where, ACTIONS, 'none');
      }
      const tap: TapAction = { action };
      if (action === 'call-service') {
        const service = v.str(ta, 'service', `${TAG}: "tap_action"`, true) as string;
        parseService(service, TAG);
        tap.service = service;
        if (ta.data !== undefined && ta.data !== null) {
          if (!isObject(ta.data)) throw new ConfigError(`${TAG}: "tap_action" "data" must be an object`);
          tap.data = ta.data;
        }
      }
      if (action === 'navigate') tap.navigation_path = navPath(ta, where);
      cfg.tap_action = tap;
    }
    const ha = raw.hold_action;
    if (ha !== undefined && ha !== null) {
      const where = `${TAG}: "hold_action"`;
      if (!isObject(ha)) throw new ConfigError(`${where} must be an object`);
      const hold: Hold = { action: v.oneOf(ha, 'action', where, HOLD_ACTIONS, 'more-info') };
      if (hold.action === 'navigate') hold.navigation_path = navPath(ha, where);
      cfg.hold_action = hold;
    }
    if (!cfg.entity && cfg.tap_action?.action !== 'call-service' && cfg.tap_action?.action !== 'navigate') {
      throw new ConfigError(`${TAG}: needs an "entity" or a call-service or navigate "tap_action"`);
    }
    return cfg;
  }

  getCardSize(): number {
    return this.config?.variant === 'scene' ? 1 : 2;
  }

  getGridOptions() {
    const columns = { icon: 3, wide: 6, scene: 4 }[this.config?.variant ?? 'icon'];
    return { columns, rows: 'auto' as const };
  }

  protected signature(h: HomeAssistant): string {
    const c = this.config;
    const s = c.entity ? h.states[c.entity] : undefined;
    const motion = [matches(h, c.spin, c.entity), matches(h, c.glow, c.entity)];
    if (!s) return JSON.stringify([null, ...motion]);
    return JSON.stringify([s.state, s.attributes.brightness, s.attributes.timestamp, s.attributes.friendly_name, this.groupOn(h, s), ...motion]);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopHold();
    this.clearHint();
    this.stopTick();
  }

  private stopHold(): void {
    if (this._holdTimer !== undefined) clearTimeout(this._holdTimer);
    this._holdTimer = undefined;
    if (this._arming) {
      this._arming = false;
      this.requestUpdate();
    }
  }

  connectedCallback(): void {
    super.connectedCallback();
    // Back on screen (e.g. after a view switch): render, which restarts the minute ticker of a time tile.
    this.requestUpdate();
  }

  protected updated(changed: Map<PropertyKey, unknown>): void {
    super.updated(changed);
    // A time tile re-reads "how long ago" every minute while it is on screen.
    const id = this.config?.entity;
    const isTime = timeOf(id, id ? this._hass?.states[id] : undefined) !== null;
    if (isTime && this.isConnected && this._tick === undefined) this._tick = setInterval(() => this.requestUpdate(), MINUTE);
    else if (!isTime) this.stopTick();
  }

  private stopTick(): void {
    if (this._tick !== undefined) clearInterval(this._tick);
    this._tick = undefined;
  }

  private clearHint(): void {
    if (this._hintTimer !== undefined) clearTimeout(this._hintTimer);
    this._hintTimer = undefined;
    this._hint = false;
  }

  /** Shows the hold hint for a few seconds. */
  private showHint(): void {
    this.clearHint();
    this._hint = true;
    this._hintTimer = setTimeout(() => {
      this._hintTimer = undefined;
      this._hint = false;
      this.requestUpdate();
    }, HINT_MS);
    this.requestUpdate();
  }

  private lockState(): string | null {
    const id = this.config.entity;
    if (!id || domainOf(id) !== 'lock' || this.config.tap_action) return null;
    return this._hass?.states[id]?.state ?? null;
  }

  /** True when this tile's action runs only on a 1 s hold: hold_to_run, or unlocking a locked lock. */
  private runsOnHold(): boolean {
    return !!this.config.hold_to_run || this.lockState() === 'locked';
  }

  private groupMembers(h: HomeAssistant, s: HassState): string[] | null {
    const id = this.config.entity;
    if (!id || domainOf(id) !== 'light' || !isLightGroup(h, id)) return null;
    const m = s.attributes.entity_id;
    return Array.isArray(m) ? m.filter((x): x is string => typeof x === 'string') : null;
  }

  /** Members on; members hidden from this user fall back to the list length. */
  private groupOn(h: HomeAssistant, s: HassState): number | null {
    const m = this.groupMembers(h, s);
    if (!m || s.state !== 'on') return null;
    const known = m.filter((id) => h.states[id]);
    return known.length ? known.filter((id) => h.states[id].state === 'on').length : m.length;
  }

  private effective(): Effective {
    const cfg = this.config;
    const a = cfg.tap_action?.action;
    if (a === 'call-service') return 'service';
    if (a === 'toggle') return 'toggle';
    if (a === 'more-info') return 'more-info';
    if (a === 'navigate') return 'navigate';
    if (a === 'none') return 'none';
    const d = cfg.entity ? domainOf(cfg.entity) : '';
    if (d === 'lock') return 'lock';
    if (TOGGLE_DOMAINS.includes(d)) return 'toggle';
    if (d === 'scene' || d === 'script') return 'turn_on';
    if (d === 'button') return 'press';
    return 'more-info';
  }

  private tap(): void {
    if (this._held || Date.now() < this._heldUntil) {
      this._held = false;
      this._heldUntil = 0;
      return;
    }
    const h = this._hass;
    const cfg = this.config;
    if (!h || this._busy) return;
    if (this.runsOnHold()) {
      this.showHint();
      return;
    }
    this.run(h);
  }

  /** Runs the tile's action now. */
  private run(h: HomeAssistant): void {
    const cfg = this.config;
    if (this._busy) return;
    const id = cfg.entity;
    const eff = this.effective();
    let call: (() => Promise<unknown>) | null = null;
    if (eff === 'lock' && id) {
      const s = h.states[id]?.state;
      if (s === 'locked') call = () => h.callService('lock', 'unlock', { entity_id: id });
      else if (s !== undefined && LOCKABLE.includes(s)) call = () => h.callService('lock', 'lock', { entity_id: id });
      else {
        // Stuck, unavailable or unknown: show the details. A lock in motion: wait.
        if (s === 'jammed' || !LOCK_WORDS.includes(s as LockWord)) fireMoreInfo(this, id);
        return;
      }
    }
    if (eff === 'more-info') {
      if (id) fireMoreInfo(this, id);
      return;
    }
    if (eff === 'navigate') {
      if (cfg.tap_action?.navigation_path) navigate(cfg.tap_action.navigation_path);
      return;
    }
    if (eff === 'toggle' && id) {
      const d = domainOf(id);
      call = () => (TOGGLE_DOMAINS.includes(d) ? h.callService(d, 'toggle', { entity_id: id }) : h.callService('homeassistant', 'toggle', { entity_id: id }));
    } else if (eff === 'turn_on' && id) call = () => h.callService(domainOf(id), 'turn_on', { entity_id: id });
    else if (eff === 'press' && id) call = () => h.callService('button', 'press', { entity_id: id });
    else if (eff === 'service' && cfg.tap_action?.service) {
      const [d, s] = parseService(cfg.tap_action.service, TAG);
      const data = cfg.tap_action.data ? { ...cfg.tap_action.data } : {};
      call = () => h.callService(d, s, data);
    }
    if (!call) return;
    this.clearHint();
    this._busy = true;
    this._note = false;
    this.requestUpdate();
    void callSafely(call).then((ok) => {
      if (!ok) this._note = true;
      this._busy = false;
      this.requestUpdate();
    });
  }

  private down(): void {
    const id = this.config.entity;
    const hold = this.config.hold_action ?? { action: 'more-info' as const };
    this.stopHold();
    this._held = false;
    if (this.runsOnHold()) {
      if (this._busy) return;
      this._arming = true;
      this.requestUpdate();
      this._holdTimer = setTimeout(() => {
        this._holdTimer = undefined;
        this._arming = false;
        this._held = true;
        const h = this._hass;
        if (h && this.runsOnHold()) this.run(h);
        this.requestUpdate();
      }, RUN_HOLD_MS);
      return;
    }
    if (hold.action === 'none' || (hold.action === 'more-info' && !id)) return;
    this._holdTimer = setTimeout(() => {
      this._holdTimer = undefined;
      this._held = true;
      if (hold.action === 'navigate' && hold.navigation_path) navigate(hold.navigation_path);
      else if (id) fireMoreInfo(this, id);
    }, HOLD_MS);
  }

  private up(): void {
    this.stopHold();
  }

  private cancel(): void {
    this.stopHold();
    if (this._held) this._heldUntil = Date.now() + CLICK_GRACE_MS;
    this._held = false;
  }

  private stateParts(h: HomeAssistant, s: HassState): Parts | null {
    const cfg = this.config;
    if (cfg.state_text) return { pre: cfg.state_text, post: '' };
    if (!cfg.entity) return null;
    const d = domainOf(cfg.entity);
    if (d === 'scene' || d === 'button') return { pre: d === 'button' ? C.spellPress : C.spellRun, post: '' };
    const t = timeOf(cfg.entity, s);
    if (t !== null) {
      if (s.state === 'unknown' || t < NEVER_BEFORE) return { pre: C.spellAgo.never, post: '' };
      if (Number.isNaN(t)) return { pre: '—', post: '' };
      const a = agoParts(Date.now() - t);
      return a.n === undefined ? { pre: C.spellAgo[a.key], post: '' } : withN(C.spellAgo[a.key], a.n);
    }
    if (s.state === 'unavailable' || s.state === 'unknown') return { pre: '—', post: '' };
    if (d === 'lock' && LOCK_WORDS.includes(s.state as LockWord)) return { pre: C.spellLock[s.state as LockWord], post: '' };
    if (d === 'light') {
      if (s.state !== 'on') return { pre: s.state === 'off' ? C.spellOff : '—', post: '' };
      const n = this.groupOn(h, s);
      if (n !== null) return withN(C.spellGroupOn, n);
      const b = num(s.attributes.brightness);
      if (b === null) return { pre: C.spellOn, post: '' };
      return withN(C.spellBrightness, Math.round((Math.min(255, Math.max(0, b)) / 255) * 100));
    }
    if (s.state === 'on') return { pre: C.spellOn, post: '' };
    if (s.state === 'off') return { pre: C.spellOff, post: '' };
    const word = s.state.replace(/_/g, ' ');
    return { pre: word.charAt(0).toUpperCase() + word.slice(1), post: '' };
  }

  private hintText(): string {
    if (this.config.hold_to_run) return this.config.state_text ?? C.spellHoldHint;
    return C.spellUnlockHint;
  }

  private defaultIcon(): string {
    const d = this.config.entity ? domainOf(this.config.entity) : '';
    if (d === 'light') return 'bulb';
    if (d === 'media_player') return 'tv';
    if (d === 'binary_sensor' || d === 'alarm_control_panel') return 'shield';
    return 'spark';
  }

  private glyph(size: number, spinning: boolean): TemplateResult {
    const icon = this.config.icon ?? this.defaultIcon();
    const color = this.config.tone === 'green' ? A.greenIcon : undefined;
    const cls = spinning ? 'glyph spinning' : 'glyph';
    if (isTileIcon(icon)) return html`<span class="${cls}">${tileIcon(icon as TileIcon, size, color ?? ICON_COLOR[icon as TileIcon])}</span>`;
    return html`<ha-icon class="${cls}" icon="${icon}" aria-hidden="true" style="color:${color ?? A.goldText}"></ha-icon>`;
  }

  protected render(): TemplateResult | typeof nothing {
    const h = this._hass;
    if (!h || !this.config) return nothing;
    const cfg = this.config;
    const id = cfg.entity;
    const s = id ? h.states[id] : undefined;
    if (id && !s) return html`${this.missing(id)}`;
    const name = cfg.name ?? (s ? str(s.attributes.friendly_name) : '');
    const label = name || (id ? id.slice(id.indexOf('.') + 1) : cfg.tap_action?.service?.split('.')[1] ?? '');
    const lit = !!s && (id && domainOf(id) === 'lock' ? ['unlocked', 'unlocking', 'open', 'opening'].includes(s.state) : ON_STATES.includes(s.state));
    const parts = cfg.variant === 'wide' && (s || cfg.state_text) ? this.stateParts(h, s ?? ({ state: '', attributes: {}, last_changed: '' } as HassState)) : null;
    const pressed = id && this.effective() === 'toggle' ? (lit ? 'true' : 'false') : null;
    const aria = parts ? `${label}, ${plain(parts)}` : label;
    const size = cfg.variant === 'scene' ? 20 : 24;
    const glowing = matches(h, cfg.glow, id);
    const cls = ['tile', cfg.variant, lit ? 'lit' : '', cfg.tone === 'green' ? 'green' : '', glowing ? 'glowing' : '', this._arming ? 'arming' : ''].filter(Boolean).join(' ');
    return html`<button type="button" class="${cls}" aria-label="${aria}" aria-pressed="${pressed ?? nothing}" aria-disabled="${this._busy ? 'true' : nothing}"
        @click=${() => this.tap()} @pointerdown=${() => this.down()} @pointerup=${() => this.up()} @keydown=${() => (this._held = false)} @pointerleave=${() => this.cancel()} @pointercancel=${() => this.cancel()} @contextmenu=${(e: Event) => e.preventDefault()}>
        ${cfg.variant === 'icon' || cfg.icon ? this.glyph(size, matches(h, cfg.spin, id)) : nothing}
        <span class="text"><span class="name">${label}</span>${parts ? html`<span class="state">${parts.pre}${parts.n === undefined ? nothing : html`<span class="num">${parts.n}</span>`}${parts.post}</span>` : nothing}</span>
      </button>${this._note ? html`<p class="note" role="status">${C.spellFailed}</p>` : nothing}${this._hint ? html`<p class="note hint" role="status">${this.hintText()}</p>` : nothing}`;
  }
}

registerCard(TAG, CuestSpellTile, { name: 'Cuest spell tile', description: 'A gold-glowing tile that toggles or runs a service.' });
