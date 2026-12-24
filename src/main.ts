import './styles.css';
import { Vector3 } from 'three';
import { Globe } from './engine/globe';
import { Director } from './story/director';
import { sunriseShot } from './story/chapters';
import { framing, initSearch, type Place } from './story/search';
import { Sound, type Ambience, type Mood } from './engine/audio';
import { Explorer } from './story/explore';
import { happenings, type Happening } from './story/now';
import { savePostcard, screenDate } from './story/postcard';
import { closeCountry, openCountry } from './story/country';
import { LANGS, NATIVE, detect, lang, onLang, setLang, t, type Lang } from './i18n';
import { dayMonth, monthYear, timeUtc } from './i18n/format';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// The words first: everything below is built in the language of the page.
await setLang(detect()).catch(() => setLang('en'));

const canvas = $<HTMLCanvasElement>('scene');
const globe = (() => {
  try { return new Globe(canvas); } catch (err) {
    // No WebGL 2: the name, and why there is nothing else.
    document.querySelector('.intro-line')!.textContent = t.page.noWebgl;
    $('veil').classList.add('named', 'alone');
    throw err;
  }
})();
const director = new Director(globe);
const sound = new Sound();
const explorer = new Explorer(globe, director);
// Back to the story, from wherever a chapter starts: what was open over the planet gives way.
director.onStart = () => { explorer.leave(); closeCountry(); };
let started = false;

const soundBtn = $('sound-btn');
const showSound = (on: boolean) => {
  soundBtn.classList.toggle('muted', !on);
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.setAttribute('aria-label', on ? t.page.audioOff : t.page.audioOn);
};
sound.onChange = showSound;
showSound(sound.enabled);
soundBtn.addEventListener('click', () => { sound.start(); sound.toggle(); });

/** The ambience and mood of what is on screen: the chapter, or the layer being explored. */
function soundOf(): { ambience: Ambience | null; mood: Mood } {
  const c = explorer.isOpen ? explorer.chapter : director.chapter;
  if (c) return { ambience: c.sound ?? null, mood: c.mood ?? 'calm' };
  // The title and the first chapter only have the score: the wind belongs to Il respiro.
  return { ambience: null, mood: 'calm' };
}

async function boot() {
  const bar = $('loader-bar');
  const buttons = document.querySelectorAll('.intro-actions button');
  buttons.forEach((b) => b.setAttribute('disabled', ''));
  // On a slow line the name does not wait for the planet.
  setTimeout(() => $('veil').classList.add('named'), 1800);
  await globe.init((p) => (bar.style.width = `${Math.round(p * 100)}%`));
  // The planet is already where it will stay: it does not slide in, it comes out of the dark,
  // while the sharper textures arrive. Shaders are compiled first, behind the black.
  // Low over the sleeping cities, looking to where the dawn is about to break.
  // On a phone held upright the dawn breaks above the name, clear of the words.
  globe.rig.cutTo(sunriseShot(globe, -6.2));
  titleShift(true);
  // The orbit goes east: whoever stays on the title sees the Sun come up.
  globe.rig.drift = 0.2;
  globe.setLook({ sun: 'real', clouds: 1, night: 1, exposure: 0.95 });
  await globe.warm();
  globe.rise(6);
  globe.start();
  $('loader').classList.add('done');
  $('veil').classList.add('clear');
  document.body.classList.add('ready');
  // The words follow the first light.
  setTimeout(() => $('veil').classList.add('shown'), 900);
  setTimeout(() => buttons.forEach((b) => b.removeAttribute('disabled')), 900);
  if (kiosk) setTimeout(() => begin('pianeta'), 9000);
  // A shared link opens the explorer on what it showed.
  if (/^#[a-z]+/.test(location.hash)) setTimeout(() => { begin(null); explorer.restore(location.hash); }, 700);
  // Warm the first chapters while the title is on screen.
  void globe.prepare({ flow: 'wind' }).catch(() => {});
}

/** Where the planet of the title is. Upright, the horizon stands in the sky left between the icons and the
 *  name, low in it: the Sun comes up in the open, in every language and on every height of screen. */
function titleShift(now = false) {
  if (started) return;
  const rig = globe.rig, veil = $('veil');
  veil.classList.remove('snug', 'snugger');
  if (!rig.portrait) { rig.setFrameShift(0.1, now); return; }
  const sky = document.querySelector('.top')!.getBoundingClientRect().bottom;
  const top = () => $('intro').getBoundingClientRect().top;
  // Many words on a short screen: smaller ones, in two steps, before the sky gets too low for a sunrise.
  for (const size of ['snug', 'snugger']) if (top() - sky < 110) veil.classList.add(size);
  const name = top();
  const line = Math.max(sky + (name - sky) * 0.72, Math.min(name - 26, sky + 230));
  rig.setFrameShift(rig.shiftFor(rig.horizon, line / innerHeight), now);
}
addEventListener('resize', () => titleShift(true));
// Opened from the home screen, an iPhone settles the size of the page after the start and sends no event.
let size = `${innerWidth}×${innerHeight}`;
addEventListener('resize', () => { size = `${innerWidth}×${innerHeight}`; });
new ResizeObserver(() => { if (size !== `${innerWidth}×${innerHeight}`) dispatchEvent(new Event('resize')); }).observe($('scene'));
void document.fonts.ready.then(() => titleShift());

function begin(story: string | null, chapter = 0) {
  // Not before the planet is there: a key pressed on the black page would start it unseen.
  if (started || !document.body.classList.contains('ready')) return;
  started = true;
  // The second half of a double click would land on the planet and pause the story.
  $('veil').style.pointerEvents = 'auto';
  setTimeout(() => { $('veil').style.pointerEvents = ''; }, 700);
  sound.start();
  $('veil').classList.add('gone');
  document.body.classList.add('started');
  fitTop();
  globe.rig.setFrameShift(0.14);
  if (story) {
    director.setStory(story);
    director.go(chapter);
  } else {
    director.setPlaying(false);
    globe.rig.drift = 0;
    $('caption').classList.add('hidden');
    explorer.toggle(true);
    void globe.rig.flyTo({ lon: 12, lat: 38, dist: 2.6 });
    $('hint').classList.add('on');
    setTimeout(() => $('hint').classList.remove('on'), 6000);
  }
}

$('start-btn').addEventListener('click', () => begin('pianeta'));

// ?kiosk: the stories one after the other, forever, for a screen in a hall or a classroom.
// ?embed: a quiet frame for other pages, with a link to the full site.
const mode = new URLSearchParams(location.search);
const kiosk = mode.has('kiosk'), embedded = mode.has('embed');
document.body.classList.toggle('kiosk', kiosk);
document.body.classList.toggle('embed', embedded);
if (kiosk) {
  director.onEnd = (next) => setTimeout(() => { if (!director.playing) { director.setStory(next.id); void director.go(0); } }, 9000);
  // The cursor hides when nobody moves it.
  let idle = 0;
  addEventListener('pointermove', () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = window.setTimeout(() => document.body.classList.add('idle'), 3000); });
}

// "Happening now" on the opening title: one line, the strongest event of today, with its chapter.
let news: Happening[] = [];
const showNews = (k = 0) => {
  const el = $('happening');
  if (!news.length) { el.classList.remove('on'); return; }
  const h = news[k % news.length];
  el.querySelector('b')!.textContent = t.now.title;
  el.querySelector('span')!.textContent = h.text();
  el.dataset.k = String(k % news.length);
  el.classList.add('on');
};
void happenings().then((list) => {
  news = list;
  showNews();
  if (news.length > 1) setInterval(() => { if (!started) showNews(Number($('happening').dataset.k ?? 0) + 1); }, 7000);
});
onLang(() => showNews(Number($('happening').dataset.k ?? 0)));
$('happening').addEventListener('click', () => {
  const h = news[Number($('happening').dataset.k ?? 0)];
  if (!h) return;
  const story = director.storyById(h.story);
  begin(h.story, Math.max(0, story?.chapters.findIndex((c) => c.id === h.chapter) ?? 0));
});
$('people-btn').addEventListener('click', () => begin('persone'));
$('nature-btn').addEventListener('click', () => begin('natura'));
$('sky-btn').addEventListener('click', () => begin('cielo'));
$('machine-btn').addEventListener('click', () => begin('macchina'));
$('money-btn').addEventListener('click', () => begin('denaro'));
$('explore-btn').addEventListener('click', () => begin(null));
$('brand').addEventListener('click', () => { if (started) director.go(0); });
const zoom = (k: number) => { director.steered = true; globe.rig.zoomBy(k); };
$('zoom-in').addEventListener('click', () => zoom(0.5));
$('zoom-out').addEventListener('click', () => zoom(2));
$('layers-btn').addEventListener('click', () => { if (started) explorer.toggle(); else begin(null); });
// A second link pasted in the same tab.
addEventListener('hashchange', () => { if (/^#[a-z]+/.test(location.hash)) { begin(null); if (started) explorer.restore(location.hash); } });
$('fs-btn').addEventListener('click', () => toggleFullscreen());
$('credits-btn').addEventListener('click', () => $('credits').classList.add('on'));
$('credits-close').addEventListener('click', () => $('credits').classList.remove('on'));
$('credits').addEventListener('click', (e) => { if (e.target === $('credits')) $('credits').classList.remove('on'); });
$('footer').addEventListener('click', () => { $('about').classList.add('on'); $('about').setAttribute('aria-hidden', 'false'); });
const closeAbout = () => { $('about').classList.remove('on'); $('about').setAttribute('aria-hidden', 'true'); };
$('about-close').addEventListener('click', closeAbout);
// For the classroom: opened from "Why Upari".
const closeClasse = () => { $('classe').classList.remove('on'); $('classe').setAttribute('aria-hidden', 'true'); };
$('classe-open').addEventListener('click', () => { closeAbout(); $('classe').classList.add('on'); $('classe').setAttribute('aria-hidden', 'false'); });
$('classe-close').addEventListener('click', closeClasse);
$('classe').addEventListener('click', (e) => { if (e.target === $('classe')) closeClasse(); });
director.onTurn = (force) => sound.accent(force);
// A field in a chart (the year you were born) holds the story while it is filled in.
document.addEventListener('upari-hold', () => director.setPlaying(false));
// The year you were born, on Il termometro: its ring stands out.
document.addEventListener('upari-year', (e) => globe.markYear((e as CustomEvent<number | null>).detail));
$('about').addEventListener('click', (e) => { if (e.target === $('about')) closeAbout(); });

// The language menu, top right: native names, the choice is remembered.
const langMenu = $('lang'), langList = $('lang-list'), langBtn = $('lang-btn');
const showMenu = (on: boolean) => { langMenu.classList.toggle('open', on); langBtn.setAttribute('aria-expanded', String(on)); };
for (const code of LANGS) {
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.dataset.lang = code;
  b.lang = code;
  b.setAttribute('role', 'option');
  b.textContent = NATIVE[code];
  b.addEventListener('click', () => { showMenu(false); if (code !== lang) setLang(code as Lang, true).catch(() => {}); });
  li.appendChild(b);
  langList.appendChild(li);
}
// Level with the icons of the top bar, whatever the height of its row.
const levelLang = () => { langMenu.style.top = `${$('search-btn').getBoundingClientRect().top}px`; };
new ResizeObserver(levelLang).observe(document.querySelector('.top')!);
langBtn.addEventListener('click', (e) => { e.stopPropagation(); showMenu(!langMenu.classList.contains('open')); });
addEventListener('click', (e) => { if (!langMenu.contains(e.target as Node)) showMenu(false); });

const search = initSearch((p: Place) => {
  if (!started) begin(null);
  // On a phone the panel covers the planet, and the place with it.
  if (innerWidth <= 720) explorer.toggle(false);
  director.showPlace(p.lon, p.lat, p.name, p.context);
  globe.rig.drift = 0;
  const { dist, tilt } = framing(p);
  void globe.rig.flyTo({ lon: p.lon, lat: p.lat, dist, tilt });
});

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => {});
}

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === 'Escape') { closeCountry(); $('credits').classList.remove('on'); closeAbout(); closeClasse(); showMenu(false); director.closeDrawer(); search.close(); explorer.toggle(false); return; }
  if (e.key === '/') { e.preventDefault(); search.open(); return; }
  if (!started) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); begin('pianeta'); } return; }
  if (e.key === ' ') { e.preventDefault(); director.setPlaying(!director.playing); }
  // Shift with the arrows turns the planet anywhere; in Esplora the arrows alone do.
  else if (e.key.startsWith('Arrow') && (e.shiftKey || explorer.isOpen)) {
    e.preventDefault();
    const d = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key] ?? [0, 0];
    director.steered = true;
    globe.rig.turnBy(d[0], d[1]);
  }
  else if (e.key === 'ArrowRight') director.next();
  else if (e.key === 'ArrowLeft') director.prev();
  // Enter on the planet reads what is at its centre, as the cursor would, and opens the
  // country's card where the people are shown.
  else if (e.key === 'Enter' && (document.activeElement === canvas || explorer.isOpen)) readCentre();
  else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  else if (e.key === 'm' || e.key === 'M') { sound.start(); sound.toggle(); }
  else if (e.key === 'l' || e.key === 'L') explorer.toggle();
  else if (e.key === 'p' || e.key === 'P') void postcard();
  else if (e.key === 'i' || e.key === 'I') { if (director.drawerOpen) director.closeDrawer(); else void director.openDrawer(); }
  else if (e.key === '+' || e.key === '=') zoom(0.6);
  else if (e.key === '-') zoom(1.6);
});

/** What is at the centre of the planet on screen, said aloud for screen readers. */
function readCentre() {
  const c = globe.screenOf(new Vector3(0, 0, 0));
  const p = globe.probe(c.x, c.y);
  const country = globe.countryUnder(c.x, c.y);
  if (country) openCountry(globe, country.code, country.name, country.shown, country.year, c.x, c.y);
  const said = [p?.text, p?.sub].filter(Boolean).join(', ');
  $('sr-status').textContent = said || t.page.nothingHere;
}

// The postcard: what is on screen, with its title, date and sources.
async function postcard() {
  const date = screenDate();
  if (explorer.isOpen) {
    const id = explorer.layer.id as keyof typeof t.explore.layers;
    await savePostcard(globe, { kicker: t.explore.title, title: t.explore.layers[id] ?? '', when: date, source: $('ex-note-source').textContent ?? '' });
    return;
  }
  const c = director.chapter;
  if (!c) return;
  const d = await c.detail?.(globe).catch(() => null);
  await savePostcard(globe, { kicker: c.kicker, title: c.title, when: date, source: d?.source ?? '' });
}
$('postcard-btn').addEventListener('click', () => void postcard());
$('ex-postcard').addEventListener('click', () => void postcard());

// The probe: what is under the cursor.
const probe = $('probe');
const probeB = probe.querySelector('b')!, probeS = probe.querySelector('small')!;
let pointer: { x: number; y: number } | null = null;
let pressed = false;
canvas.addEventListener('pointermove', (e) => { pointer = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerleave', () => { pointer = null; });
let downAt: { x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', (e) => { pressed = true; downAt = { x: e.clientX, y: e.clientY }; });
// A click (not a drag) on a country opens its card; anywhere else closes it.
canvas.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) return;
  const c = globe.countryUnder(e.clientX, e.clientY);
  if (c) openCountry(globe, c.code, c.name, c.shown, c.year, e.clientX, e.clientY);
  else closeCountry();
});
$('cc-close').addEventListener('click', closeCountry);
addEventListener('pointerup', () => { pressed = false; });

let clockT = 0;
globe.onFrame = (dt) => {
  director.tick(dt);
  explorer.tick(dt);
  if (started) {
    const s = soundOf();
    sound.setAmbience(s.ambience);
    sound.setMood(s.mood);
  }
  if (pointer && started && !pressed) {
    const p = globe.probe(pointer.x, pointer.y);
    if (p) {
      probe.style.transform = `translate(${pointer.x}px, ${pointer.y}px)`;
      probeB.textContent = p.text ?? '';
      probeS.textContent = p.sub ?? '';
      probe.classList.add('on');
    } else probe.classList.remove('on');
  } else probe.classList.remove('on');

  clockT += dt;
  if (clockT > 0.25) $('tile-credit').classList.toggle('on', globe.closeUp);
  if (clockT > 1) {
    clockT = 0;
    showClock();
  }
};

function showClock() {
  const n = globe.now;
  $('clock').textContent = t.page.clock(dayMonth(n), timeUtc(n));
}

/** Text blocks that read right to left in Arabic. The legends keep their left-to-right scale. */
const BLOCKS = ['caption', 'drawer', 'explore', 'credits', 'about', 'intro', 'search', 'telemetry', 'hint', 'anchors', 'probe', 'clock', 'data-clock', 'chart-cap'];

/** The top bar holds the names of the stories, the clock and the buttons: the clock goes first when
 *  they do not fit, then the names scroll. */
function fitTop() {
  const top = document.querySelector('.top')!, stories = $('stories');
  top.classList.remove('no-clock');
  if (document.body.classList.contains('started') && stories.scrollWidth > stories.clientWidth + 1) top.classList.add('no-clock');
  stories.querySelector('.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
addEventListener('resize', fitTop);
void document.fonts.ready.then(fitTop);

/** Every word of the page in the language of the moment. */
function applyPage() {
  const get = (path: string) => {
    const v = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], t);
    if (typeof v === 'string') return v;
    if (import.meta.env.DEV) console.warn('i18n: no text for', path);
    return '';
  };
  const each = (attr: string, put: (el: HTMLElement, v: string) => void) =>
    document.querySelectorAll<HTMLElement>(`[data-${attr}]`).forEach((el) => put(el, get(el.getAttribute(`data-${attr}`)!)));
  each('t', (el, v) => { el.textContent = v; });
  each('t-html', (el, v) => { el.innerHTML = v; });
  each('t-aria', (el, v) => el.setAttribute('aria-label', v));
  each('t-title', (el, v) => el.setAttribute('title', v));
  each('t-placeholder', (el, v) => el.setAttribute('placeholder', v));
  // The site is rebuilt every morning: its data are those of the current month.
  $('intro-asof').textContent = t.page.asOf(monthYear(new Date()));
  document.title = t.page.title;
  document.querySelector('meta[name="description"]')!.setAttribute('content', t.page.description);
  const list = $('credits-list');
  list.innerHTML = '';
  for (const [label, source] of t.credits.items) {
    const li = document.createElement('li');
    li.innerHTML = `<b></b><span>${source}</span>`;
    li.querySelector('b')!.textContent = label;
    list.appendChild(li);
  }
  $('footer').textContent = `© ${new Date().getFullYear()} Netmilk Studio · v${__APP_VERSION__}`;
  $('lang-code').textContent = lang.toUpperCase();
  langList.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    b.classList.toggle('current', b.dataset.lang === lang);
    b.setAttribute('aria-selected', String(b.dataset.lang === lang));
  });
  for (const id of BLOCKS) $(id).dir = t.lang.dir;
  fitTop();
  showSound(sound.enabled);
  showClock();
}
applyPage();
onLang(() => {
  applyPage();
  titleShift();
  director.relabel();
  explorer.relabel();
  fitTop();
});

boot().catch((err) => {
  console.error(err);
  $('loader-bar').style.width = '100%';
  document.querySelector('.intro-line')!.textContent = t.page.noWebgl;
  $('veil').classList.add('named', 'alone');
});

// The graphics may be taken away (a driver, a phone short of memory): the story waits, and if they do
// not come back the page opens again. Once a minute at most.
canvas.addEventListener('webglcontextlost', () => {
  director.setPlaying(false);
  const back = setTimeout(() => {
    let last = 0;
    try { last = Number(sessionStorage.getItem('upari.reload')); sessionStorage.setItem('upari.reload', String(Date.now())); } catch { return; }
    if (Date.now() - last > 60000) location.reload();
  }, 5000);
  canvas.addEventListener('webglcontextrestored', () => clearTimeout(back), { once: true });
});

if (import.meta.env.DEV) Object.assign(window, { upari: { globe, director, sound, probeEl: probe, jump: (i: number, story?: string) => { begin(story ?? director.story.id); if (story) director.setStory(story); void director.go(i); }, advance: async (sec: number) => { for (let t = 0; t < sec; t += 1 / 30) { globe.tick(1 / 30); if (Math.round(t * 30) % 15 === 0) await new Promise((r) => setTimeout(r, 0)); } } } });
