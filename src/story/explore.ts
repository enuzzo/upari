import type { Globe, Look } from '../engine/globe';
import { ATLAS, atlasText, type AtlasId } from '../engine/atlas';
import { PALETTES, cssGradient } from '../engine/palettes';
import { CHAPTERS, legend, legendClasses, type Chapter, type Legend } from './chapters';
import { MACHINE, MONEY } from './machine';
import { ALL_CHAPTERS } from './stories';
import { PEOPLE } from './people';
import { NATURE } from './nature';
import { SKY_CHAPTERS } from './sky';
import type { Director } from './director';
import { closeCountry } from './country';
import { t } from '../i18n';
import { dayShort, monthYear, num } from '../i18n/format';
import { showCredit, type HolderId } from './holders';

/** Series that can be compared first frame against last. */
const SERIES = new Set(['nightlights', 'sst', 'anomaly', 'chlorophyll', 'ice', 'ndvi', 'aerosol', 'coral', 'ozone', 'no2', 'snow', 'sealevel', 'built', 'mangroves', 'bii']);

// Free exploration: every layer of both stories, the year, the hour, the sky, the station,
// and a link that remembers what is on screen.

type LayerId = keyof typeof t.explore.layers;
interface Layer { id: LayerId; look: () => Partial<Look>; legend?: Legend; people?: boolean; credit?: readonly HolderId[] }
/** Layers without a chapter carry their own note on how to read them. */
type NoteId = keyof typeof t.notes;
const SEA = { sun: 'studio' as const, clouds: 0, night: 0, atmo: 0.8 };
/** The kind of data of the layers with their own note. */
const OWN_KIND: Record<NoteId, keyof typeof t.kinds> = { livello: 'observed', onde: 'model', vulcani: 'inventory', nevegiorno: 'observed', cellulari: 'statistics' };

const chapterLook = (id: string) => () => ({ ...CHAPTERS.find((c) => c.id === id)!.look });
const chapterLegend = (id: string) => CHAPTERS.find((c) => c.id === id)?.legend;
const peopleBase = { sun: 'studio' as const, clouds: 0, dim: 0.66, desat: 0.6, night: 0, atmo: 0.8 };
const atlasLayer = (id: LayerId, atlas: AtlasId, extra: Partial<Look> = {}): Layer => ({
  id, people: true, look: () => ({ ...peopleBase, atlas, ...extra }),
  legend: ATLAS[atlas].fill ? {
    stops: ATLAS[atlas].palette,
    get left() { return atlasText(atlas).left; }, get right() { return atlasText(atlas).right; }, get title() { return atlasText(atlas).title; },
  } : undefined,
});

const PLANET: Layer[] = [
  { id: 'adesso', look: chapterLook('pianeta') },
  { id: 'venti', look: chapterLook('respiro'), legend: chapterLegend('respiro') },
  { id: 'ondate', look: chapterLook('ondate'), legend: chapterLegend('ondate') },
  { id: 'tempeste', look: () => ({ ...chapterLook('tempeste')(), spotReplay: 0 }), legend: chapterLegend('tempeste') },
  { id: 'fulmini', look: chapterLook('fulmini'), legend: chapterLegend('fulmini') },
  { id: 'correnti', look: chapterLook('correnti'), legend: chapterLegend('correnti') },
  { id: 'mare', look: chapterLook('calore'), legend: chapterLegend('calore') },
  { id: 'livello', credit: ['coastwatch'], look: () => ({ ...SEA, data: 'sealevel', dim: 0.55, desat: 0.7 }), legend: legend(PALETTES.sealevel, 'sealevel') },
  { id: 'onde', credit: ['ww3', 'pacioos'], look: () => ({ ...SEA, data: 'waves', dim: 0.6, desat: 0.6 }), legend: legend(PALETTES.waves, 'waves') },
  { id: 'anomalia', look: chapterLook('febbre'), legend: chapterLegend('febbre') },
  { id: 'plancton', look: chapterLook('fioritura'), legend: chapterLegend('fioritura') },
  { id: 'pioggia', look: chapterLook('pioggia'), legend: chapterLegend('pioggia') },
  { id: 'fuochi', look: chapterLook('fuoco') },
  { id: 'forma', look: chapterLook('forma'), legend: chapterLegend('forma') },
  { id: 'terremoti', look: () => ({ ...chapterLook('terremoti')(), quakeReplay: 0 }), legend: chapterLegend('terremoti') },
  { id: 'vulcani', credit: ['gvp', 's5p', 'gibs'], look: () => ({ sun: 'studio', clouds: 0, dim: 0.7, desat: 0.75, night: 0, atmo: 0.7, data: 'so2', spots: 'volcanoes', bloom: 1.2 }) },
  { id: 'ghiaccio', look: chapterLook('ghiaccio'), legend: chapterLegend('ghiaccio') },
  { id: 'luci', look: chapterLook('luci') },
  { id: 'stazione', look: chapterLook('lassu') },
];

const HUMAN: Layer[] = [
  atlasLayer('popolazione', 'population', { dust: 1, dim: 0.76, bloom: 1.2 }),
  atlasLayer('nascite', 'birth'),
  atlasLayer('mortalita', 'death'),
  atlasLayer('saldo', 'balance'),
  atlasLayer('vita', 'life'),
  atlasLayer('bambini', 'under5'),
  atlasLayer('elettricita', 'electricity'),
  atlasLayer('disoccupazione', 'unemployment'),
  atlasLayer('migranti', 'migrants'),
  atlasLayer('co2', 'co2'),
  atlasLayer('rifugiati', 'refugees'),
  { id: 'asilomondo', people: true, look: () => ({ ...peopleBase, dim: 0.74, migrationAll: 1, bloom: 1.3 }) },
  { id: 'nottiluci', look: () => ({ ...PEOPLE.find((c) => c.id === 'accendersi')!.look }), legend: PEOPLE.find((c) => c.id === 'accendersi')!.legend },
  { id: 'fumo', look: () => ({ ...PEOPLE.find((c) => c.id === 'fumo')!.look }), legend: PEOPLE.find((c) => c.id === 'fumo')!.legend },
  { id: 'citta', look: () => ({ ...PEOPLE.find((c) => c.id === 'citta')!.look }), legend: PEOPLE.find((c) => c.id === 'citta')!.legend },
  { id: 'dighe', look: () => ({ ...PEOPLE.find((c) => c.id === 'dighe')!.look, spotReplay: 0 }) },
  { id: 'guerre', look: () => ({ ...PEOPLE.find((c) => c.id === 'guerre')!.look, spotReplay: 0 }) },
  { id: 'rotte', look: () => ({ ...PEOPLE.find((c) => c.id === 'rotte')!.look }), legend: PEOPLE.find((c) => c.id === 'rotte')!.legend },
  {
    id: 'asilo', people: true, look: () => ({ ...peopleBase, dim: 0.72, migration: 1, bloom: 1.3 }),
    legend: PEOPLE.find((c) => c.id === 'fuga')!.legend,
  },
];

const natureLayer = (id: LayerId, chapter = id as string, extra: Partial<Look> = {}): Layer => ({
  id, look: () => ({ ...NATURE.find((c) => c.id === chapter)!.look, ...extra }), legend: NATURE.find((c) => c.id === chapter)!.legend,
});
const skyLayer = (id: LayerId, extra: Partial<Look> = {}): Layer => ({
  id, look: () => ({ ...SKY_CHAPTERS.find((c) => c.id === id)!.look, ...extra }), legend: SKY_CHAPTERS.find((c) => c.id === id)!.legend,
});

const NATURE_LAYERS: Layer[] = [
  { id: 'verde', look: () => ({ ...NATURE.find((c) => c.id === 'verde')!.look }), legend: NATURE.find((c) => c.id === 'verde')!.legend },
  { id: 'foreste', people: true, look: () => ({ ...NATURE.find((c) => c.id === 'foreste')!.look, years: null }), legend: NATURE.find((c) => c.id === 'foreste')!.legend },
  { id: 'aria', look: () => ({ ...NATURE.find((c) => c.id === 'aria')!.look }), legend: NATURE.find((c) => c.id === 'aria')!.legend },
  natureLayer('mangrovie'),
  natureLayer('acido'),
  natureLayer('integrita'),
  natureLayer('neve'),
  { id: 'nevegiorno', credit: ['ims'], look: () => ({ sun: 'real' as const, clouds: 0, night: 0.6, atmo: 0.8, desat: 0.4, data: 'ims' }) },
  natureLayer('smog'),
  natureLayer('ozono'),
  natureLayer('petrolio', 'petrolio', { spotReplay: 0 }),
  natureLayer('migrazioni', 'migrazioni', { journeyReplay: 0 }),
  { id: 'coralli', look: () => ({ ...NATURE.find((c) => c.id === 'coralli')!.look }), legend: NATURE.find((c) => c.id === 'coralli')!.legend },
];

const machineLayer = (id: LayerId, extra: Partial<Look> = {}, people = false): Layer => {
  const chapter = () => [...MACHINE, ...MONEY].find((c) => c.id === id)!;
  return { id, people, look: () => ({ ...chapter().look, ...extra }), get legend() { return chapter().legend; } };
};

const MACHINE_LAYERS: Layer[] = [
  machineLayer('centrali', { spotReplay: 0 }),
  machineLayer('rotteaeree', { airReplay: 0 }),
  machineLayer('merci'),
  machineLayer('rete', {}, true),
  atlasLayer('cellulari', 'mobile'),
  machineLayer('sonde', { spotReplay: 0 }),
  machineLayer('guerra', { years: null }),
];

const MONEY_LAYERS: Layer[] = [
  machineLayer('ricchezza', {}, true),
  machineLayer('prezzi', {}, true),
  machineLayer('poverta', {}, true),
  machineLayer('divario', {}, true),
];

const SKY_LAYERS: Layer[] = [
  skyLayer('aurora'),
  skyLayer('satelliti'),
  skyLayer('detriti'),
  skyLayer('partenze'),
  skyLayer('bolidi', { spotReplay: 0 }),
];

const LAYERS = [...PLANET, ...NATURE_LAYERS, ...HUMAN, ...MACHINE_LAYERS, ...MONEY_LAYERS, ...SKY_LAYERS];
/** Chapter → layer, to open the panel on what the story was showing. */
const FROM_CHAPTER: Record<string, string> = {
  forma: 'forma', centrali: 'centrali', rotteaeree: 'rotteaeree', rete: 'rete', sonde: 'sonde', ricchezza: 'ricchezza', prezzi: 'prezzi', poverta: 'poverta', divario: 'divario', merci: 'merci', detriti: 'detriti',
  pianeta: 'adesso', respiro: 'venti', correnti: 'correnti', calore: 'mare', febbre: 'anomalia', fioritura: 'plancton', pioggia: 'pioggia',
  fuoco: 'fuochi', terremoti: 'terremoti', ghiaccio: 'ghiaccio', luci: 'luci', lassu: 'stazione', popolazione: 'popolazione', nascite: 'nascite', vita: 'vita',
  bambini: 'bambini', saldo: 'saldo', luce: 'elettricita', fuga: 'asilo', verde: 'verde', foreste: 'foreste', mangrovie: 'mangrovie', acido: 'acido', integrita: 'integrita', aria: 'aria', coralli: 'coralli',
  citta: 'citta', rotte: 'rotte', impronta: 'co2', esilio: 'rifugiati', rotte_asilo: 'asilomondo', accendersi: 'nottiluci', dighe: 'dighe', guerre: 'guerre', tempeste: 'tempeste', ondate: 'ondate', fumo: 'fumo', fulmini: 'fulmini', neve: 'neve', smog: 'smog', ozono: 'ozono', petrolio: 'petrolio', migrazioni: 'migrazioni', guerra: 'guerra', aurora: 'aurora', satelliti: 'satelliti', partenze: 'partenze', bolidi: 'bolidi',
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class Explorer {
  layer = LAYERS[0];
  year = 2024;
  hours = 0;
  realLight = false;
  clouds = true;
  spin = false;
  /** How the planet is drawn, whatever the layer: as it is, as a relief map, as a line drawing. */
  view: 'real' | 'relief' | 'blueprint' = 'real';
  /** The countries of a statistic raised as prisms. */
  raised = false;
  private open = false;
  private hashAt = 0;

  constructor(private globe: Globe, private director: Director) {
    this.build();
    $('explore-close').addEventListener('click', () => this.toggle(false));
  }

  get isOpen() { return this.open; }

  /** The chapter whose look this layer borrows, for its sound. */
  get chapter(): Chapter | null {
    const id = Object.entries(FROM_CHAPTER).find(([, l]) => l === this.layer.id)?.[0];
    // Statistics without a chapter of their own sound like the other people layers.
    return ALL_CHAPTERS.find((c) => c.id === id) ?? (this.layer.people ? PEOPLE[0] : null);
  }

  private build() {
    this.buildLayers();
    const year = $<HTMLInputElement>('ex-year');
    year.addEventListener('input', () => { this.year = Number(year.value); this.globe.setYear(this.year); this.refresh(); });
    $('ex-play').addEventListener('click', () => this.playYears());
    const hours = $<HTMLInputElement>('ex-hours');
    hours.addEventListener('input', () => { this.hours = Number(hours.value); this.applyTime(); });
    $('ex-now').addEventListener('click', () => { this.hours = 0; hours.value = '0'; this.applyTime(); });
    const toggle = (id: string, key: 'realLight' | 'clouds' | 'spin' | 'raised') => {
      const el = $<HTMLInputElement>(id);
      el.checked = this[key];
      el.addEventListener('change', () => { this[key] = el.checked; this.apply(); });
    };
    toggle('ex-real', 'realLight');
    toggle('ex-clouds', 'clouds');
    toggle('ex-spin', 'spin');
    toggle('ex-raise', 'raised');
    document.querySelectorAll<HTMLButtonElement>('#ex-view button').forEach((b) => b.addEventListener('click', () => {
      this.view = b.dataset.view as Explorer['view'];
      this.apply();
    }));
    $('ex-iss').addEventListener('click', () => this.reachStation());
    $('ex-compare').addEventListener('click', () => this.setComparing(!this.comparing));
    $('swipe-close').addEventListener('click', () => this.setComparing(false));
    const handle = $('swipe-handle');
    handle.addEventListener('pointerdown', (e) => {
      handle.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => this.moveSwipe(ev.clientX);
      const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      e.stopPropagation();
    });
    handle.addEventListener('keydown', (e) => {
      const x = parseFloat($('swipe').style.getPropertyValue('--x')) || innerWidth / 2;
      if (e.key === 'ArrowLeft') this.moveSwipe(x - 30);
      if (e.key === 'ArrowRight') this.moveSwipe(x + 30);
    });
  }

  private buildLayers() {
    const group = (title: string, layers: Layer[]) => {
      const box = document.createElement('div');
      box.className = 'ex-group';
      const head = document.createElement('div');
      head.className = 'ex-title';
      head.textContent = title;
      box.appendChild(head);
      for (const l of layers) {
        const b = document.createElement('button');
        b.className = 'ex-layer';
        b.dataset.layer = l.id;
        b.textContent = t.explore.layers[l.id];
        b.addEventListener('click', () => this.select(l.id));
        box.appendChild(b);
      }
      return box;
    };
    const list = $('ex-layers');
    list.innerHTML = '';
    const g = t.explore.groups;
    list.append(group(g.planet, PLANET), group(g.nature, NATURE_LAYERS), group(g.people, HUMAN), group(g.machine, MACHINE_LAYERS), group(g.money, MONEY_LAYERS), group(g.sky, SKY_LAYERS));
  }

  /** The words follow the language. */
  relabel() {
    this.buildLayers();
    this.refresh();
    this.applyTime();
  }

  /** Open or close the panel; opening during a story leaves the story where it is. */
  toggle(v = !this.open) {
    if (v === this.open) return;
    this.open = v;
    if (!v) this.setComparing(false);
    $('explore').classList.toggle('on', v);
    $('explore').setAttribute('aria-hidden', String(!v));
    document.body.classList.toggle('exploring', v);
    this.globe.rig.setFrameShift(v ? -0.1 : 0.14);
    // The link of a view belongs to the open panel: reloading a story opens the title.
    if (!v) history.replaceState(null, '', location.pathname + location.search);
    if (v) {
      closeCountry();
      const ch = this.director.chapter, framed = this.director.framed;
      if (this.director.playing || ch) {
        const from = ch ? FROM_CHAPTER[ch.id] : null;
        this.director.leave();
        if (from) this.layer = LAYERS.find((l) => l.id === from) ?? this.layer;
      }
      if (this.layer.people && this.globe.year) this.year = Math.round(this.globe.year);
      this.apply();
      // A story may have left the camera low over an ocean, looking at the horizon: here the whole
      // planet has to be in reach, whatever is chosen. A view the visitor chose is left alone.
      const rig = this.globe.rig, to = rig.destination;
      if (framed && !rig.focused && (to.tilt > 30 || to.dist < 0.9)) {
        void rig.flyTo({ lon: rig.lon, lat: Math.max(-50, Math.min(50, rig.lat)), dist: Math.max(to.dist, 2.6) }, 4);
      }
    }
  }

  /** The story starts again: the panel gives way, and the hour is the one of now. */
  leave() {
    this.toggle(false);
    if (this.hours) { this.hours = 0; $<HTMLInputElement>('ex-hours').value = '0'; this.applyTime(); }
  }

  select(id: string) {
    this.setComparing(false);
    // Beside the station there is only sea and sky: any other layer needs the planet.
    const rig = this.globe.rig, s = this.globe.station;
    if (rig.focused && id !== 'stazione') void rig.flyTo({ lon: s.lon, lat: Math.max(-50, Math.min(50, s.lat)), dist: 2.6 }, 4);
    this.layer = LAYERS.find((l) => l.id === id) ?? this.layer;
    this.raised = !!this.layer.look().lift;
    if (this.layer.people) this.year = Math.min(this.year, this.layer.id === 'asilo' ? 2025 : 2024);
    this.apply();
  }

  /** Compose the look from the layer and the switches. */
  apply() {
    const look: Partial<Look> = { ...this.layer.look(), years: null };
    if (this.layer.people) look.year = this.year;
    if (!this.clouds) look.clouds = 0;
    if (this.realLight) { look.sun = 'real'; look.night = Math.max(look.night ?? 0, 0.9); }
    // The view chosen by hand wins over the layer's own; a relief map has no clouds and no night.
    if (this.view !== 'real') {
      look.style = this.view;
      look.clouds = 0;
      if (this.view === 'relief') { look.exag = 45; look.night = 0; look.sun = this.realLight ? 'real' : 'studio'; }
    }
    if (this.raisable()) look.lift = this.raised ? 1 : 0;
    this.globe.setLook(look);
    this.globe.rig.drift = this.spin ? 1.2 : 0;
    this.applyTime();
    this.refresh();
  }

  private applyTime() {
    this.globe.timeOffset = this.hours * 3600e3;
    $('ex-hours-label').textContent = this.hours === 0 ? t.explore.now : `${this.hours > 0 ? '+' : '−'}${num(Math.abs(this.hours), this.hours % 1 ? 2 : 0)} h`;
  }

  private playYears() {
    const last = this.layer.id === 'asilo' ? 2025 : 2024;
    const from = this.year >= last ? this.firstYear() : this.year;
    const look: Partial<Look> = { ...this.globe.currentLook, year: null, years: [from, last], yearSeconds: Math.max(4, (last - from) * 0.3) };
    this.globe.setLook(look);
    this.year = last;
  }

  /** A statistic drawn as coloured countries can stand up as prisms. */
  private raisable() {
    const atlas = this.layer.look().atlas;
    return !!atlas && ATLAS[atlas].fill;
  }

  private firstYear() {
    const FIRST: Record<string, number> = { rete: 1990, cellulari: 1980, ricchezza: 1990, poverta: 1981, asilo: 2000, asilomondo: 2000, foreste: 2001, elettricita: 1990, migranti: 1990, rifugiati: 1990, co2: 1970 };
    return FIRST[this.layer.id] ?? 1960;
  }

  private comparing = false;

  /** Can this layer be split into before and after? */
  private comparable() {
    const look = this.layer.look();
    return (!!this.layer.people && !['foreste', 'asilo', 'asilomondo'].includes(this.layer.id)) || (!!look.data && SERIES.has(look.data));
  }

  /** Before and after, at a line that follows the hand. */
  private setComparing(on: boolean) {
    this.comparing = on;
    $('swipe').classList.toggle('on', on);
    $('ex-compare').classList.toggle('active', on);
    // On a phone the panel covers the planet: it steps aside while the two are compared.
    document.body.classList.toggle('comparing', on);
    if (!on) { this.globe.setCompare(null); return; }
    this.moveSwipe(this.globe.rig.portrait ? innerWidth / 2 : (0.5 + this.globe.rig.frameShift) * innerWidth);
  }

  private moveSwipe(x: number) {
    x = Math.max(80, Math.min(innerWidth - 80, x));
    $('swipe').style.setProperty('--x', `${x}px`);
    const last = this.layer.id === 'asilo' ? 2025 : 2024;
    this.globe.setCompare({ x, from: this.firstYear(), to: last });
    if (this.layer.people) {
      $('swipe-a').textContent = String(this.firstYear());
      $('swipe-b').textContent = String(last);
    } else {
      const f = this.globe.dataFrameTime();
      const fmt = (iso: string) => (f?.cadence === 'year' ? iso.slice(0, 4) : f?.cadence === 'month' ? monthYear(iso) : dayShort(iso));
      $('swipe-a').textContent = f ? fmt(f.first) : '';
      const last = f ? this.globe.lastMeasuredTime() : null;
      $('swipe-b').textContent = last ? fmt(last) : '';
    }
  }

  private reachStation() {
    if (this.layer.id !== 'stazione') this.select('stazione');
    const s = this.globe.station;
    if (s.altKm <= 0) return;
    void this.globe.rig.focusOn(() => ({ pos: s.position, fwd: s.velocity }), { dist: 0.000055, yaw: 28, pitch: 22 }, 10);
  }

  /** How to read the layer: the words of its chapter, and where the data come from. */
  private async note() {
    const layer = this.layer;
    const id = Object.entries(FROM_CHAPTER).find(([, l]) => l === layer.id)?.[0];
    const c = ALL_CHAPTERS.find((ch) => ch.id === id);
    const box = $('ex-note');
    const own = (t.notes as Record<string, { text: string; source: string }>)[layer.id as NoteId];
    if (!c && own) {
      $('ex-note-kind').textContent = t.kinds[OWN_KIND[layer.id as NoteId]];
      $('ex-note-text').textContent = own.text;
      $('ex-note-source').textContent = own.source;
      box.classList.add('on');
      return;
    }
    if (!c) { box.classList.remove('on'); return; }
    const d = await c.detail(this.globe).catch(() => null);
    if (layer !== this.layer) return;
    if (!d) { box.classList.remove('on'); return; } // the words of another layer are not for this one
    $('ex-note-kind').textContent = c.kind ? t.kinds[c.kind] : '';
    $('ex-note-text').textContent = d.text;
    $('ex-note-source').textContent = d.source;
    box.classList.add('on');
  }

  /** Who holds the data of the layer: its own list, its chapter's, or the atlas sources. */
  private credit(): readonly HolderId[] {
    const layer = this.layer;
    if (layer.credit) return layer.credit;
    const id = Object.entries(FROM_CHAPTER).find(([, l]) => l === layer.id)?.[0];
    const c = ALL_CHAPTERS.find((ch) => ch.id === id);
    return c?.credit ?? (layer.people ? ['wdi', 'naturalEarth'] : []);
  }

  private refresh() {
    showCredit($('ex-credit'), this.credit());
    void this.note();
    document.querySelectorAll<HTMLButtonElement>('.ex-layer').forEach((b) => b.classList.toggle('current', b.dataset.layer === this.layer.id));
    $('ex-years').classList.toggle('on', !!this.layer.people);
    $('ex-iss').classList.toggle('on', this.layer.id === 'stazione');
    $('ex-compare').classList.toggle('on', this.comparable());
    $('ex-raise-row').classList.toggle('on', this.raisable());
    $<HTMLInputElement>('ex-raise').checked = this.raised;
    // Relief and lines show the ground with nothing over it: the clouds have no say there.
    $<HTMLInputElement>('ex-clouds').disabled = (this.view === 'real' ? this.layer.look().style ?? 'real' : this.view) !== 'real';
    document.querySelectorAll<HTMLButtonElement>('#ex-view button').forEach((b) => b.classList.toggle('current', b.dataset.view === (this.view === 'real' ? this.layer.look().style ?? 'real' : this.view)));
    if (this.comparing) this.moveSwipe(parseFloat($('swipe').style.getPropertyValue('--x')) || innerWidth / 2);
    $<HTMLInputElement>('ex-year').value = String(this.year);
    const lg = this.layer.legend;
    $('ex-legend').classList.toggle('on', !!lg);
    if (lg) {
      $('ex-legend-title').textContent = lg.title;
      $('ex-legend-bar').style.background = cssGradient(lg.stops);
      $('ex-legend-left').textContent = lg.left;
      $('ex-legend-right').textContent = lg.right;
    }
    legendClasses($('ex-legend'), lg);
  }

  /** Called every frame: the running year, and the link of what is on screen. */
  tick(dt: number) {
    if (!this.open) return;
    // The dates of a series are known once its frames arrive.
    if (this.comparing && !$('swipe-a').textContent) this.moveSwipe(parseFloat($('swipe').style.getPropertyValue('--x')) || innerWidth / 2);
    if (this.layer.people) {
      const y = Math.round(this.globe.year);
      $('ex-year-label').textContent = String(y);
      if (this.globe.yearRunning) $<HTMLInputElement>('ex-year').value = String(y);
    }
    this.hashAt -= dt;
    if (this.hashAt > 0) return;
    this.hashAt = 1;
    const r = this.globe.rig;
    const hash = `#${this.layer.id}/${r.lon.toFixed(2)},${r.lat.toFixed(2)},${r.dist.toFixed(3)}${this.layer.people ? `/${Math.round(this.globe.year)}` : ''}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  /** Restore a shared link: #layer/lon,lat,dist[/year]. */
  restore(hash: string): boolean {
    const m = /^#([a-z0-9]+)(?:\/(-?[\d.]+),(-?[\d.]+),([\d.]+))?(?:\/(\d{4}))?$/.exec(hash);
    const layer = m && LAYERS.find((l) => l.id === m[1]);
    if (!m || !layer) return false;
    this.toggle(true);
    this.setComparing(false);
    this.layer = layer;
    this.raised = !!layer.look().lift;
    if (m[5]) this.year = Math.min(layer.id === 'asilo' ? 2025 : 2024, Math.max(this.firstYear(), Number(m[5])));
    this.apply();
    const [lon, lat, dist] = [Number(m[2]), Number(m[3]), Number(m[4])];
    if (m[2] && [lon, lat, dist].every(Number.isFinite) && dist > 0) void this.globe.rig.flyTo({ lon, lat: Math.max(-85, Math.min(85, lat)), dist }, 3);
    return true;
  }
}
