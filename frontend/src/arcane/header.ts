import { css, html, nothing, svg, unsafeCSS, type TemplateResult } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import type { HomeAssistant } from '../hass-types';
import { ArcaneCard, ConfigError, isObject, navigate, registerCard, v } from './base';
import { ARCANE_COPY, fill } from './copy';
import { clockLine, clockZone, fmtTemp, num } from './format';
import { lightStats } from './house';
import { missingOrbEntity, orbColorText, orbValue, renderOrb, validateOrb, type OrbItem } from './orb';
import { alpineScene, DRIFT, VIEW, type Box, type Layout, type Scene } from './alpine';
import { mix, sunInfo, type SunInfo } from './sky';
import { ARCANE, FONT_BODY, FONT_PIXEL } from './theme';
import { doorMode, skyWeather, smokeOn, vacuumMode, weatherKind, type DoorMode, type VacuumMode } from './village';

const C = ARCANE_COPY;
const A = ARCANE;
const u = unsafeCSS;
const TAG = 'cuest-arcane-header';

interface HeaderConfig {
  /** Unset: the copy table's title and mood, read at render so they follow the user's language. */
  title?: string;
  mood?: string;
  outside?: string;
  inside?: string;
  heating?: string;
  door?: string;
  weather?: string;
  vacuum?: string;
  sun: string;
  variant: Variant;
  orbs: OrbItem[];
  link?: { name: string; path: string };
}

type Variant = 'phone' | 'wide' | 'title' | 'section';
const VARIANTS: readonly Variant[] = ['phone', 'wide', 'title', 'section'];
/** Page titles and section headings: no village, no clock, no entities. */
const isHeading = (v: Variant): boolean => v === 'title' || v === 'section';

/** Lit windows out of 5: none when no light is on, otherwise at least one. */
export const litWindows = (on: number, total: number): number => (on === 0 || total === 0 ? 0 : Math.max(1, Math.min(5, Math.round((5 * on) / total))));

// Shooting stars: one shared 90 s cycle with uneven offsets, so a streak crosses every 26-33 s in a different spot;
// each is visible ~1.5 % of the cycle (about 1.3 s).
const SHOOTS = [
  { left: '78%', top: '14px', dur: 90, delay: 0 },
  { left: '52%', top: '30px', dur: 90, delay: 26 },
  { left: '92%', top: '8px', dur: 90, delay: 59 },
];

/**
 * Sun values rounded to the steps the scene follows: 1° of elevation, 2 % of the day or the night. Nothing in the scene
 * changes beyond ±21°, and day progress only matters while the sun is drawn (above −5°), night progress only while
 * the moon is (below −3°), so the rest is left out and does not rebuild the scene.
 */
export const sunSteps = (s: SunInfo): (number | null)[] => [
  Math.round(Math.max(-21, Math.min(21, s.elevation))),
  s.elevation > -5 ? Math.round(s.dayProgress * 50) : null,
  s.elevation < -3 ? Math.round(s.nightProgress * 50) : null,
];

/** Shooting stars need a clear, dark sky: at least half the star opacity. */
const SHOOT_MIN_STARS = 0.5;

const drift = (name: string, l: Layout) => `@keyframes ${name}{from{transform:translateX(${DRIFT[l].from}px)}to{transform:translateX(${DRIFT[l].to}px)}}`;

export class CuestArcaneHeader extends ArcaneCard<HeaderConfig> {
  readonly tag = TAG;
  private _first?: ReturnType<typeof setTimeout>;
  private _tick?: ReturnType<typeof setInterval>;
  /** The last scene and its key, so the per-minute clock render reuses it. */
  private _scene?: { key: string; scene: Scene };

  static styles = [
    ...ArcaneCard.styles,
    css`
      :host{container-type:inline-size}
      .sky{position:relative;overflow:hidden;border-bottom:3px solid ${u(A.rim)};border-radius:var(--arc-radius)}
      .sky.phone{height:210px}
      .sky.wide{min-height:170px}
      .village{position:absolute;left:0;bottom:0;width:100%;height:100%;pointer-events:none}
      .textplate{display:inline-block;width:fit-content;background:rgba(12,14,32,.62);border-radius:6px;padding:2px 8px}
      .titles{display:flex;flex-direction:column;gap:4px}
      .phone .titles{position:absolute;left:16px;top:18px}
      h1{margin:0;font-family:${u(FONT_PIXEL)};font-weight:700;color:${u(A.goldText)};font-size:28px}
      .wide h1{font-size:34px;line-height:1}
      .status{font-size:13px;color:${u(A.headerText)}}
      .wide .status{font-size:14px;margin-top:4px}
      .status,.temps,.orbitem{text-shadow:0 1px 0 rgba(0,0,0,.55),0 0 3px rgba(0,0,0,.45)}
      .sky h1{text-shadow:2px 0 0 rgba(8,10,24,.9),-2px 0 0 rgba(8,10,24,.9),0 2px 0 rgba(8,10,24,.9),0 -2px 0 rgba(8,10,24,.9),2px 2px 0 rgba(8,10,24,.9),-2px 2px 0 rgba(8,10,24,.9),2px -2px 0 rgba(8,10,24,.9),-2px -2px 0 rgba(8,10,24,.9),0 3px 0 rgba(0,0,0,.55),0 0 4px rgba(0,0,0,.5)}
      /* The theme flickers every .win and sizes .star as a 3px HTML span; in the scene only lit windows flicker and a star is one unit. */
      .win{animation:none}
      .win.lit{animation:flicker 4s ease-in-out infinite}
      .star{width:1px;height:1px;animation:none}
      .tw{animation:twinkle 3.5s ease-in-out infinite}
      .cloud{animation:cloudp 90s steps(${u(String(DRIFT.phone.to - DRIFT.phone.from))}) infinite}
      .wide .cloud{animation-name:cloudw;animation-timing-function:steps(${u(String(DRIFT.wide.to - DRIFT.wide.from))})}
      ${u(drift('cloudp', 'phone'))}
      ${u(drift('cloudw', 'wide'))}
      /* Rain slants: each of the 16 steps moves a drop 1 unit right and 5 down. */
      .drop{animation:fall 1.1s steps(16) infinite}
      .flake{animation:drift 6s linear infinite}
      @keyframes fall{to{transform:translate(16px,80px)}}
      @keyframes drift{0%{transform:translate(0,0)}50%{transform:translate(3px,40px)}100%{transform:translate(-1px,80px)}}
      .flash{animation:flash 11s linear infinite}
      @keyframes flash{0%,90%,93%,100%{opacity:0}91%,94%{opacity:.35}}
      .heading.plate{border-radius:6px}
      .heading{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:44px}
      .heading.title{padding-top:12px}
      .heading.section{padding-top:4px;min-height:0}
      .heading .link{flex:none;min-height:44px;background:none;border:0;padding:0 2px;color:${u(A.goldText)};font:600 14px ${u(FONT_BODY)};text-decoration:underline;cursor:pointer}
      .heading .link:hover{color:${u(A.lantern)}}
      .temps{position:absolute;right:16px;bottom:44px;font-size:12px;color:${u(A.headerText)};text-align:right}
      /* Left-aligned over the chalet, which the scene anchors bottom-left; the top inset keeps the title above its roof. */
      .inner{max-width:1280px;margin:0;padding:12px 24px 22px;display:flex;flex-wrap:wrap;align-items:flex-start;gap:24px;position:relative}
      .inner .titles{flex:1 1 260px}
      /* When the orbs wrap under the title they keep to the right, off the chalet. */
      .orbrow{display:flex;gap:22px;flex-wrap:wrap;margin-left:auto}
      .orbitem{display:flex;align-items:center;gap:10px}
      .orbitem .val{font-family:${u(FONT_BODY)};font-weight:700;font-variant-numeric:tabular-nums;font-size:18px}
      .orbitem .what{font-size:12px;color:${u(A.headerMuted)}}
      @container (max-width:600px){
        .inner{padding:16px;gap:12px}
        .orbrow{display:grid;grid-template-columns:repeat(var(--orbs,3),minmax(0,1fr));gap:12px;width:100%}
        .orbitem{flex-direction:column;align-items:center;text-align:center;gap:4px}
        .orbitem svg.orb{width:56px;height:56px}
        .orbitem .val{font-size:16px}
      }
      .shoot{position:absolute;width:70px;height:2px;border-radius:2px;opacity:0;background:linear-gradient(90deg,${u(A.goldText)},transparent);animation:shoot linear infinite}
      @keyframes shoot{0%{opacity:0;transform:translate(0,0) rotate(-20deg)}0.4%{opacity:1}1.5%{opacity:0;transform:translate(-170px,62px) rotate(-20deg)}100%{opacity:0;transform:translate(-170px,62px) rotate(-20deg)}}
      .smoke{fill:#B9B3C9;transform-box:fill-box;transform-origin:center;opacity:0;animation:puff 4.5s ease-out infinite}
      @keyframes puff{0%{opacity:0;transform:translate(0,0) scale(.6)}15%{opacity:.5}100%{opacity:0;transform:translate(4px,-8px) scale(1.7)}}
      .door{transform-box:fill-box;transform-origin:0 50%;transition:transform .9s ease}
      .door.open{transform:scaleX(.3)}
      .doorlight{fill:${u(A.lantern)}}
      .door.long ~ .doorlight,.doorlight.long{fill:${u(A.ember)}}
      .spill{fill:${u(A.lantern)};opacity:.28}
      .spill.long{fill:${u(A.ember)}}
      .robot{transform-box:fill-box}
      .robot.roam{animation:roam 16s ease-in-out infinite alternate}
      .robot.return{animation:home 6s ease-out both}
      .robot.error .led{animation:pulse 1.2s ease-in-out infinite;fill:${u(A.ember)}}
      @keyframes roam{from{transform:translateX(0)}to{transform:translateX(var(--roam))}}
      @keyframes home{from{transform:translateX(calc(var(--roam) * .6))}to{transform:translateX(0)}}
      @media (prefers-reduced-motion: reduce){
        .win.lit{animation:none}
        .cloud,.wide .cloud{animation-play-state:paused}
        .tw{animation:none}
        .shoot,.smoke,.drop,.flake,.flash{animation:none;display:none}
        .robot,.robot.roam,.robot.return,.robot.error .led{animation:none}
        .door{animation:none;transition:none}
      }
    `,
  ];

  static getStubConfig(): object {
    return {};
  }

  protected validate(raw: Record<string, unknown>): HeaderConfig {
    const variant = v.oneOf(raw, 'variant', TAG, VARIANTS, 'phone');
    if (raw.orbs !== undefined && raw.orbs !== null && variant !== 'wide') {
      throw new ConfigError(`${TAG}: "orbs" works only with variant: wide`);
    }
    let link: HeaderConfig['link'];
    if (raw.link !== undefined && raw.link !== null) {
      if (!isHeading(variant)) throw new ConfigError(`${TAG}: "link" works only with variant: title or section`);
      if (!isObject(raw.link)) throw new ConfigError(`${TAG}: "link" must be an object with name and path`);
      link = { name: v.str(raw.link, 'name', `${TAG}: "link"`, true) as string, path: v.str(raw.link, 'path', `${TAG}: "link"`, true) as string };
    }
    if (isHeading(variant) && (raw.title === undefined || raw.title === null || raw.title === '')) {
      throw new ConfigError(`${TAG}: "title" is required for variant: ${variant}`);
    }
    return {
      ...(link ? { link } : {}),
      title: v.str(raw, 'title', TAG),
      mood: v.str(raw, 'mood', TAG),
      outside: v.entity(raw, 'outside', TAG),
      inside: v.entity(raw, 'inside', TAG),
      heating: v.entity(raw, 'heating', TAG),
      door: v.entity(raw, 'door', TAG),
      weather: v.entity(raw, 'weather', TAG),
      vacuum: v.entity(raw, 'vacuum', TAG),
      sun: v.entity(raw, 'sun', TAG) ?? 'sun.sun',
      variant,
      orbs: v.list(raw, 'orbs', TAG, 4).map((o) => validateOrb(o, TAG)),
    };
  }

  private temp(h: HomeAssistant, id: string | undefined, template: string): string | null {
    const s = id ? h.states[id] : undefined;
    if (!s) return null;
    const t = num(s.state) ?? num(s.attributes?.current_temperature);
    return t === null ? null : fill(template, { t: fmtTemp(t, h.locale?.language) });
  }

  protected signature(h: HomeAssistant): string {
    const c = this.config;
    if (isHeading(c.variant)) return 'heading';
    const lights = lightStats(h);
    return JSON.stringify([
      c.orbs.map((o) => [orbValue(h, o), missingOrbEntity(h, o)]),
      litWindows(lights.on, lights.total),
      c.outside ? h.states[c.outside]?.state : null,
      c.inside ? h.states[c.inside]?.state : null,
      c.weather ? h.states[c.weather]?.state : null,
      sunSteps(sunInfo(h, c.sun, Date.now())),
      ...(c.variant === 'phone' ? [smokeOn(h, c.heating), doorMode(h, c.door, Date.now()), vacuumMode(h, c.vacuum)] : []),
    ]);
  }

  getCardSize(): number {
    const variant = this.config?.variant;
    return variant === 'wide' ? 3 : variant && isHeading(variant) ? 1 : 4;
  }

  getGridOptions() {
    return { columns: 'full' as const, rows: 'auto' as const };
  }

  setConfig(raw: unknown): void {
    super.setConfig(raw);
    if (this.isConnected) this.startClock();
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.startClock();
  }

  private startClock(): void {
    this.stopClock();
    if (!this.config || isHeading(this.config.variant)) return;
    this._first = setTimeout(() => {
      this._first = undefined;
      this.requestUpdate();
      this._tick = setInterval(() => this.requestUpdate(), 60_000);
    }, 60_000 - (Date.now() % 60_000));
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopClock();
  }

  private stopClock(): void {
    if (this._first !== undefined) clearTimeout(this._first);
    if (this._tick !== undefined) clearInterval(this._tick);
    this._first = this._tick = undefined;
  }

  protected render(): TemplateResult | typeof nothing {
    const h = this._hass;
    if (!h || !this.config) return nothing;
    const variant = this.config.variant;
    if (isHeading(variant)) return this.heading(variant);
    return variant === 'wide' ? this.wide(h) : this.phone(h);
  }

  private heading(variant: Variant): TemplateResult {
    const c = this.config;
    const link = c.link;
    return html`<div class="plate heading ${variant}">
      ${variant === 'title' ? html`<h1>${c.title ?? C.header.title}</h1>` : html`<h2>${c.title ?? C.header.title}</h2>`}
      ${link ? html`<button type="button" class="link" @click=${() => navigate(link.path)}>${link.name}</button>` : nothing}
    </div>`;
  }

  private clock(h: HomeAssistant): string {
    return clockLine(new Date(), h.locale?.language, clockZone(h.locale, h.config));
  }

  /** The scene for the current sun, weather and lights, rebuilt only when its rounded inputs change. */
  private scene(h: HomeAssistant, layout: Layout): Scene {
    const c = this.config;
    const sun = sunInfo(h, c.sun, Date.now());
    const fall = weatherKind(h, c.weather);
    const l = lightStats(h);
    const lit = litWindows(l.on, l.total);
    const key = JSON.stringify([layout, ...sunSteps(sun), c.weather ? (h.states[c.weather]?.state ?? null) : null, fall, lit]);
    if (this._scene?.key !== key) {
      this._scene = { key, scene: alpineScene({ layout, sun, weather: skyWeather(h, c.weather), fall, lit, clock: Date.now() / 1000 }) };
    }
    return this._scene.scene;
  }

  /** The scene with its overlays, then shooting stars: the shared back of both layouts. */
  private backdrop(layout: Layout, scene: Scene, overlays: unknown = nothing) {
    const view = VIEW[layout];
    return html`<svg class="village" width="100%" height=${layout === 'phone' ? '210' : '100%'} viewBox=${view.box} preserveAspectRatio=${view.aspect}
        shape-rendering="crispEdges" aria-hidden="true" focusable="false">${unsafeSVG(scene.svg)}${overlays}</svg>
      ${scene.stars >= SHOOT_MIN_STARS ? SHOOTS.map((s) => html`<span class="shoot" style="left:${s.left};top:${s.top};animation-duration:${s.dur}s;animation-delay:${s.delay}s"></span>`) : nothing}`;
  }

  /** Front door of the chalet: the leaf swings open over a lit doorway; ember once it has been open long. */
  private door(mode: DoorMode, d: Box, fill: string) {
    const open = mode === 'open' || mode === 'long';
    const long = mode === 'long' ? ' long' : '';
    const foot = d.y + d.h;
    return svg`${open ? svg`<g class="spill${long}"><rect x="${d.x - 1}" y="${foot}" width="${d.w + 2}" height="2"/><rect x="${d.x - 2}" y="${foot + 2}" width="${d.w + 4}" height="2"/></g><rect class="doorlight${long}" x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}"/>` : nothing}
      <rect class="door${open ? ' open' : ''}${long}" x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}" fill="${fill}"/>`;
  }

  private robot(mode: VacuumMode, r: { x: number; y: number; span: number }) {
    if (mode === 'none') return nothing;
    return svg`<g class="robot ${mode}" style="--roam:${r.span}px"><rect x="${r.x}" y="${r.y}" width="5" height="2" fill="#8E96B8"/><rect x="${r.x + 1}" y="${r.y - 1}" width="3" height="1" fill="#B7BDD6"/><rect class="led" x="${r.x + 4}" y="${r.y}" width="1" height="1" fill="${A.waterText}"/></g>`;
  }

  private smoke(c: { x: number; y: number }) {
    return [0, 1.5, 3].map((d) => svg`<rect class="smoke" x="${c.x - 1}" y="${c.y - 2}" width="2" height="2" style="animation-delay:${d}s"/>`);
  }

  private phone(h: HomeAssistant): TemplateResult {
    const c = this.config;
    const scene = this.scene(h, 'phone');
    const a = scene.anchors;
    const out = this.temp(h, c.outside, C.header.outside);
    const inn = this.temp(h, c.inside, C.header.inside);
    const overlays = svg`${a.chimney && smokeOn(h, c.heating) ? this.smoke(a.chimney) : nothing}${a.door ? this.door(doorMode(h, c.door, Date.now()), a.door, scene.door) : nothing}${a.robot ? this.robot(vacuumMode(h, c.vacuum), a.robot) : nothing}`;
    return html`<div class="sky phone" style="background:${scene.top}">
      ${this.backdrop('phone', scene, overlays)}
      <div class="titles"><h1>${c.title ?? C.header.title}</h1><span class="status textplate">${this.clock(h)} · ${c.mood ?? C.header.mood}</span></div>
      ${out || inn ? html`<div class="temps textplate">${out ? html`<div>${out}</div>` : nothing}${inn ? html`<div>${inn}</div>` : nothing}</div>` : nothing}
    </div>`;
  }

  private wide(h: HomeAssistant): TemplateResult {
    const c = this.config;
    const scene = this.scene(h, 'wide');
    const out = this.temp(h, c.outside, C.header.outside);
    const inn = this.temp(h, c.inside, C.header.inside);
    const status = [this.clock(h), c.mood ?? C.header.mood, out, inn].filter(Boolean).join(' · ');
    return html`<div class="sky wide" style="background:${scene.top}">
      ${this.backdrop('wide', scene)}
      <div class="inner">
        <div class="titles"><h1>${c.title ?? C.header.title}</h1><div class="status textplate">${status}</div></div>
        ${c.orbs.length ? html`<div class="orbrow" style="--orbs:${c.orbs.length}">${c.orbs.map((o, i) => this.orbItem(h, o, i))}</div>` : nothing}
      </div>
    </div>`;
  }

  private orbItem(h: HomeAssistant, o: OrbItem, i: number): TemplateResult {
    const gone = missingOrbEntity(h, o);
    if (gone) return html`<div class="orbitem">${this.missing(gone)}</div>`;
    const val = orbValue(h, o);
    return html`<div class="orbitem">
      ${renderOrb(val, o.color, i, 72, { ring: false })}
      <div class="textplate"><div class="val num" style="color:${mix(orbColorText(o.color), '#ffffff', 0.4)}">${val.text}</div>
        <div class="what">${val.sublabel ? `${val.label} · ${val.sublabel}` : val.label}</div></div>
    </div>`;
  }
}

registerCard(TAG, CuestArcaneHeader, { name: 'Cuest header', description: 'Alpine village header that follows the sun and weather, with the clock, mood and optional orbs.' });
