import { css, html, nothing, svg, unsafeCSS, type TemplateResult } from 'lit';
import type { HomeAssistant } from '../hass-types';
import { ArcaneCard, ConfigError, isObject, navigate, registerCard, v } from './base';
import { ARCANE_COPY, fill } from './copy';
import { clockLine, clockZone, fmtTemp, num } from './format';
import { lightStats } from './house';
import { missingOrbEntity, orbColorText, orbValue, renderOrb, validateOrb, type OrbItem } from './orb';
import { ARCANE, FONT_BODY, FONT_PIXEL } from './theme';
import { doorMode, smokeOn, vacuumMode, weatherKind, type DoorMode, type VacuumMode, type WeatherKind } from './village';

const C = ARCANE_COPY;
const A = ARCANE;
const u = unsafeCSS;
const TAG = 'cuest-arcane-header';

interface HeaderConfig {
  title: string;
  mood: string;
  outside?: string;
  inside?: string;
  heating?: string;
  door?: string;
  weather?: string;
  vacuum?: string;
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

const STARS_PHONE = [
  { left: '30px', top: '20px', delay: 0 },
  { left: '96px', top: '46px', delay: 0.8 },
  { left: '170px', top: '18px', delay: 1.6 },
  { left: '250px', top: '40px', delay: 0.4 },
  { left: '330px', top: '24px', delay: 2.2 },
];
const STARS_WIDE = [
  { left: '6%', top: '18px', delay: 0 },
  { left: '22%', top: '40px', delay: 0.8 },
  { left: '48%', top: '16px', delay: 1.6 },
  { left: '66%', top: '34px', delay: 0.4 },
  { left: '88%', top: '22px', delay: 2.2 },
];

// Shooting stars: one shared 90 s cycle with uneven offsets, so a streak crosses every 26-33 s in a different spot;
// each is visible ~1.5 % of the cycle (about 1.3 s).
const SHOOTS = [
  { left: '78%', top: '14px', dur: 90, delay: 0 },
  { left: '52%', top: '30px', dur: 90, delay: 26 },
  { left: '92%', top: '8px', dur: 90, delay: 59 },
];

/** Deterministic particle layout: n items spread across the width with staggered delays. */
const particles = (n: number, cls: 'drop' | 'flake', dur: number): TemplateResult[] =>
  Array.from({ length: n }, (_, i) => {
    const left = (i * 37 + 11) % 100;
    const delay = ((i * 0.53) % dur).toFixed(2);
    const d = (dur * (0.85 + ((i * 7) % 5) * 0.08)).toFixed(2);
    return html`<span class="${cls}" style="left:${left}%;animation-duration:${d}s;animation-delay:-${delay}s"></span>`;
  });

// Lit ones fill from the first: the big house's left windows, the small house, the lamp post, then the big house's
// right window, so four lit match the mockup (its right window stays dark). y = 210 - bottom - height.
const WINDOWS = [
  { x: 42, y: 128, w: 16, h: 16, delay: 0 },
  { x: 68, y: 128, w: 16, h: 16, delay: 1 },
  { x: 172, y: 148, w: 12, h: 12, delay: 2 },
  { x: 245, y: 124, w: 16, h: 12, delay: 0 },
  { x: 94, y: 128, w: 16, h: 16, delay: 0 },
];

export class CuestArcaneHeader extends ArcaneCard<HeaderConfig> {
  readonly tag = TAG;
  private _first?: ReturnType<typeof setTimeout>;
  private _tick?: ReturnType<typeof setInterval>;

  static styles = [
    ...ArcaneCard.styles,
    css`
      :host{container-type:inline-size}
      .sky{position:relative;overflow:hidden;background:linear-gradient(${u(A.skyTop)},${u(A.skyBottom)});border-bottom:3px solid ${u(A.rim)};border-radius:var(--arc-radius)}
      .sky.phone{height:210px}
      .titles{display:flex;flex-direction:column;gap:4px}
      .phone .titles{position:absolute;left:16px;top:18px}
      h1{margin:0;font-family:${u(FONT_PIXEL)};font-weight:700;color:${u(A.goldText)};font-size:28px}
      .wide h1{font-size:34px}
      .status{font-size:13px;color:${u(A.soft)}}
      .wide .status{font-size:14px;margin-top:4px}
      .moon{position:absolute;right:40px;top:30px;width:34px;height:34px;border-radius:99px;background:#F3E6C0;box-shadow:0 0 24px #F3E6C0}
      .moon-cut{position:absolute;right:30px;top:26px;width:30px;height:30px;border-radius:99px;background:#1A1F3E}
      .village{position:absolute;left:0;bottom:0;width:100%;height:210px}
      .win.lit{animation:flicker 4s ease-in-out infinite}
      .halo{filter:blur(4px);opacity:.85}
      .heading.plate{border-radius:6px}
      .heading{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:44px}
      .heading.title{padding-top:12px}
      .heading.section{padding-top:4px;min-height:0}
      .heading .link{flex:none;min-height:44px;background:none;border:0;padding:0 2px;color:${u(A.goldText)};font:600 14px ${u(FONT_BODY)};text-decoration:underline;cursor:pointer}
      .heading .link:hover{color:${u(A.lantern)}}
      .temps{position:absolute;right:16px;bottom:44px;font-size:12px;color:${u(A.soft)};text-align:right}
      .inner{max-width:1280px;margin:0 auto;padding:22px 24px;display:flex;flex-wrap:wrap;align-items:center;gap:24px;position:relative}
      .inner .titles{flex:1 1 260px}
      .orbrow{display:flex;gap:22px;flex-wrap:wrap}
      .orbitem{display:flex;align-items:center;gap:10px}
      .orbitem .val{font-family:${u(FONT_BODY)};font-weight:700;font-variant-numeric:tabular-nums;font-size:18px}
      .orbitem .what{font-size:12px;color:${u(A.muted)}}
      @container (max-width:600px){
        .inner{padding:16px;gap:12px}
        .orbrow{display:grid;grid-template-columns:repeat(var(--orbs,3),minmax(0,1fr));gap:12px;width:100%}
        .orbitem{flex-direction:column;text-align:center;gap:4px}
        .orbitem svg.orb{width:56px;height:56px}
        .orbitem .val{font-size:16px}
      }
      .shoot{position:absolute;width:70px;height:2px;border-radius:2px;opacity:0;background:linear-gradient(90deg,${u(A.goldText)},transparent);animation:shoot linear infinite}
      @keyframes shoot{0%{opacity:0;transform:translate(0,0) rotate(-20deg)}0.4%{opacity:1}1.5%{opacity:0;transform:translate(-170px,62px) rotate(-20deg)}100%{opacity:0;transform:translate(-170px,62px) rotate(-20deg)}}
      .smoke{fill:#B9B3C9;transform-box:fill-box;transform-origin:center;opacity:0;animation:puff 4.5s ease-out infinite}
      @keyframes puff{0%{opacity:0;transform:translate(0,0) scale(.6)}15%{opacity:.5}100%{opacity:0;transform:translate(12px,-22px) scale(1.7)}}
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
      @keyframes roam{from{transform:translateX(0)}to{transform:translateX(200px)}}
      @keyframes home{from{transform:translateX(90px)}to{transform:translateX(0)}}
      .weather{position:absolute;inset:0;pointer-events:none;overflow:hidden}
      .drop{position:absolute;top:-16px;width:1px;height:10px;background:rgba(170,200,240,.65);animation:fall 1.1s linear infinite}
      .weather.heavy .drop{height:14px;background:rgba(170,200,240,.8)}
      .flake{position:absolute;top:-8px;width:3px;height:3px;border-radius:99px;background:#F4F6FF;opacity:.85;animation:drift 6s linear infinite}
      @keyframes fall{to{transform:translateY(260px)}}
      @keyframes drift{0%{transform:translate(0,0)}50%{transform:translate(8px,120px)}100%{transform:translate(-4px,250px)}}
      .flash{position:absolute;inset:0;background:#E8EEFF;opacity:0;pointer-events:none;animation:flash 11s linear infinite}
      @keyframes flash{0%,90%,93%,100%{opacity:0}91%,94%{opacity:.35}}
      @media (prefers-reduced-motion: reduce){
        .win.lit{animation:none}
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
      title: v.str(raw, 'title', TAG) ?? C.header.title,
      mood: v.str(raw, 'mood', TAG) ?? C.header.mood,
      outside: v.entity(raw, 'outside', TAG),
      inside: v.entity(raw, 'inside', TAG),
      heating: v.entity(raw, 'heating', TAG),
      door: v.entity(raw, 'door', TAG),
      weather: v.entity(raw, 'weather', TAG),
      vacuum: v.entity(raw, 'vacuum', TAG),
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
      weatherKind(h, c.weather),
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
      ${variant === 'title' ? html`<h1>${c.title}</h1>` : html`<h2>${c.title}</h2>`}
      ${link ? html`<button type="button" class="link" @click=${() => navigate(link.path)}>${link.name}</button>` : nothing}
    </div>`;
  }

  private clock(h: HomeAssistant): string {
    return clockLine(new Date(), h.locale?.language, clockZone(h.locale, h.config));
  }

  private stars(list: typeof STARS_PHONE): TemplateResult[] {
    return [
      ...list.map((s) => html`<span class="star" style="left:${s.left};top:${s.top};animation-delay:${s.delay}s"></span>`),
      ...SHOOTS.map((s) => html`<span class="shoot" style="left:${s.left};top:${s.top};animation-duration:${s.dur}s;animation-delay:${s.delay}s"></span>`),
    ];
  }

  private weather(kind: WeatherKind): TemplateResult | typeof nothing {
    if (kind === 'none') return nothing;
    const fall =
      kind === 'snow' ? particles(18, 'flake', 6)
      : kind === 'mix' ? [...particles(9, 'drop', 1.1), ...particles(9, 'flake', 6)]
      : kind === 'heavy' ? particles(28, 'drop', 0.8)
      : kind === 'flash' ? []
      : particles(16, 'drop', 1.1);
    return html`<div class="weather ${kind}" aria-hidden="true">${fall}${kind === 'storm' || kind === 'flash' ? html`<div class="flash"></div>` : nothing}</div>`;
  }

  /** Front door of the big house: the leaf swings open over a lit doorway; ember once it has been open long. */
  private door(mode: DoorMode) {
    const open = mode === 'open' || mode === 'long';
    const long = mode === 'long' ? ' long' : '';
    return svg`${open ? svg`<polygon class="spill${long}" points="64,176 82,176 96,188 50,188"/><rect class="doorlight${long}" x="64" y="150" width="18" height="26"/>` : nothing}
      <rect class="door${open ? ' open' : ''}${long}" x="64" y="150" width="18" height="26" fill="#2A2018"/>`;
  }

  private robot(mode: VacuumMode) {
    if (mode === 'none') return nothing;
    return svg`<g class="robot ${mode}"><rect x="86" y="168" width="16" height="7" rx="3.5" fill="#8E96B8"/><rect x="88" y="166" width="12" height="3" rx="1.5" fill="#B7BDD6"/><circle class="led" cx="99" cy="171" r="1.3" fill="${A.waterText}"/></g>`;
  }

  private phone(h: HomeAssistant): TemplateResult {
    const c = this.config;
    const l = lightStats(h);
    const lit = litWindows(l.on, l.total);
    const out = this.temp(h, c.outside, C.header.outside);
    const inn = this.temp(h, c.inside, C.header.inside);
    const smoke = smokeOn(h, c.heating);
    return html`<div class="sky phone">
      ${this.stars(STARS_PHONE)}
      ${this.weather(weatherKind(h, c.weather))}
      <span class="moon"></span><span class="moon-cut"></span>
      <div class="titles"><h1>${c.title}</h1><span class="status">${this.clock(h)} · ${c.mood}</span></div>
      <svg class="village" width="100%" height="210" viewBox="0 0 390 210" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
        <rect class="ground" x="-1200" y="176" width="2790" height="34" fill="${A.wellDoneBg}"/>
        <rect class="chimney" x="110" y="88" width="9" height="20" fill="#4E2C24"/>
        ${smoke ? [0, 1.5, 3].map((d) => svg`<circle class="smoke" cx="114.5" cy="85" r="3.5" style="animation-delay:${d}s"/>`) : nothing}
        <g class="house"><rect x="28" y="114" width="96" height="62" fill="#3B3226"/><polygon points="20,114 132,114 76,78" fill="#6B3A2E"/>${this.door(doorMode(h, c.door, Date.now()))}</g>
        <g class="house"><rect x="150" y="132" width="64" height="44" fill="#34302A"/><polygon points="144,132 220,132 182,106" fill="#5A3328"/></g>
        <rect x="250" y="136" width="6" height="40" fill="#3B3226"/>
        ${WINDOWS.slice(0, lit).map((w) => svg`<rect class="halo" x="${w.x - 3}" y="${w.y - 3}" width="${w.w + 6}" height="${w.h + 6}" fill="${A.goldText}"/>`)}
        ${WINDOWS.map((w, i) =>
          i < lit
            ? svg`<rect class="win lit" x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" fill="${A.goldText}" style="animation-delay:${w.delay}s"/>`
            : svg`<rect class="win" x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" fill="${A.windowDark}" style="animation:none"/>`,
        )}
        ${this.robot(vacuumMode(h, c.vacuum))}
      </svg>
      ${out || inn ? html`<div class="temps">${out ? html`<div>${out}</div>` : nothing}${inn ? html`<div>${inn}</div>` : nothing}</div>` : nothing}
    </div>`;
  }

  private wide(h: HomeAssistant): TemplateResult {
    const c = this.config;
    const out = this.temp(h, c.outside, C.header.outside);
    const inn = this.temp(h, c.inside, C.header.inside);
    const status = [this.clock(h), c.mood, out, inn].filter(Boolean).join(' · ');
    return html`<div class="sky wide">
      ${this.stars(STARS_WIDE)}
      ${this.weather(weatherKind(h, c.weather))}
      <div class="inner">
        <div class="titles"><h1>${c.title}</h1><div class="status">${status}</div></div>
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
      <div><div class="val num" style="color:${orbColorText(o.color)}">${val.text}</div>
        <div class="what">${val.sublabel ? `${val.label} · ${val.sublabel}` : val.label}</div></div>
    </div>`;
  }
}

registerCard(TAG, CuestArcaneHeader, { name: 'Cuest header', description: 'Night village header with the clock, mood and optional orbs.' });
