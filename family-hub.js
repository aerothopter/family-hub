// Family Hub for Home Assistant: dashboard strategy + cards.
// Installed through HACS (Dashboard repo aerothopter/family-hub).
// Colors use Material Design 3 variables only (from Material You Theme), so a new seed color restyles everything.

const LANG = () => document.documentElement.lang || undefined;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const md = (name, fallback) => `var(--md-sys-color-${name}, var(${fallback}))`;
// Person colors: the seed's primary color rotated around the hue wheel (CSS relative color, Chrome 119+).
const HUES = [0, 120, 240, 60, 180, 300];
const personColor = i => `hsl(from ${md('primary', '--primary-color')} calc(h + ${HUES[i % HUES.length]}) s l)`;
const initials = n => String(n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const avatar = (p, size) => p.picture
  ? `<img class="av" style="width:${size}px;height:${size}px" src="${esc(p.picture)}" alt="">`
  : `<span class="av" style="width:${size}px;height:${size}px;background:${p.color};font-size:${size * 0.4}px">${esc(initials(p.name))}</span>`;
const WX_ICON = { 'clear-night': 'weather-night', cloudy: 'weather-cloudy', exceptional: 'alert-circle-outline', fog: 'weather-fog',
  hail: 'weather-hail', lightning: 'weather-lightning', 'lightning-rainy': 'weather-lightning-rainy', partlycloudy: 'weather-partly-cloudy',
  pouring: 'weather-pouring', rainy: 'weather-rainy', snowy: 'weather-snowy', 'snowy-rainy': 'weather-snowy-rainy', sunny: 'weather-sunny',
  windy: 'weather-windy', 'windy-variant': 'weather-windy-variant' };
const wxIcon = c => `mdi:${WX_ICON[c] || 'weather-cloudy'}`;
// Moon phase from the date alone (no Moon integration needed): days since a known new moon, modulo the synodic month.
const SYNODIC = 29.530588853, NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const MOON = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
function moonPhase(date) {
  const age = (((date - NEW_MOON) / 864e5) % SYNODIC + SYNODIC) % SYNODIC;
  const name = MOON[Math.round(age / SYNODIC * 8) % 8];
  const toFull = (SYNODIC / 2 - age + SYNODIC) % SYNODIC, toNew = SYNODIC - age;
  const frac = (1 - Math.cos(2 * Math.PI * age / SYNODIC)) / 2;
  return { name, frac, waxing: age < SYNODIC / 2, lit: Math.round(frac * 100),
           next: toFull < toNew ? ['Full moon', Math.round(toFull)] : ['New moon', Math.round(toNew)] };
}
// Drawn moon: a dark disc, then the lit part as a half circle on the lit side closed by an elliptical terminator arc
// whose width follows the exact fraction lit. Northern hemisphere: lit on the right while waxing, left while waning.
function moonSvg({ frac, waxing }, size) {
  const R = 44, c = 50, rx = Math.abs(1 - 2 * frac) * R;
  const side = waxing ? 1 : 0, term = (frac < 0.5) === waxing ? 0 : 1;
  const lit = frac < 0.005 ? '' : frac > 0.995 ? `<circle class="lit" cx="${c}" cy="${c}" r="${R}"/>`
    : `<path class="lit" d="M${c} ${c - R} A${R} ${R} 0 0 ${side} ${c} ${c + R} A${rx.toFixed(2)} ${R} 0 0 ${term} ${c} ${c - R}Z"/>`;
  return `<svg class="moonpic" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true"><circle class="dark" cx="${c}" cy="${c}" r="${R}"/>${lit}<circle class="ring" cx="${c}" cy="${c}" r="${R}"/></svg>`;
}
const navigate = path => {
  const base = location.pathname.split('/').slice(0, 2).join('/'); // "/family-hub"
  history.pushState(null, '', `${base}/${path}`);
  window.dispatchEvent(new CustomEvent('location-changed'));
};

const BASE_CSS = `
  /* One spacing and type scale for every card: 24 px card padding and gaps, 12 px between rows, 28/20 px corners. */
  :host { --ease: cubic-bezier(0.2, 0, 0, 1); --pad: 24px; --row-gap: 12px;
          --card-bg: ${md('surface-container-high', '--card-background-color')};
          --row-bg: ${md('surface-container-lowest', '--primary-background-color')};
          --muted: ${md('on-surface-variant', '--secondary-text-color')}; font-family: var(--md-ref-typeface-plain, var(--ha-font-family-body, inherit)); }
  .av { display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; object-fit: cover;
        box-sizing: border-box; color: ${md('on-primary', '--text-primary-color')}; flex: none; }
  button { font: inherit; color: inherit; border: none; background: none; cursor: pointer; -webkit-tap-highlight-color: transparent; }
`;

/* ---------------- Strategy: builds every view from person.* entities ---------------- */
class FamilyHubStrategy extends HTMLElement {
  static async generate(config, hass) {
    const has = e => e in hass.states;
    const kids = config.kids || [];
    const exclude = config.exclude || []; // e.g. the kiosk login's own person entry
    const all = Object.keys(hass.states).filter(e => e.startsWith('person.') && !exclude.includes(e));
    const ordered = [...all.filter(e => !kids.includes(e)).sort(), ...kids.filter(k => all.includes(k))];
    const people = ordered.map((id, i) => {
      const s = hass.states[id], slug = id.slice('person.'.length);
      return { id, slug, kid: kids.includes(id), name: s.attributes.friendly_name || slug,
               picture: s.attributes.entity_picture || null, color: (config.colors || {})[slug] || personColor(i) };
    });
    const weather = config.weather || Object.keys(hass.states).find(e => e.startsWith('weather.'));
    const cal = p => ({ entity: `calendar.${p.slug}`, name: p.name, color: p.color, picture: p.picture });
    const view = (path, title, layout, content) =>
      ({ path, title, type: 'panel', cards: [{ type: 'custom:family-hub-view', path, layout, people, weather, content }] });

    // Shared calendar: on the Overview, and on any person view that has no calendar.<person> of its own.
    const shared = has(config.family_calendar || 'calendar.family')
      ? { entity: config.family_calendar || 'calendar.family', name: 'Family', color: md('outline', '--divider-color') } : null;
    const famCals = people.filter(p => has(`calendar.${p.slug}`)).map(cal);
    if (shared) famCals.push(shared);
    const lists = [['To-do', 'todo.family_todo'], ['Groceries', 'todo.groceries']].filter(([, e]) => has(e));

    const home = [];
    if (famCals.length) home.push({ type: 'custom:family-calendar-card', calendars: famCals, default_view: 'day', views: ['day'], simple: true });
    const tabs = ls => ({ type: 'custom:family-hub-tabs', tabs: ls.map(([label, card]) => ({ label, card: typeof card === 'string' ? { type: 'todo-list', entity: card, hide_create: true } : card })) });
    if (lists.length) home.push(tabs(lists));
    const chores = p => ({ type: 'custom:family-chore-card', name: p.name, slug: p.slug, picture: p.picture, color: p.color });
    for (const p of people) if (p.kid) home.push(chores(p));

    const views = [view('home', 'Family', 'overview', home)];
    for (const p of people) {
      const c = [];
      const own = has(`calendar.${p.slug}`) ? cal(p) : shared;
      if (own) c.push({ type: 'custom:family-calendar-card', calendars: [own], default_view: 'week',
                        views: p.kid ? ['day', 'week'] : ['day', 'week', 'month'] });
      if (p.kid) c.push(chores(p));
      const mine = [['To-do', `todo.${p.slug}`], ['Groceries', 'todo.groceries']].filter(([, e]) => has(e));
      // Adults also get a tab per kid to skip chores for the day (no credit; it comes back next time it's due).
      if (!p.kid) mine.push(...people.filter(k => k.kid).map(k => [k.name, { ...chores(k), skip: true }]));
      if (!p.kid && mine.length) c.push(tabs(mine));
      // Hidden from HA's view tabs: with only Home visible, HA draws no tab bar. The photo bar navigates instead.
      views.push({ ...view(p.slug, p.name, 'person', c), visible: false });
    }
    // Phone page for adults (/family-hub/skip, via an HA app shortcut): nothing on the Hearth links to it.
    const kidsList = people.filter(p => p.kid);
    if (kidsList.length) views.push({ path: 'skip', title: 'Skip chores', type: 'panel', subview: true, // subview: HA shows no view tab bar on it
      cards: [{ type: 'custom:family-skip-page', kids: kidsList.map(k => ({ ...chores(k), skip: true })) }] });
    return { title: config.title || 'Family Hub', views };
  }
}

/* ---------------- View frame: top bar, content grid, photo bar ---------------- */
class FamilyHubView extends HTMLElement {
  setConfig(c) { this._c = c; }
  getCardSize() { return 20; }

  set hass(h) {
    this._hass = h;
    if (!this._built) this._build();
    (this._cards || []).forEach(el => { el.hass = h; });
    this._sun();
    this._renderWeather();
  }

  connectedCallback() {
    this._clock = setInterval(() => this._renderClock(), 10000);
    this._onTouch = () => this._armIdle();
    window.addEventListener('pointerdown', this._onTouch, true);
    this._armIdle();
  }
  disconnectedCallback() {
    clearInterval(this._clock); clearTimeout(this._idle);
    window.removeEventListener('pointerdown', this._onTouch, true);
    if (this._unsubForecast) { this._unsubForecast.then(u => u()).catch(() => {}); this._unsubForecast = null; }
    if (this.shadowRoot) this._closeWeather();
  }
  // Person views return to the Overview after 2 minutes without a touch.
  _armIdle() {
    clearTimeout(this._idle);
    if (this._c && this._c.path !== 'home') this._idle = setTimeout(() => navigate('home'), 120000);
  }
  // Light while the sun is up, dark after sunset. 'settheme' is HA's internal frontend event (undocumented).
  // Checked on every update, not just when the sun changes: HA can re-apply the saved theme choice later (after a
  // reconnect, or when its theme settings load after us), which used to leave the Hearth dark all day.
  _sun() {
    const s = this._hass.states['sun.sun']?.state;
    if (!s) return;
    const dark = s === 'below_horizon';
    if (this._hass.themes?.darkMode === dark || Date.now() - (this._sunAt || 0) < 30000) return; // at most every 30 s
    this._sunAt = Date.now();
    this.dispatchEvent(new CustomEvent('settheme', { detail: { dark }, bubbles: true, composed: true }));
  }

  async _build() {
    this._built = true;
    const c = this._c, root = this.attachShadow({ mode: 'open' });
    const me = c.layout === 'person' && c.people.find(x => x.slug === c.path);
    root.innerHTML = `<style>${BASE_CSS}
      .frame { display: grid; grid-template-rows: auto 1fr 168px; height: 100vh; box-sizing: border-box;
               background: ${md('surface', '--primary-background-color')}; color: ${md('on-surface', '--primary-text-color')}; }
      .top { display: flex; align-items: center; justify-content: space-between; padding: var(--pad) var(--pad) 0 calc(var(--pad) + 8px);
              box-sizing: border-box; min-height: calc(var(--pad) + 168px); } /* same height on every view, whatever sits in it */
      .time { font-size: 120px; font-weight: 400; line-height: 1; letter-spacing: -2px; white-space: nowrap; }
      .date { font-size: 32px; color: ${md('on-surface-variant', '--secondary-text-color')}; margin-top: 8px; }
      .wx { text-align: right; border-radius: 28px; padding: 20px 32px; background: var(--card-bg); }
      .wx:active { background: ${md('surface-container-highest', '--secondary-background-color')}; }
      .wx .t { font-size: 72px; line-height: 1; display: flex; align-items: center; justify-content: flex-end; gap: 12px; }
      .wx .t ha-icon { --mdc-icon-size: 72px; color: ${md('primary', '--primary-color')}; }
      .scrim { position: fixed; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center;
               background: color-mix(in srgb, ${md('scrim', '--primary-text-color')} 40%, transparent); }
      .scrim[hidden] { display: none; }
      .right { display: flex; align-items: center; gap: var(--pad); }
      .gear { flex: none; width: 88px; height: 88px; border-radius: 44px; display: flex; align-items: center; justify-content: center; background: var(--card-bg); }
      .gear ha-icon { --mdc-icon-size: 48px; color: var(--muted); }
      .sheet.small { width: 720px; }
      .sheet h2 { margin: 0 0 40px; font-size: 40px; font-weight: 500; }
      .actions { display: flex; gap: var(--row-gap); }
      .logout, .refresh { flex: 1; display: flex; align-items: center; justify-content: center; gap: 16px; min-height: 112px; border-radius: 56px;
                font-size: 32px; font-weight: 500; background: var(--row-bg); transition: background 200ms; }
      .logout ha-icon, .refresh ha-icon { --mdc-icon-size: 40px; }
      .logout.confirm { background: ${md('error', '--error-color')}; color: ${md('on-error', '--text-primary-color')}; }
      .sheet { position: relative; width: 960px; max-height: 1600px; overflow: auto; box-sizing: border-box; padding: 48px;
               border-radius: 28px; background: ${md('surface-container-high', '--card-background-color')}; animation: pop 300ms var(--ease); }
      @keyframes pop { from { opacity: 0; transform: scale(0.92); } }
      .close { position: absolute; top: 24px; right: 24px; width: 88px; height: 88px; border-radius: 44px; font-size: 48px;
               background: ${md('surface-container-highest', '--secondary-background-color')}; }
      .now { display: flex; align-items: center; gap: 24px; }
      .now ha-icon { --mdc-icon-size: 140px; color: ${md('primary', '--primary-color')}; }
      .now .big { font-size: 128px; line-height: 1; }
      .now .cond { font-size: 40px; }
      .moon { display: flex; align-items: center; gap: 24px; } .moon .cond { font-size: 32px; } .moon .facts { margin-top: 4px; }
      .moonpic .dark { fill: ${md('outline-variant', '--divider-color')}; } .moonpic .lit { fill: ${md('primary', '--primary-color')}; }
      .moonpic .ring { fill: none; stroke-width: 7; stroke: ${md('primary', '--primary-color')}; } /* outline like the MDI moon icons */
      .facts { font-size: 28px; color: ${md('on-surface-variant', '--secondary-text-color')}; margin-top: 8px; }
      .sheet h3 { font-size: 30px; font-weight: 500; margin: 40px 0 16px; color: ${md('primary', '--primary-color')}; }
      .hours { display: flex; gap: 16px; overflow-x: auto; padding-bottom: 8px; }
      .hour { flex: none; width: 112px; padding: 16px 0; border-radius: 20px; text-align: center; font-size: 26px;
              background: ${md('surface-container', '--secondary-background-color')}; }
      .hour ha-icon { --mdc-icon-size: 52px; margin: 8px 0; }
      .rain { font-size: 22px; color: ${md('tertiary', '--secondary-text-color')}; }
      .drow { display: grid; grid-template-columns: 180px 64px 1fr 90px 180px; align-items: center; gap: 16px; min-height: 96px;
              font-size: 30px; border-bottom: 1px solid ${md('outline-variant', '--divider-color')}; }
      .drow ha-icon { --mdc-icon-size: 56px; }
      .drow .c { color: ${md('on-surface-variant', '--secondary-text-color')}; }
      .drow .hl { text-align: right; }
      .wx .d { white-space: nowrap; font-size: 28px; color: ${md('on-surface-variant', '--secondary-text-color')}; margin-top: 8px; }
      .content { display: grid; gap: var(--pad); padding: var(--pad); min-height: 0; overflow: hidden; }
      /* Top row 58/42 (calendar, lists); bottom row two equal kids' cards: column 1 = columns 2 + 3 + gap. */
      .content.overview { grid-template: "a a b" 1fr "c d d" 1fr / calc((100% - var(--pad)) / 2) 1fr calc((100% - var(--pad)) * 0.42); }
      .content.overview > :nth-child(1) { grid-area: a; } .content.overview > :nth-child(2) { grid-area: b; }
      .content.overview > :nth-child(3) { grid-area: c; } .content.overview > :nth-child(4) { grid-area: d; }
      .content.person { grid-template-columns: 1fr; grid-auto-rows: minmax(0, 1fr); }
      .content > * { min-height: 0; overflow: auto; }
      .left { display: flex; align-items: center; gap: 28px; }
      .left .av + div .time { font-size: 88px; } /* room for the photo and gear beside 12:59 PM */
      .nav { display: flex; align-items: center; justify-content: space-around; padding: 0 var(--pad);
             background: ${md('surface-container', '--card-background-color')}; }
      .nav button { display: flex; flex-direction: column; align-items: center; gap: 8px; font-size: 24px; min-width: 140px; min-height: 140px; justify-content: center; border-radius: 28px; }
      .nav button.on { background: ${md('secondary-container', '--secondary-background-color')}; }
      .nav .home { width: 96px; height: 96px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
                   background: ${md('primary-container', '--secondary-background-color')}; }
      .nav .home ha-icon { --mdc-icon-size: 56px; }
    </style>
    <div class="frame">
      <div class="top"><div class="left">${me ? avatar(me, 120) : ''}<div><div class="time"></div><div class="date"></div></div></div><div class="right">${me && !me.kid ? '<button class="gear" aria-label="Settings"><ha-icon icon="mdi:cog"></ha-icon></button>' : ''}<button class="wx" aria-label="Weather forecast"><div class="t"><ha-icon></ha-icon><span></span></div><div class="d"></div></button></div></div>
      <div class="content ${esc(c.layout)}"></div>
      <div class="nav">
        <button data-go="home" class="${c.path === 'home' ? 'on' : ''}"><span class="home"><ha-icon icon="mdi:account-group"></ha-icon></span>Family</button>
        ${c.people.map(p => `<button data-go="${esc(p.slug)}" class="${c.path === p.slug ? 'on' : ''}">${avatar(p, 96)}${esc(p.name.split(' ')[0])}</button>`).join('')}
      </div>
      <div class="scrim" hidden><div class="sheet"></div></div>
      <div class="scrim settings" hidden><div class="sheet small"><button class="close" aria-label="Close">×</button>
        <h2>Settings</h2><div class="actions"><button class="refresh"><ha-icon icon="mdi:refresh"></ha-icon><span>Refresh</span></button>
        <button class="logout"><ha-icon icon="mdi:logout"></ha-icon><span>Log out</span></button></div></div></div>
    </div>`;
    root.querySelector('.wx').addEventListener('click', () => this._openWeather());
    // Adult views only. Logging out needs the Hub password to undo, so it takes a second tap within 5 s.
    const set = root.querySelector('.settings'), out = set.querySelector('.logout');
    const closeSet = () => { set.hidden = true; clearTimeout(this._outTimer); out.classList.remove('confirm'); out.lastChild.textContent = 'Log out'; };
    root.querySelector('.gear')?.addEventListener('click', () => { set.hidden = false; clearTimeout(this._setTimer); this._setTimer = setTimeout(closeSet, 60000); });
    set.addEventListener('click', e => { if (e.target === set || e.target.closest('.close')) closeSet(); });
    // Refresh: ask HA to re-poll the calendars now (Google otherwise polls every 15 min), then reload the page,
    // which also loads a new family-hub.js after a HACS update. update_entity is not admin-only, so the Hub user may call it.
    set.querySelector('.refresh').addEventListener('click', e => {
      e.currentTarget.lastChild.textContent = 'Refreshing…';
      const cals = Object.keys(this._hass.states).filter(id => id.startsWith('calendar.'));
      const ask = cals.length ? this._hass.callService('homeassistant', 'update_entity', { entity_id: cals }) : Promise.resolve();
      // Hard refresh: drop the service worker's Cache Storage so nothing stale is served; the login lives in localStorage and stays.
      // HACS gives family-hub.js a new ?hacstag= on every update, so the browser's HTTP cache can't serve the old file either.
      const clear = window.caches ? caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))).catch(() => {}) : Promise.resolve();
      Promise.race([Promise.all([ask.catch(() => {}), clear]), new Promise(ok => setTimeout(ok, 10000))]).then(() => location.reload());
    });
    out.addEventListener('click', () => {
      if (!out.classList.contains('confirm')) {
        out.classList.add('confirm'); out.lastChild.textContent = 'Confirm log out';
        this._outTimer = setTimeout(() => { out.classList.remove('confirm'); out.lastChild.textContent = 'Log out'; }, 5000);
        return;
      }
      this.dispatchEvent(new CustomEvent('hass-logout', { bubbles: true, composed: true })); // HA's own logout, as in the profile page
    });
    root.querySelector('.scrim').addEventListener('click', e => {
      if (e.target.classList.contains('scrim') || e.target.closest('.close')) this._closeWeather();
    });
    root.querySelector('.nav').addEventListener('click', e => { const b = e.target.closest('button[data-go]'); if (b) navigate(b.dataset.go); });
    this._renderClock();

    const content = root.querySelector('.content');
    const helpers = await window.loadCardHelpers();
    this._cards = c.content.map(cfg => { const el = helpers.createCardElement(cfg); el.hass = this._hass; return el; });
    content.append(...this._cards);
    this._renderWeather();
  }

  _renderClock() {
    if (!this.shadowRoot) return;
    const now = new Date();
    this.shadowRoot.querySelector('.time').textContent = now.toLocaleTimeString(LANG(), { hour: 'numeric', minute: '2-digit' });
    this.shadowRoot.querySelector('.date').textContent = now.toLocaleDateString(LANG(), { weekday: 'long', month: 'long', day: 'numeric' });
  }

  _renderWeather() {
    const h = this._hass, id = this._c?.weather, s = id && h?.states[id];
    if (!s || !this.shadowRoot) return;
    if (!this._unsubForecast && h.connection) {
      this._unsubForecast = h.connection.subscribeMessage(m => { this._daily = m.forecast || []; this._fc = this._daily[0]; this._renderWeather(); },
        { type: 'weather/subscribe_forecast', forecast_type: 'daily', entity_id: id });
      this._unsubForecast.catch(err => console.warn('family-hub forecast', err));
    }
    const u = s.attributes.temperature_unit || '°';
    const cond = h.formatEntityState ? h.formatEntityState(s) : s.state;
    this.shadowRoot.querySelector('.wx .t ha-icon').setAttribute('icon', wxIcon(s.state));
    this.shadowRoot.querySelector('.wx .t span').textContent = `${Math.round(s.attributes.temperature)}${u}`;
    this.shadowRoot.querySelector('.wx .d').textContent = this._fc
      ? `${cond} · ${Math.round(this._fc.temperature)}° / ${Math.round(this._fc.templow)}°` : cond;
    if (!this.shadowRoot.querySelector('.scrim').hidden) this._renderSheet();
  }

  // Full forecast: a large centered sheet sized for the 27" screen. Closes on the X, a tap outside, or after 60 s.
  _openWeather() {
    const h = this._hass, id = this._c.weather;
    if (!id || !h.states[id]) return;
    this.shadowRoot.querySelector('.scrim').hidden = false;
    if (!this._unsubHourly && h.connection) {
      this._unsubHourly = h.connection.subscribeMessage(m => { this._hourly = m.forecast || []; this._renderSheet(); },
        { type: 'weather/subscribe_forecast', forecast_type: 'hourly', entity_id: id });
      this._unsubHourly.catch(err => console.warn('family-hub hourly forecast', err)); // not every weather integration has hourly
    }
    this._renderSheet();
    clearTimeout(this._wxTimer);
    this._wxTimer = setTimeout(() => this._closeWeather(), 60000);
  }
  _closeWeather() {
    clearTimeout(this._wxTimer);
    this.shadowRoot.querySelector('.scrim').hidden = true;
    if (this._unsubHourly) { this._unsubHourly.then(u => u()).catch(() => {}); this._unsubHourly = null; }
  }
  _renderSheet() {
    const h = this._hass, s = h.states[this._c.weather], a = s.attributes, u = a.temperature_unit || '°';
    const condText = c => (h.localize && h.localize(`component.weather.entity_component._.state.${c}`)) || c;
    const r = v => (v == null ? '' : Math.round(v));
    const facts = [a.apparent_temperature != null && `Feels like ${r(a.apparent_temperature)}°`, a.humidity != null && `Humidity ${r(a.humidity)}%`,
                   a.wind_speed != null && `Wind ${r(a.wind_speed)} ${a.wind_speed_unit || ''}`].filter(Boolean).join(' · ');
    const rain = f => (f.precipitation_probability ? `<div class="rain">${r(f.precipitation_probability)}%</div>` : '<div class="rain">&nbsp;</div>');
    const hours = (this._hourly || []).slice(0, 12).map(f => `<div class="hour">${esc(new Date(f.datetime).toLocaleTimeString(LANG(), { hour: 'numeric' }))}
        <div><ha-icon icon="${wxIcon(f.condition)}"></ha-icon></div>${r(f.temperature)}°${rain(f)}</div>`).join('');
    const days = (this._daily || []).slice(0, 7).map((f, i) => `<div class="drow">
        <span>${i === 0 ? 'Today' : esc(new Date(f.datetime).toLocaleDateString(LANG(), { weekday: 'long' }))}</span>
        <ha-icon icon="${wxIcon(f.condition)}"></ha-icon><span class="c">${esc(condText(f.condition))}</span>
        <span class="rain">${f.precipitation_probability ? `${r(f.precipitation_probability)}%` : ''}</span>
        <span class="hl">${r(f.templow)}° / ${r(f.temperature)}°</span></div>`).join('');
    const moon = moonPhase(new Date());
    this.shadowRoot.querySelector('.sheet').innerHTML = `<button class="close" aria-label="Close">×</button>
      <div class="now"><ha-icon icon="${wxIcon(s.state)}"></ha-icon><div><div class="big">${r(a.temperature)}${esc(u)}</div>
      <div class="cond">${esc(h.formatEntityState ? h.formatEntityState(s) : s.state)}</div></div></div>
      ${facts ? `<div class="facts">${esc(facts)}</div>` : ''}
      ${hours ? `<h3>Next 12 hours</h3><div class="hours">${hours}</div>` : ''}
      ${days ? `<h3>7 days</h3>${days}` : ''}
      <h3>Moon</h3><div class="moon">${moonSvg(moon, 96)}<div><div class="cond">${moon.name}</div>
        <div class="facts">${moon.lit}% lit · ${moon.next[0] === moon.name ? 'Peaks' : moon.next[0]} ${moon.next[1] === 0 ? 'today' : moon.next[1] === 1 ? 'tomorrow' : `in ${moon.next[1]} days`}</div></div></div>`;
  }
}

/* ---------------- Tabs card (To-do / Groceries) ---------------- */
class FamilyHubTabs extends HTMLElement {
  setConfig(c) { this._c = c; this._i = (c.default_tab || 0); }
  getCardSize() { return 8; }
  set hass(h) { this._hass = h; if (!this._built) this._build(); (this._els || []).forEach(el => { el.hass = h; }); }
  async _build() {
    this._built = true;
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${BASE_CSS}
      ha-card { height: 100%; display: flex; flex-direction: column; overflow: hidden; border-radius: 28px; background: var(--card-bg); }
      .tabs { display: flex; gap: var(--row-gap); padding: var(--pad) var(--pad) 16px; }
      .tabs button { flex: 1; min-height: 72px; border-radius: 36px; font-size: 28px; font-weight: 500; background: var(--row-bg); }
      .tabs button.on { background: ${md('secondary-container', '--primary-color')}; color: ${md('on-secondary-container', '--text-primary-color')}; }
      .body { flex: 1; overflow: auto; padding: 0 var(--pad) var(--pad); }
      .body > * { display: none; } .body > .on { display: block; }
      /* HA's to-do card is sized for phones: blend it into our card, and zoom it to touch size (text ~25 px, rows ~84 px). */
      .body > :not(family-chore-card) { zoom: 1.75; border-radius: 11px; overflow: hidden; --ha-card-background: var(--row-bg); --card-background-color: var(--row-bg);
                  --ha-card-border-width: 0; --ha-card-box-shadow: none; --ha-card-border-radius: 11px; }
    </style><ha-card><div class="tabs">${this._c.tabs.map((t, i) => `<button data-i="${i}">${esc(t.label)}</button>`).join('')}</div><div class="body"></div></ha-card>`;
    root.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { this._i = +b.dataset.i; this._show(); } });
    const helpers = await window.loadCardHelpers();
    this._els = this._c.tabs.map(t => { const el = helpers.createCardElement(t.card); el.hass = this._hass; return el; });
    root.querySelector('.body').append(...this._els);
    this._show();
  }
  _show() {
    this.shadowRoot.querySelectorAll('.tabs button').forEach((b, i) => b.classList.toggle('on', i === this._i));
    (this._els || []).forEach((el, i) => el.classList.toggle('on', i === this._i));
  }
}

/* ---------------- Skip chores page: phone-sized list of each kid's chores for today, with Skip ---------------- */
class FamilySkipPage extends HTMLElement {
  setConfig(c) { this._c = c; }
  getCardSize() { return 10; }
  set hass(h) {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>${BASE_CSS}
        :host { display: block; min-height: 100vh; background: ${md('surface', '--primary-background-color')}; color: ${md('on-surface', '--primary-text-color')}; }
        .page { max-width: 640px; margin: 0 auto; padding: 16px; box-sizing: border-box; }
        h1 { font-size: 28px; font-weight: 500; margin: 8px 4px 16px; }
        .kid { display: flex; align-items: center; gap: 12px; font-size: 20px; font-weight: 500; margin: 24px 4px 12px; }
        /* The chore rows are sized for the 27" Hearth; scale them to phone touch size (rows ~68 px, text ~17 px). */
        family-chore-card { display: block; zoom: 0.65; }
      </style><div class="page"><h1>Skip chores</h1>${this._c.kids.map((k, i) =>
        `<div class="kid">${avatar(k, 40)}${esc(k.name)}</div><family-chore-card data-i="${i}"></family-chore-card>`).join('')}</div>`;
      this._cards = [...this.shadowRoot.querySelectorAll('family-chore-card')];
      this._cards.forEach((el, i) => el.setConfig(this._c.kids[i]));
    }
    this._cards.forEach(el => { el.hass = h; });
  }
}

/* ---------------- Family Calendar card: many calendars, four views, inline accordion ---------------- */
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseWhen = w => (w.dateTime ? new Date(w.dateTime) : new Date(`${w.date}T00:00:00`)); // all-day = local midnight
const VIEW_DAYS = { day: 1, '3day': 3, week: 7 };
const VIEW_LABEL = { day: 'Day', '3day': '3 days', week: 'Week', month: 'Month' };

// Pure helpers, exported for the self-check.
function viewRange(view, anchor) {
  if (view === 'month') {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const gridStart = addDays(first, -first.getDay());
    return [gridStart, addDays(gridStart, 42)];
  }
  return [anchor, addDays(anchor, VIEW_DAYS[view] || 1)];
}
// One entry per event; an event on several calendars (same title and start) keeps every owner.
function mergeEvents(perCalendar) {
  const m = new Map();
  perCalendar.forEach((evs, cal) => evs.forEach(ev => {
    const k = `${ev.summary}|${ev.start.dateTime || ev.start.date}`;
    if (m.has(k)) { if (!m.get(k).cals.includes(cal)) m.get(k).cals.push(cal); }
    else m.set(k, { ...ev, k, cals: [cal], s: parseWhen(ev.start), e: parseWhen(ev.end), allDay: !ev.start.dateTime });
  }));
  return [...m.values()];
}
const eventsOn = (events, day) => {
  const next = addDays(day, 1);
  return events.filter(ev => ev.s < next && ev.e > day).sort((a, b) => (b.allDay - a.allDay) || (a.s - b.s));
};
// "9 – 10:30 AM": minutes only when not on the hour; the AM/PM shows once when both ends share it.
function timeRange(s, e, lang) {
  const parts = d => new Intl.DateTimeFormat(lang, d.getMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' }).formatToParts(d);
  const a = parts(s), b = parts(e), period = p => p.find(x => x.type === 'dayPeriod')?.value;
  const join = p => p.map(x => x.value).join('').trim();
  const start = period(a) && period(a) === period(b) ? join(a.filter(x => x.type !== 'dayPeriod')) : join(a);
  return `${start} – ${join(b)}`;
}
const plainText = html => (html ? new DOMParser().parseFromString(html, 'text/html').body.textContent : '');

class FamilyCalendarCard extends HTMLElement {
  setConfig(c) {
    if (!c.calendars?.length) throw new Error('family-calendar-card: calendars is required');
    this._c = { views: ['day', 'week', 'month'], default_view: 'day', ...c };
    this._hidden = new Set();
    this._reset();
  }
  getCardSize() { return 10; }
  _reset() { this._view = this._c.default_view; this._anchor = startOfDay(new Date()); this._sel = null; this._open = null; }

  set hass(h) { const first = !this._hass; this._hass = h; if (first) { this._skeleton(); this._load(); } }
  connectedCallback() { this._poll = setInterval(() => this._tick(), 300000); }
  disconnectedCallback() { clearInterval(this._poll); clearTimeout(this._idle); clearTimeout(this._collapse); }

  _tick() { // every 5 min: refresh, and roll over to the new day when idle on the default view
    if (this._view === this._c.default_view && ymd(this._anchor) !== ymd(new Date())) this._anchor = startOfDay(new Date());
    this._load();
  }
  _touched() { // back to the default view after 2 minutes without a touch
    clearTimeout(this._idle);
    this._idle = setTimeout(() => { this._reset(); this._load(); }, 120000);
  }

  async _load() {
    if (!this._hass) return;
    const [s, e] = viewRange(this._view, this._anchor), key = `${this._view}|${s.toISOString()}`;
    this._key = key;
    const q = `start=${encodeURIComponent(s.toISOString())}&end=${encodeURIComponent(e.toISOString())}`;
    const per = await Promise.all(this._c.calendars.map(cal =>
      this._hass.callApi('GET', `calendars/${cal.entity}?${q}`).catch(err => { console.warn('family-calendar-card', cal.entity, err); return []; })));
    if (key !== this._key) return; // a newer request replaced this one
    this._events = mergeEvents(per);
    this._render();
  }

  _skeleton() {
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${BASE_CSS}
      ha-card { height: 100%; display: flex; flex-direction: column; overflow: hidden; border-radius: 28px;
                background: var(--card-bg); color: ${md('on-surface', '--primary-text-color')}; }
      .bar { display: flex; align-items: center; gap: var(--row-gap); min-height: 72px; padding: var(--pad) var(--pad) 16px; flex-wrap: wrap; } /* same height as the tabs */
      .title { flex: 1; font-size: 32px; font-weight: 500; min-width: 200px; }
      .seg { display: flex; border-radius: 36px; overflow: hidden; border: 1px solid ${md('outline', '--divider-color')}; }
      .seg button { min-height: 64px; min-width: 96px; padding: 0 16px; font-size: 24px; }
      .seg button.on { background: ${md('secondary-container', '--primary-color')}; color: ${md('on-secondary-container', '--text-primary-color')}; }
      .icon { min-width: 64px; min-height: 64px; border-radius: 32px; font-size: 28px; background: var(--row-bg); }
      .today { padding: 0 20px; }
      .chips { display: flex; gap: var(--row-gap); padding: 0 var(--pad) 16px; flex-wrap: wrap; } .chips:empty { display: none; }
      .chip { display: flex; align-items: center; gap: 10px; min-height: 64px; padding: 0 20px 0 8px; border-radius: 32px; font-size: 24px;
              border: 1px solid ${md('outline-variant', '--divider-color')}; }
      .chip.off { opacity: 0.45; }
      .body { flex: 1; overflow: auto; padding: 0 var(--pad) var(--pad); }
      .day { font-size: 24px; font-weight: 500; color: ${md('primary', '--primary-color')}; margin: 16px 4px var(--row-gap); }
      .day:first-child { margin-top: 0; }
      .none { font-size: 24px; color: var(--muted); padding: 12px 4px; }
      .ev { border-radius: 20px; margin-bottom: var(--row-gap); background: var(--row-bg); overflow: hidden; }
      .ev > button { display: flex; align-items: center; gap: 16px; width: 100%; min-height: 88px; padding: 12px 20px; text-align: left; box-sizing: border-box; }
      .when { flex: none; width: 172px; font-size: 22px; white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--muted); }
      .what { flex: 1; min-width: 0; font-size: 26px; font-weight: 500; line-height: 1.25; }
      .avs { display: flex; flex: none; } .avs .av + .av { margin-left: -16px; }
      .more { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 300ms var(--ease); }
      .ev.open .more { grid-template-rows: 1fr; }
      .more > div { overflow: hidden; }
      .more p { margin: 0 20px 12px 92px; font-size: 22px; white-space: pre-line; color: var(--muted); } /* lines up with the time */
      .more p:first-child { margin-top: 4px; } .more p:last-child { margin-bottom: 20px; }
      .grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
      .grid .dow { text-align: center; font-size: 22px; color: ${md('on-surface-variant', '--secondary-text-color')}; padding: 8px 0; }
      .cell { min-height: 88px; border-radius: 16px; display: flex; flex-direction: column; align-items: center; gap: 6px; padding-top: 8px; font-size: 24px; }
      .cell.out { opacity: 0.4; }
      .cell.now span:first-child { background: ${md('primary', '--primary-color')}; color: ${md('on-primary', '--text-primary-color')}; border-radius: 20px; padding: 0 10px; }
      .cell.sel { background: ${md('secondary-container', '--secondary-background-color')}; }
      .dots { display: flex; gap: 4px; flex-wrap: wrap; justify-content: center; max-width: 64px; }
      .dot { display: inline-block; width: 10px; height: 10px; border-radius: 5px; }
    </style><ha-card><div class="bar"></div><div class="chips"></div><div class="body"></div></ha-card>`;
    root.addEventListener('click', e => this._click(e));
  }

  _click(e) {
    this._touched();
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const { act, v } = t.dataset;
    if (act === 'view') { this._view = v; this._sel = null; this._open = null; this._load(); }
    else if (act === 'step') { this._step(+v); this._load(); }
    else if (act === 'today') { this._anchor = startOfDay(new Date()); this._sel = null; this._load(); }
    else if (act === 'chip') { const i = +v; this._hidden.has(i) ? this._hidden.delete(i) : this._hidden.add(i); this._render(); }
    else if (act === 'day') { this._sel = v; this._open = null; this._render(); }
    else if (act === 'ev') this._toggle(v);
  }
  _step(n) {
    if (this._view === 'month') this._anchor = new Date(this._anchor.getFullYear(), this._anchor.getMonth() + n, 1);
    else this._anchor = addDays(this._anchor, n * VIEW_DAYS[this._view]);
    this._sel = null; this._open = null;
  }
  // Accordion: one open event at a time, toggled in place so the expand animates; auto-collapse after 60 s.
  _toggle(k) {
    this._open = this._open === k ? null : k;
    this.shadowRoot.querySelectorAll('.ev').forEach(el => el.classList.toggle('open', el.dataset.k === this._open));
    clearTimeout(this._collapse);
    if (this._open) this._collapse = setTimeout(() => this._toggle(this._open), 60000);
  }

  _render() {
    const root = this.shadowRoot, c = this._c, cals = c.calendars;
    const visible = (this._events || []).filter(ev => ev.cals.some(i => !this._hidden.has(i)));
    if (c.simple) { // just today's list: title only, no arrows, view buttons or chips
      root.querySelector('.bar').innerHTML = `<div class="title">${esc(this._title())}</div>`;
      root.querySelector('.chips').innerHTML = '';
      root.querySelector('.body').innerHTML = this._days(visible);
      return;
    }
    root.querySelector('.bar').innerHTML = `
      <div class="title">${esc(this._title())}</div>
      <button class="icon" data-act="step" data-v="-1" aria-label="Previous">‹</button>
      <button class="icon today" data-act="today">Today</button>
      <button class="icon" data-act="step" data-v="1" aria-label="Next">›</button>
      ${c.views.length > 1 ? `<div class="seg">${c.views.map(v => `<button data-act="view" data-v="${v}" class="${v === this._view ? 'on' : ''}">${VIEW_LABEL[v]}</button>`).join('')}</div>` : ''}`;
    root.querySelector('.chips').innerHTML = cals.length > 1 ? cals.map((cal, i) =>
      `<button class="chip ${this._hidden.has(i) ? 'off' : ''}" data-act="chip" data-v="${i}">${avatar(cal, 48)}${esc(cal.name)}</button>`).join('') : '';
    root.querySelector('.body').innerHTML = this._view === 'month' ? this._month(visible) : this._days(visible);
  }

  _title() {
    const a = this._anchor;
    if (this._view === 'month') return a.toLocaleDateString(LANG(), { month: 'long', year: 'numeric' });
    if (this._view === 'day') return ymd(a) === ymd(new Date()) ? 'Today' : a.toLocaleDateString(LANG(), { weekday: 'long', month: 'long', day: 'numeric' });
    const end = addDays(a, VIEW_DAYS[this._view] - 1);
    return new Intl.DateTimeFormat(LANG(), { month: 'short', day: 'numeric' }).formatRange(a, end); // "Dec 23 – 29" fits beside the buttons
  }

  _days(events) {
    const n = VIEW_DAYS[this._view];
    return Array.from({ length: n }, (_, i) => addDays(this._anchor, i)).map(d =>
      `${n > 1 ? `<div class="day">${esc(d.toLocaleDateString(LANG(), { weekday: 'long', month: 'short', day: 'numeric' }))}</div>` : ''}${this._list(eventsOn(events, d))}`).join('');
  }

  _list(evs) {
    if (!evs.length) return '<div class="none">Nothing scheduled</div>';
    const cals = this._c.calendars;
    return evs.map(ev => {
      const owners = ev.cals.map(i => cals[i]);
      const range = ev.allDay ? 'All day' : timeRange(ev.s, ev.e, LANG());
      const desc = plainText(ev.description).trim();
      return `<div class="ev ${ev.k === this._open ? 'open' : ''}" data-k="${esc(ev.k)}">
        <button data-act="ev" data-v="${esc(ev.k)}" aria-expanded="${ev.k === this._open}">
          <span class="avs">${owners.map(o => avatar(o, 56)).join('')}</span>
          <span class="when">${esc(range)}</span>
          <span class="what">${esc(ev.summary || '(No title)')}</span>
        </button>
        <div class="more"><div>
          <p>${esc(owners.map(o => o.name).join(', '))}</p>
          ${ev.location ? `<p>${esc(ev.location)}</p>` : ''}
          ${desc ? `<p>${esc(desc)}</p>` : ''}
        </div></div></div>`;
    }).join('');
  }

  _month(events) {
    const [start] = viewRange('month', this._anchor), month = this._anchor.getMonth(), today = ymd(new Date());
    const sel = this._sel || (new Date().getMonth() === month ? today : null);
    const dow = Array.from({ length: 7 }, (_, i) => addDays(start, i).toLocaleDateString(LANG(), { weekday: 'narrow' }));
    const cells = Array.from({ length: 42 }, (_, i) => {
      const d = addDays(start, i), key = ymd(d), evs = eventsOn(events, d);
      const dots = evs.slice(0, 6).map(ev => `<span class="dot" style="background:${this._c.calendars[ev.cals[0]].color}"></span>`).join('');
      return `<button class="cell ${d.getMonth() !== month ? 'out' : ''} ${key === today ? 'now' : ''} ${key === sel ? 'sel' : ''}" data-act="day" data-v="${key}">
        <span>${d.getDate()}</span><span class="dots">${dots}</span></button>`;
    }).join('');
    const list = sel ? `<div class="day">${esc(new Date(`${sel}T00:00:00`).toLocaleDateString(LANG(), { weekday: 'long', month: 'long', day: 'numeric' }))}</div>${this._list(eventsOn(events, new Date(`${sel}T00:00:00`)))}` : '';
    return `<div class="grid">${dow.map(x => `<div class="dow">${esc(x)}</div>`).join('')}${cells}</div>${list}`;
  }
}

/* ---------------- Chore card: one kid's ChoreOps chores for today, stars and savings goal ---------------- */
const CHORE_DONE = ['approved', 'completed', 'approved_in_part', 'completed_in_part', 'completed_by_other'];
// Reads ChoreOps' per-kid dashboard helper (matched by name), as its dashboard templates do. Pure, exported for the self-check.
// Points as ChoreOps' "Dashboard points precision" option shows them (same rules as its own dashboard templates).
function fmtPoints(v, precision) {
  // Python rounds halves to even (2.5 -> 2), so match it or a 0.25-point chore could show differently than in ChoreOps.
  const even = (x, d) => { const m = 10 ** d, y = x * m, r = Math.round(y); return (Math.abs(y % 1) === 0.5 && r % 2 ? r - 1 : r) / m; };
  v = even(+v || 0, 2);
  if (precision === 'fixed_1') return even(v, 1).toFixed(1);
  if (precision === 'fixed_2') return v.toFixed(2);
  if (precision === 'adaptive') return String(v); // 3, 2.5 or 2.25
  return String(even(v, 0)); // fixed_0, ChoreOps' default
}
// ChoreOps keeps no record of a skip, so each Skip also writes a logbook line on the chore's sensor; every screen reads today's lines back.
const SKIP_MSG = 'skipped for today (Family Hub)';
function choreData(states, names, skipped = new Set()) {
  const want = names.map(n => String(n).toLowerCase());
  const helper = Object.values(states).find(s => s.attributes.purpose === 'purpose_dashboard_helper'
    && want.includes(String(s.attributes.user_name).toLowerCase()));
  if (!helper) return null;
  const a = helper.attributes;
  const rows = [...(a.chores || []), ...((a.dashboard_helpers || {}).chore_helper_eids || []).flatMap(e => states[e]?.attributes.chores || [])];
  const prec = String((a.dashboard_config || {}).points_precision || 'fixed_0').toLowerCase();
  const chores = rows.filter(r => r.primary_group === 'today' || r.state === 'overdue' || skipped.has(r.eid)).map(r => {
    const at = states[r.eid]?.attributes || {};
    return { eid: r.eid, name: r.name, icon: at.icon || 'mdi:checkbox-marked-circle-outline', points: fmtPoints(at.default_points, prec),
             done: CHORE_DONE.includes(r.state), skipped: skipped.has(r.eid) && !CHORE_DONE.includes(r.state), button: at.can_claim ? at.claim_button_eid : null,
             // choreops.skip_chore_due_date needs a due date; shared/rotation chores refuse user_name (skips for every kid).
             skip: at.due_date ? { chore_name: at.chore_name || r.name, ...(!at.completion_criteria || at.completion_criteria === 'independent' ? { user_name: at.user_name } : {}) } : null };
  }).map(ch => (ch.skipped ? { ...ch, button: null, skip: null } : ch)).sort((x, y) => (x.done || x.skipped) - (y.done || y.skipped));
  const pointsEid = (a.core_sensors || {}).points_eid;
  const pts = states[pointsEid];
  const value = +pts?.state || 0, points = fmtPoints(value, prec);
  // Savings goal: the kid's most expensive ChoreOps reward.
  const goal = (a.rewards || []).reduce((g, r) => (+r.cost > +(g?.cost || 0) ? r : g), null);
  // Icon and name chosen in ChoreOps' points settings; with no icon set, ChoreOps' own default is a star.
  return { eids: rows.map(r => r.eid).filter(Boolean), value, points, icon: pts?.attributes.icon || 'mdi:star', unit: pts?.attributes.unit_of_measurement || 'Points', chores, goal: goal && { name: goal.name, cost: +goal.cost } };
}

class FamilyChoreCard extends HTMLElement {
  setConfig(c) { this._c = c; }
  getCardSize() { return 8; }
  set hass(h) {
    this._hass = h;
    const d = choreData(h.states, [this._c.name, this._c.slug], this._skips);
    const day = ymd(new Date());
    if (d && (day !== this._skipDay || JSON.stringify(d) !== this._sig)) { this._skipDay = day; this._loadSkips(d.eids); }
    const sig = JSON.stringify(d);
    if (sig === this._sig) return;
    this._sig = sig; this._d = d;
    if (!this._party) this._render(); // re-render after the celebration ends
  }
  _render() {
    if (!this.shadowRoot) {
      this.toggleAttribute('skip', !!this._c.skip); // inside an adult's tabs: just the rows, with Skip
      this.attachShadow({ mode: 'open' });
      this.shadowRoot.addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) this._done(+b.dataset.i, b); });
    }
    const c = this._c, d = this._d, icon = esc(d?.icon || 'mdi:star');
    const p = { name: c.name, picture: c.picture, color: c.color };
    const pct = d?.goal ? Math.min(100, Math.round(d.value / d.goal.cost * 100)) : 0;
    // Piggy bank: MDI's filled pig over its outline, revealed from the bottom by the share of the goal (no numbers, per Zach).
    // The pig spans y 2..21 of the icon's 24-unit box, so the reveal maps 0..100% onto that band.
    const inset = p => `inset(${((2 + 19 * (1 - p / 100)) / 24 * 100).toFixed(1)}% 0 0 0)`;
    const pig = d?.goal ? `<span class="pig" role="img" aria-label="${pct}% of ${esc(d.goal.name)}"><ha-icon icon="mdi:piggy-bank-outline"></ha-icon>
        <ha-icon class="fill" icon="mdi:piggy-bank" style="clip-path:${inset(this._pct ?? 0)}"></ha-icon></span>` : '';
    const body = !d ? `<div class="empty">Add ${esc(c.name)} as a user in ChoreOps to see chores here.</div>`
      : !d.chores.length ? `<div class="empty">No chores today 🎉</div>`
      : d.chores.map((ch, i) => `<div class="row ${ch.done ? 'done' : ch.skipped ? 'skipped' : ''}">
          <ha-icon icon="${esc(ch.icon)}"></ha-icon><span class="n">${esc(ch.name)}</span>
          ${ch.done ? '<span class="check" role="img" aria-label="Done"><ha-icon icon="mdi:check"></ha-icon></span>'
                    : `<span class="pts">+${ch.points} <ha-icon icon="${icon}"></ha-icon></span>`}
          ${c.skip ? (ch.skip && !ch.done ? `<button class="skip" data-i="${i}">Skip</button>` : '')
                   : (ch.button && !ch.done ? `<button class="check" data-i="${i}" aria-label="Done"><ha-icon icon="mdi:check"></ha-icon></button>` : '')}
        </div>`).join('');
    this.shadowRoot.innerHTML = `<style>${BASE_CSS}
      ha-card { height: 100%; box-sizing: border-box; overflow: auto; border-radius: 28px; padding: var(--pad); background: var(--card-bg); }
      .head { display: flex; align-items: center; gap: 16px; font-size: 32px; font-weight: 500; margin-bottom: 16px; }
      .stars { display: flex; align-items: center; gap: 6px; font-size: 36px; color: ${md('tertiary', '--accent-color')}; }
      .stars ha-icon { --mdc-icon-size: 40px; }
      .head .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .head .goalpic { height: 80px; width: 120px; flex: none; object-fit: cover; border-radius: 16px; }
      .pig { position: relative; flex: none; width: 80px; height: 80px; --mdc-icon-size: 80px; }
      .pig ha-icon { position: absolute; inset: 0; display: block; color: var(--muted); }
      .pig .fill { color: ${md('tertiary', '--accent-color')}; transition: clip-path 2500ms var(--ease); }
      ha-card { display: block; container-type: inline-size; }
      .row { position: relative; display: flex; align-items: center; gap: 16px; min-height: 104px; padding: 8px 8px 8px 20px; box-sizing: border-box;
             margin-bottom: var(--row-gap); border-radius: 20px; font-size: 26px; font-weight: 500; background: var(--row-bg); }
      .row > ha-icon { flex: none; --mdc-icon-size: 44px; color: ${md('primary', '--primary-color')}; }
      .row .n { flex: 1; min-width: 0; }
      .pts { display: flex; align-items: center; gap: 4px; padding-right: 12px; font-size: 22px; font-weight: 400; white-space: nowrap; color: var(--muted); }
      .pts ha-icon { --mdc-icon-size: 26px; color: ${md('tertiary', '--accent-color')}; }
      .row button { flex: none; min-width: 144px; min-height: 88px; border-radius: 44px; font-size: 26px; font-weight: 500;
                    background: ${md('primary', '--primary-color')}; color: ${md('on-primary', '--text-primary-color')}; }
      /* Done button and done mark are the same check circle: outlined while it can be tapped, filled once done (like a checkbox). */
      .row .check { flex: none; box-sizing: border-box; width: 88px; min-width: 88px; height: 88px; padding: 0; border-radius: 50%; display: flex; align-items: center; justify-content: center;
                    background: ${md('primary', '--primary-color')}; color: ${md('on-primary', '--text-primary-color')}; --mdc-icon-size: 52px; }
      .row button.check { background: none; border: 4px solid ${md('primary', '--primary-color')}; color: ${md('primary', '--primary-color')}; }
      .row button.check:active { background: ${md('primary', '--primary-color')}; color: ${md('on-primary', '--text-primary-color')}; }
      .row button.skip { background: ${md('secondary-container', '--secondary-background-color')}; color: ${md('on-secondary-container', '--primary-text-color')}; }
      :host([skip]) ha-card { padding: 0; background: none; overflow: visible; } :host([skip]) .head { display: none; }
      .row.skipped { opacity: 0.55; } .row.skipped .n { text-decoration: line-through; }
      .empty { font-size: 24px; padding: 12px 4px; color: var(--muted); }
      .row.nope { animation: nope 400ms; } @keyframes nope { 25% { transform: translateX(-8px); } 75% { transform: translateX(8px); } }
      .party { animation: bounce 600ms var(--ease); z-index: 1; }
      @keyframes bounce { 30% { transform: scale(1.05); } 60% { transform: scale(0.98); } }
      .burst { position: absolute; right: 52px; top: 50%; pointer-events: none; }
      .burst ha-icon { position: absolute; --mdc-icon-size: 40px; color: ${md('tertiary', '--accent-color')}; animation: fly 900ms ease-out forwards; }
      @keyframes fly { to { transform: translate(var(--dx), var(--dy)) scale(0.4) rotate(180deg); opacity: 0; } }
      .plus { position: absolute; right: 120px; top: 8px; font-size: 44px; font-weight: 700; pointer-events: none;
              color: ${md('tertiary', '--accent-color')}; animation: up 1500ms var(--ease) forwards; }
      .plus ha-icon { --mdc-icon-size: 44px; }
      @keyframes up { to { transform: translateY(-90px); opacity: 0; } }
      @container (max-width: 560px) { /* half-width Overview card: shrink the header so it stays on one line */
        .head { gap: 12px; font-size: 28px; } .head .av { width: 56px !important; height: 56px !important; font-size: 22px !important; }
        .head .goalpic { width: 88px; height: 64px; border-radius: 14px; } .pig { width: 64px; height: 64px; --mdc-icon-size: 64px; }
        .stars { font-size: 30px; gap: 4px; } .stars ha-icon { --mdc-icon-size: 32px; }
        .row { gap: 12px; padding-left: 16px; } .row > ha-icon { --mdc-icon-size: 40px; } .row button.skip { min-width: 120px; } }
      @media (prefers-reduced-motion: reduce) { .party, .burst, .plus { animation: none; } }
    </style><ha-card>
      <div class="head">${avatar(p, 64)}<span class="n">${esc(c.name)}</span><img class="goalpic" src="/local/goals/${esc(c.slug)}.jpg" alt="" onerror="this.remove()">${pig}<span class="stars" aria-label="${esc(d?.unit || '')}"><ha-icon icon="${icon}"></ha-icon>${d ? d.points : '–'}</span></div>
      ${body}
    </ha-card>`;
    // Re-render starts the pig at its old level, then it fills slowly to the new one.
    const fill = this.shadowRoot.querySelector('.pig .fill');
    if (fill) requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.clipPath = inset(pct); }));
    this._pct = pct;
  }
  _done(i, btn) {
    const ch = this._d.chores[i];
    if (this._c.skip) return this._skip(ch, btn);
    if (!ch?.button || this._party) return;
    const row = btn.closest('.row');
    btn.disabled = true;
    this._hass.callService('button', 'press', { entity_id: ch.button }).then(() => this._celebrate(row, ch), err => {
      console.error('family-chore-card: claim failed', err); // e.g. ChoreOps refuses the Hub user (see Kiosk mode)
      btn.disabled = false; row.classList.add('nope'); setTimeout(() => row.classList.remove('nope'), 400);
    });
  }
  _loadSkips(eids) {
    // Twice: a skip made on another screen writes its logbook line just after the chore's state changes.
    (this._skipT || []).forEach(clearTimeout);
    this._skipT = [500, 4000].map(ms => setTimeout(async () => {
      const start = startOfDay(new Date());
      try {
        const evs = await this._hass.callWS({ type: 'logbook/get_events', start_time: start.toISOString(), end_time: new Date().toISOString(), entity_ids: eids });
        const skips = new Set(evs.filter(e => e.message === SKIP_MSG).map(e => e.entity_id));
        if ([...skips].join() === [...(this._skips || [])].join()) return;
        this._skips = skips;
        const d = choreData(this._hass.states, [this._c.name, this._c.slug], skips);
        this._sig = JSON.stringify(d); this._d = d; if (!this._party) this._render();
      } catch (err) { console.error('family-chore-card: logbook read failed', err); }
    }, ms));
  }
  _skip(ch, btn) {
    if (!ch?.skip || btn.disabled) return;
    btn.disabled = true; // each call moves the due date one more occurrence, so never twice
    // A shared chore (no user_name) skips for every kid, so mark it on each kid's sensor for it.
    const eids = ch.skip.user_name ? [ch.eid] : Object.entries(this._hass.states)
      .filter(([, s]) => s.attributes.purpose === 'purpose_chore_status' && s.attributes.chore_name === ch.skip.chore_name).map(([e]) => e);
    this._hass.callService('choreops', 'skip_chore_due_date', ch.skip).then(() => Promise.all(eids.filter(Boolean).map(entity_id =>
      this._hass.callService('logbook', 'log', { name: 'Family Hub', message: SKIP_MSG, entity_id })))).catch(err => {
      console.error('family-chore-card: skip failed', err);
      btn.disabled = false; const row = btn.closest('.row'); row.classList.add('nope'); setTimeout(() => row.classList.remove('nope'), 400);
    });
  }
  _celebrate(row, ch) {
    this._party = true;
    row.classList.add('party');
    const stars = Array.from({ length: 10 }, (_, k) => {
      const a = (k / 10) * 2 * Math.PI, r = 110 + Math.random() * 60;
      return `<ha-icon icon="${esc(this._d.icon)}" style="--dx:${Math.cos(a) * r}px;--dy:${Math.sin(a) * r}px"></ha-icon>`;
    }).join('');
    row.insertAdjacentHTML('beforeend', `<span class="burst">${stars}</span><span class="plus">+${ch.points} <ha-icon icon="${esc(this._d.icon)}"></ha-icon></span>`);
    this._party = setTimeout(() => { this._party = null; this._render(); }, 1500);
  }
}

if (typeof customElements !== 'undefined') {
  customElements.define('ll-strategy-dashboard-family-hub', FamilyHubStrategy);
  customElements.define('family-hub-view', FamilyHubView);
  customElements.define('family-hub-tabs', FamilyHubTabs);
  customElements.define('family-calendar-card', FamilyCalendarCard);
  customElements.define('family-chore-card', FamilyChoreCard);
  customElements.define('family-skip-page', FamilySkipPage);
}
if (typeof module !== 'undefined') module.exports = { FamilyHubStrategy, viewRange, mergeEvents, eventsOn, choreData, fmtPoints, moonPhase, moonSvg, timeRange };
