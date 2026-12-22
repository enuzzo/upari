import type { Globe } from '../engine/globe';
import { lonLatToVec, sunDirection } from '../engine/astro';
import { loadCountries, placeBelow, type Country } from './geo';
import { cssGradient } from '../engine/palettes';
import { legendClasses, type Badge, type Beat, type Chapter } from './chapters';
import { STORIES, type Story } from './stories';
import { showCredit } from './holders';
import { showChart } from './charts';
import { placeFacts } from './place';
import { showProbe } from './probe';
import { parts, readingTime, rollNumber } from './words';
import type { Shot } from '../engine/camera';
import { t, lang } from '../i18n';
import { dayMonthShort, dayShort, monthYear, num, timeUtc } from '../i18n/format';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/** Chapter numerals, 0 → I (stories run past twelve chapters). */
const roman = (i: number) => {
  let n = i + 1, out = '';
  for (const [v, r] of [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as [number, string][]) for (; n >= v; n -= v) out += r;
  return out;
};

/** Chapters are ready within a moment; past this many seconds the story does not wait for them. */
const PATIENCE = 3;
/** Seconds the first shot of a chapter takes to come to rest after the cut. */
const PUSH = 3.4;
const wait = (seconds: number) => new Promise<void>((r) => setTimeout(r, seconds * 1000));
/** How hard a chapter's cut strikes. */
export const FORCE = { none: 0, soft: 0.45, full: 1 } as const;

/** Where the camera already is when a chapter opens, if the chapter does not say: a little
 *  farther out and to the side, so that it is falling towards its first framing. */
const approachTo = (s: Shot): Shot => ({ ...s, lon: s.lon - Math.min(16, 7 * s.dist), lat: s.lat * 0.9, dist: s.dist * 1.42 });

interface Anchor { el: HTMLElement; lon: number; lat: number; alt: number; follow?: 'iss' }

/** Plays the chapters like a documentary: camera, look, narration, timing. */
export class Director {
  index = -1;
  playing = true;
  private elapsed = 0;
  /** Counts the camera choreographies started: a seek starts a new one, the old one stops. */
  private frameRun = 0;
  private token = 0;
  private lineReady = false;
  /** The scenes of the chapter's narration, and those still to be said on the shot of now. */
  private lines: string[] = [];
  private queue: string[] = [];
  private said = '';
  /** The moment (in the chapter's seconds) when the line on screen has been read. */
  private readUntil = 0;
  /** The camera has got to the last shot. */
  private lastShot = false;
  private stopRoll = () => {};
  private anchors: Anchor[] = [];
  private following = false;
  /** The viewer left the chapter (a place search): resuming restarts it. */
  private detour = false;
  /** The chapter's chart is up (some wait for the planet to speak first: `chartAfter`). */
  private chartShown = false;
  private countries: Country[] | null = null;
  story: Story = STORIES[0];
  private telemetryAt = 0;
  private chapterEls: HTMLLIElement[] = [];

  constructor(private globe: Globe) {
    this.buildRail();
    this.buildStories();
    $('next-story').addEventListener('click', () => {
      const next = STORIES[(STORIES.indexOf(this.story) + 1) % STORIES.length];
      this.setStory(next.id);
      void this.go(0);
    });
    $('play-btn').addEventListener('click', () => this.setPlaying(!this.playing));
    $('next-btn').addEventListener('click', () => this.next());
    $('resume-btn').addEventListener('click', () => this.setPlaying(true));
    $('more-btn').addEventListener('click', () => this.openDrawer());
    $('drawer-close').addEventListener('click', () => this.closeDrawer());
    globe.rig.onUserInput = () => {
      if (this.playing) this.setPlaying(false);
      this.following = false;
      globe.rig.drift = 0;
    };
  }

  get chapters(): Chapter[] { return this.story.chapters; }
  get chapter(): Chapter | null { return this.chapters[this.index] ?? null; }

  /** Switch documentary: the rail shows its chapters; call go() to start it. */
  /** Called when the last chapter of a story ends, with the story that would follow. */
  onEnd: (next: Story) => void = () => {};
  /** Called a moment before a chapter's cut and at the cut itself, with its force (0 to 1). */
  onCut: (moment: 'rise' | 'hit' | 'turn', force: number) => void = () => {};

  storyById(id: string) { return STORIES.find((s) => s.id === id) ?? null; }

  setStory(id: string) {
    const story = STORIES.find((s) => s.id === id);
    if (!story || story === this.story) return;
    this.story = story;
    this.index = -1;
    this.buildRail();
    document.querySelectorAll<HTMLButtonElement>('#stories button').forEach((b) => b.classList.toggle('current', b.dataset.story === id));
  }

  private buildStories() {
    const nav = $('stories');
    nav.innerHTML = '';
    for (const s of STORIES) {
      const b = document.createElement('button');
      b.dataset.story = s.id;
      b.textContent = s.title;
      b.classList.toggle('current', s === this.story);
      b.addEventListener('click', () => { this.setStory(s.id); void this.go(0); });
      nav.appendChild(b);
    }
  }

  private buildRail() {
    const ol = $('chapters');
    ol.innerHTML = '';
    // A long story has less room for each name.
    ol.classList.toggle('dense', this.chapters.length > 16);
    $('next-btn').title = `${t.page.nextChapter} (→)`;
    this.chapterEls = [];
    this.chapters.forEach((c, i) => {
      const li = document.createElement('li');
      // The chapter playing gets the room for its whole title; the others show their short name,
      // and the whole title floats above the bar when pointed at.
      li.innerHTML = '<button><span class="bar"><span class="fill"></span></span><i class="knob" aria-hidden="true"></i>'
        + '<span class="num" aria-hidden="true"></span><span class="label"></span><span class="full" aria-hidden="true"></span></button>';
      const button = li.querySelector('button')!;
      button.setAttribute('aria-label', c.title);
      li.querySelector('.num')!.innerHTML = `${roman(i)}<span class="of"> / ${roman(this.chapters.length - 1)}</span>`;
      li.querySelector('.label')!.textContent = t.rail[c.id] ?? c.title;
      li.querySelector('.full')!.textContent = c.title;
      // A click starts the chapter; a drag along its bar moves to that moment of it.
      let down: { x: number; moved: boolean } | null = null;
      const at = (e: PointerEvent) => { const r = button.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
      button.addEventListener('pointerdown', (e) => { down = { x: e.clientX, moved: false }; try { button.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } });
      button.addEventListener('pointermove', (e) => {
        if (!down) return;
        if (Math.abs(e.clientX - down.x) > 4) down.moved = true;
        if (down.moved) { li.classList.add('scrub'); this.progress(li, at(e)); }
      });
      button.addEventListener('pointerup', (e) => {
        const d = down; down = null;
        li.classList.remove('scrub');
        if (d?.moved) { li.dataset.dragged = '1'; void this.goAt(i, at(e)); }
      });
      button.addEventListener('pointercancel', () => { down = null; li.classList.remove('scrub'); });
      button.addEventListener('click', () => { if (li.dataset.dragged) { delete li.dataset.dragged; return; } this.go(i); });
      ol.appendChild(li);
      this.chapterEls.push(li);
    });
  }

  /** The language changed: the same moment, in the new words. */
  relabel() {
    this.buildStories();
    const index = this.index;
    this.buildRail();
    $('play-btn').setAttribute('aria-label', this.playing ? t.page.pause : t.page.resume);
    const c = this.chapter;
    if (!c || index < 0) return;
    this.chapterEls.forEach((li, k) => {
      li.classList.toggle('current', k === index);
      li.classList.toggle('done', k < index);
      this.progress(li, k < index ? 1 : k === index ? Math.min(1, this.elapsed / c.duration) : 0);
    });
    $('cap-kicker').textContent = c.kicker;
    $('cap-kind').textContent = c.kind ? t.kinds[c.kind] : '';
    $('cap-title').textContent = c.title;
    showCredit($('cap-credit'), c.credit);
    this.legend(c);
    if (!this.detour && c.chart && this.chartShown) showChart(c.chart);
    if (!this.detour) showProbe(!!c.probe);
    const token = this.token;
    if (this.lineReady) {
      const k = this.lines.indexOf(this.said);
      void c.narrate(this.globe).catch(() => '').then((text) => {
        if (token !== this.token || !text) return;
        // The same scene in the new words; a line of a shot of its own waits for the next one.
        this.lines = parts(text);
        this.queue = this.queue.length ? this.lines.slice(-this.queue.length) : [];
        if (k >= 0) this.speak(this.lines[Math.min(k, this.lines.length - 1)]);
        else if (this.playing) void this.frame(c, token, Math.max(0.01, this.elapsed));
      });
      void this.hero(c, token, false);
    }
    if (!this.detour) {
      this.clearAnchors();
      if (c.follow === 'iss' && this.lineReady) this.anchorStation();
      void this.pin(c, token);
    }
    if (this.drawerOpen) void this.openDrawer();
    const next = $('next-story');
    if (next.classList.contains('on')) next.querySelector('span')!.textContent = t.page.next(STORIES[(STORIES.indexOf(this.story) + 1) % STORIES.length].title);
  }

  setPlaying(v: boolean) {
    this.playing = v;
    this.showPlaying();
    if (v && this.chapter) {
      // Resuming: back to the chapter's framing, at the moment where it stopped.
      if (this.detour) this.go(this.index);
      else if (this.elapsed > this.chapter.duration - 2 && this.lastShot) this.next();
      else void this.frame(this.chapter, this.token, this.elapsed);
    }
  }

  private showPlaying() {
    const v = this.playing;
    $('play-btn').classList.toggle('paused', !v);
    $('play-btn').setAttribute('aria-label', v ? t.page.pause : t.page.resume);
    document.body.classList.toggle('paused', !v && this.index >= 0);
  }

  /** How far into a chapter its bar and its cursor show. */
  private progress(li: HTMLElement, f: number) {
    (li.querySelector('.fill') as HTMLElement).style.transform = `scaleX(${f})`;
    li.style.setProperty('--p', f.toFixed(4));
  }

  /** Start chapter i at a fraction of its length (a drag along its bar). */
  async goAt(i: number, f: number) {
    if (i !== this.index) {
      await this.go(i);
      for (let k = 0; k < 80 && !this.lineReady; k++) await new Promise((r) => setTimeout(r, 100));
    }
    const c = this.chapter;
    if (c) this.seek(f * c.duration);
  }

  /** Move inside the chapter to second t: the globe's clocks, then the camera from the beat
   *  that holds that moment (a quick flight to its shot, the rest of it, the beats after). */
  seek(t: number) {
    const c = this.chapter;
    if (!c) return;
    t = Math.min(c.duration - 0.5, Math.max(0, t));
    this.globe.shiftClocks(t - this.elapsed);
    this.elapsed = t;
    this.progress(this.chapterEls[this.index], t / c.duration);
    this.lineReady = true;
    this.playing = true;
    this.showPlaying();
    void this.frame(c, this.token, t);
  }

  next() { this.go((this.index + 1) % this.chapters.length); }
  prev() { this.go((this.index - 1 + this.chapters.length) % this.chapters.length); }

  /** Play chapter i. The story cuts to it as a film does: the picture rushes into the dark and the
   *  new scene bursts out of it, already moving, its data uncovered by a wave of light. */
  async go(i: number) {
    const c = this.chapters[i], g = this.globe;
    $('next-story').classList.remove('on');
    const token = ++this.token;
    this.frameRun++;
    this.index = i;
    this.detour = false;
    this.elapsed = 0;
    this.lineReady = false;
    this.lastShot = false;
    this.lines = [];
    this.queue = [];
    this.said = '';
    this.readUntil = 0;
    this.following = false;
    this.closeDrawer();
    this.playing = true;
    this.showPlaying();
    this.chapterEls.forEach((li, k) => {
      li.classList.toggle('current', k === i);
      li.classList.toggle('done', k < i);
      this.progress(li, k < i ? 1 : 0);
    });

    // The old words leave while everything the new scene needs arrives.
    const cap = $('caption');
    cap.classList.add('out');
    cap.classList.remove('slam');
    this.clearAnchors();
    $('legend').classList.remove('on');
    showChart(null);
    showProbe(false);
    const beatsJob = c.beats(g).catch(() => [] as Beat[]), textJob = c.narrate(g).catch(() => '');
    const ready = Promise.all([g.prepare(c.look).catch(() => {}), beatsJob, textJob]);
    await Promise.all([Promise.race([ready, wait(PATIENCE)]), wait(0.34)]);
    const beats = await beatsJob;
    if (token !== this.token) return;

    const force = FORCE[c.impact ?? 'full'];
    const first = beats[0];
    this.onCut('rise', force);
    await g.cut(() => {
      g.setLook({ ...c.look });
      if (!first) return;
      this.shift(first);
      g.rig.cutTo(first.from ?? approachTo(first.shot));
    }, force);
    if (token !== this.token) return;
    this.onCut('hit', force);
    if (first && (c.wave ?? c.look.sun === 'studio')) g.strike(first.shot.lon, first.shot.lat, 0.35 + 0.65 * force);

    this.legend(c);
    this.chartShown = !c.chartAfter;
    if (this.chartShown) showChart(c.chart ?? null);
    showProbe(!!c.probe);
    $('cap-num').textContent = roman(i);
    $('cap-kicker').textContent = c.kicker;
    $('cap-kind').textContent = c.kind ? t.kinds[c.kind] : '';
    // What the planet shows, for screen readers (the narration itself is a live region).
    $('scene').setAttribute('aria-label', `${t.page.globe}. ${c.title}: ${c.kicker}${c.kind ? `, ${t.kinds[c.kind]}` : ''}`);
    $('cap-title').textContent = c.title;
    showCredit($('cap-credit'), c.credit);
    $('cap-line').innerHTML = '';
    $('cap-hero').hidden = true;
    void cap.offsetWidth;
    cap.classList.toggle('slam', force > 0);
    cap.classList.remove('out', 'hidden');

    void this.frame(c, token, 0, beats);
    this.lines = parts(await textJob);
    if (token !== this.token) return;
    // The scenes that no shot claims follow one another on the first.
    const claimed = new Set(beats.map((b) => b.part));
    this.queue = this.lines.filter((_, k) => k > 0 && !claimed.has(k));
    this.speak(this.lines[0] ?? '');
    this.lineReady = true;
    void this.hero(c, token, force > 0);
    if (c.follow === 'iss') this.anchorStation();
    void this.pin(c, token);
    void this.badges(c, token);
    void this.ahead(i, token);
  }

  /** What the next chapter needs comes in while this one plays, so that its cut is clean. */
  private async ahead(i: number, token: number) {
    await wait(2.5);
    const next = this.chapters[i + 1];
    if (token !== this.token || !next) return;
    await this.globe.prepare(next.look).catch(() => {});
    if (token === this.token) await next.narrate(this.globe).catch(() => '');
  }

  /** The figure of the chapter, large, its digits rolling into place. */
  private async hero(c: Chapter, token: number, roll: boolean) {
    const el = $('cap-hero');
    this.stopRoll();
    if (c.hero === undefined) { el.hidden = true; return; }
    const f = (await c.detail(this.globe).catch(() => null))?.facts.at(c.hero);
    if (token !== this.token) return;
    el.hidden = !f;
    if (!f) return;
    el.querySelector('span')!.textContent = f.label;
    if (roll) this.stopRoll = rollNumber(el.querySelector('b')!, f.value);
    else el.querySelector('b')!.textContent = f.value;
  }

  /** The planet where the shot wants it on screen. */
  private shift(b: Beat) {
    if (this.drawerOpen) return;
    this.globe.rig.setFrameShift((this.globe.rig.portrait ? b.portraitShift : b.frameShift) ?? 0.14);
  }

  /** The labels a chapter puts on the globe. */
  private async badges(c: Chapter, token: number) {
    const list = await c.badges?.(this.globe).catch(() => []) ?? [];
    if (token !== this.token) return;
    for (const b of list) this.addBadge(b);
  }

  private addBadge(b: Badge) {
    const el = document.createElement('div');
    const title = document.createElement('b'), small = document.createElement('small');
    title.textContent = b.title;
    small.textContent = b.sub;
    el.append(title, small);
    this.addAnchor(b.lon, b.lat, b.altKm, el.innerHTML);
  }

  /** Camera choreography for a chapter. */
  private async frame(c: Chapter, token: number, from = 0, ready?: Beat[]) {
    const run = ++this.frameRun, rig = this.globe.rig;
    const beats = ready ?? await c.beats(this.globe).catch(() => [] as Beat[]);
    if (token !== this.token || run !== this.frameRun) return;
    const live = () => token === this.token && run === this.frameRun && this.playing;
    const flight = (b: Beat, k: number) => b.seconds ?? (k === 0 || b.from ? PUSH : 4);
    // Starting later (a seek, a pause): skip the beats already over, counting each flight and
    // hold as written, and enter the current one by a quick flight.
    let t = 0, skip = 0, holdLeft = -1;
    if (from > 0) {
      const claimed = new Set(beats.map((b) => b.part));
      const free = this.lines.filter((_, k) => k === 0 || !claimed.has(k));
      let n = 0;
      for (let at = 0; n < free.length - 1 && (at += readingTime(free[n])) <= from;) n++;
      let line = free[n] ?? '', rest = free.slice(n + 1);
      for (; skip < beats.length; skip++) {
        const b = beats[skip], fly = flight(b, skip), hold = b.hold ?? 0;
        const own = b.say ?? (b.part !== undefined ? this.lines[b.part] : undefined);
        if (own) { line = own; rest = []; }
        if (t + fly + hold > from) { holdLeft = Math.min(hold, t + fly + hold - from); break; }
        t += fly + hold;
        if (b.look && skip < beats.length - 1) this.globe.setLook({ ...c.look, ...b.look }, !!b.keep);
      }
      if (skip >= beats.length) skip = beats.length - 1;
      this.lastShot = false;
      this.queue = rest;
      if (line && line !== this.said) this.speak(line);
    }
    for (const [k, beat] of beats.entries()) {
      if (k < skip) continue;
      const b = this.staged(c, beats[k - 1], beat);
      const entering = k === skip && from > 0;
      rig.drift = 0;
      const look = () => { if (b.look) this.globe.setLook({ ...c.look, ...b.look }, !!b.keep); };
      if (b.from && k > 0 && !entering) {
        // A cut inside the chapter: the same scene from another place, lighter than the one that opened it.
        const force = FORCE[c.impact ?? 'full'] * 0.5;
        if (b.clear || b.badges) this.clearAnchors();
        await this.globe.cut(() => { look(); this.shift(b); rig.cutTo(b.from!); }, force, true);
        if (!live()) return;
        this.onCut('turn', force);
      } else {
        look();
        if (b.clear || b.badges) this.clearAnchors();
        this.shift(b);
      }
      const said = b.say ?? (b.part !== undefined ? this.lines[b.part] : undefined);
      if (said && !entering) { this.queue = []; this.speak(said); }
      for (const badge of b.badges ?? []) this.addBadge(badge);
      await rig.flyTo(b.shot, entering ? 1.2 : flight(b, k), !entering && (k === 0 || !!b.from));
      if (!live()) return;
      rig.drift = b.drift ?? 0;
      if (k === beats.length - 1 && !b.hold) break;
      // A shot stays as long as it was given, and never less than its words need.
      const hold = entering && holdLeft >= 0 ? holdLeft : b.hold ?? 0;
      this.following = !!b.follow;
      const until = this.elapsed + hold;
      while (this.elapsed < until || this.reading) {
        await wait(0.12);
        if (!live()) return;
      }
      this.following = false;
    }
    if (c.follow === 'iss') this.following = true;
    if (c.approach === 'iss' && this.globe.station.altKm > 0) {
      const s = this.globe.station;
      // About 350 m behind and above the station, with the Earth rolling by underneath.
      await rig.focusOn(() => ({ pos: s.position, fwd: s.velocity }), { dist: 0.000055, yaw: 28, pitch: 22 }, 7);
      if (!live()) return;
      const last = await c.arrive?.(this.globe).catch(() => '');
      if (last && token === this.token) this.speak(last);
    }
    this.lastShot = true;
  }

  /** A close shot in another part of the world is cut to, not flown to: only the wide ones that
   *  close a chapter pull back in one movement, and the sober chapters never cut. */
  private staged(c: Chapter, before: Beat | undefined, b: Beat): Beat {
    if (!before || b.from || c.impact === 'none' || b.shot.dist > 3.3 || before.shot.dist > 8) return b;
    const away = lonLatToVec(before.shot.lon, before.shot.lat).angleTo(lonLatToVec(b.shot.lon, b.shot.lat));
    return away > 0.75 ? { ...b, from: approachTo(b.shot), seconds: PUSH } : b;
  }

  /** The words on screen still need time, or others of the same shot are waiting. */
  private get reading() { return this.lineReady && (this.queue.length > 0 || this.elapsed < this.readUntil); }

  private speak(text: string) {
    this.said = text;
    this.readUntil = this.elapsed + readingTime(text);
    const el = $('cap-line');
    el.innerHTML = '';
    // Chinese and Japanese have no spaces: the words come from the segmenter.
    const words = /^(zh|ja)$/.test(lang) && 'Segmenter' in Intl
      ? Array.from(new Intl.Segmenter(t.lang.locale, { granularity: 'word' }).segment(text), (s) => s.segment)
      : text.split(/(\s+)/);
    let k = 0;
    for (const w of words) {
      if (/^\s+$/.test(w)) { el.appendChild(document.createTextNode(' ')); continue; }
      const s = document.createElement('span');
      s.className = 'w';
      s.textContent = w;
      el.appendChild(s);
      const delay = 90 + k++ * 38;
      setTimeout(() => s.classList.add('on'), delay);
    }
  }

  private legend(c: Chapter) {
    const lg = $('legend');
    if (!c.legend) { lg.classList.remove('on'); return; }
    $('legend-title').textContent = c.legend.title;
    $('legend-bar').style.background = cssGradient(c.legend.stops);
    $('legend-left').textContent = c.legend.left;
    $('legend-right').textContent = c.legend.right;
    legendClasses(lg, c.legend);
    lg.classList.add('on');
  }

  private async pin(c: Chapter, token: number) {
    if (!c.pin) return;
    const p = await c.pin(this.globe).catch(() => null);
    if (!p || token !== this.token) return;
    this.globe.setLook({ ...c.look, pin: { lon: p.lon, lat: p.lat } }, true);
    setTimeout(() => {
      if (token !== this.token) return;
      const el = document.createElement('div');
      el.innerHTML = '<b></b><small></small>';
      el.querySelector('b')!.textContent = p.label;
      el.querySelector('small')!.textContent = p.sub;
      this.addAnchor(p.lon, p.lat, 0, el.innerHTML);
    }, 1400);
  }

  /** Leave the story where it is, for free exploration; resuming restarts the chapter. */
  leave() {
    if (this.playing) this.setPlaying(false);
    if (!this.chapter) return;
    this.detour = true;
    this.following = false;
    this.clearAnchors();
    $('legend').classList.remove('on');
    $('caption').classList.add('hidden');
    showChart(null);
    showProbe(false);
  }

  /** Leave the story to show a place the viewer looked for. */
  showPlace(lon: number, lat: number, name: string, context: string) {
    this.setPlaying(false);
    this.detour = true;
    this.following = false;
    this.clearAnchors();
    $('legend').classList.remove('on');
    $('caption').classList.add('hidden');
    showChart(null);
    showProbe(false);
    this.globe.setLook({ sun: 'real', clouds: 1, night: 1, pin: { lon, lat } });
    const el = document.createElement('div');
    const b = document.createElement('b'), small = document.createElement('small');
    b.textContent = name;
    small.textContent = context;
    el.append(b, small);
    // The place now: solar time, sunrise and sunset, wind and sea, from the layers at hand.
    const token = this.token;
    const facts = placeFacts(this.globe, lon, lat).catch(() => []);
    setTimeout(async () => {
      for (const line of await facts) {
        const i = document.createElement('i');
        i.className = 'a-fact';
        i.textContent = line;
        el.appendChild(i);
      }
      if (token === this.token && this.detour) this.addAnchor(lon, lat, 0, el.innerHTML);
    }, 900);
  }

  private anchorStation() {
    const s = this.globe.station;
    const el = document.createElement('div');
    el.innerHTML = '<b></b><small></small>';
    el.querySelector('b')!.textContent = t.station.name;
    this.addAnchor(s.lon, s.lat, s.altKm, el.innerHTML, 'iss');
  }

  private addAnchor(lon: number, lat: number, alt: number, html: string, follow?: 'iss') {
    const el = document.createElement('div');
    el.className = 'anchor';
    el.innerHTML = `<div class="a-in">${html}</div>`;
    el.style.opacity = '0';
    $('anchors').appendChild(el);
    requestAnimationFrame(() => (el.style.opacity = '1'));
    this.anchors.push({ el, lon, lat, alt, follow });
  }

  private clearAnchors() {
    for (const a of this.anchors) {
      a.el.style.opacity = '0';
      setTimeout(() => a.el.remove(), 900);
    }
    this.anchors = [];
  }

  async openDrawer() {
    const c = this.chapter;
    if (!c) return;
    const d = await c.detail(this.globe).catch(() => null);
    if (!d) return;
    $('drawer-kicker').textContent = `${roman(this.index)} · ${c.kicker}`;
    $('drawer-title').textContent = c.title;
    $('drawer-facts').innerHTML = '';
    for (const f of d.facts) {
      const el = document.createElement('div');
      el.className = 'fact';
      el.innerHTML = '<b></b><span></span>';
      el.querySelector('b')!.textContent = f.value;
      el.querySelector('span')!.textContent = f.label;
      $('drawer-facts').appendChild(el);
    }
    $('drawer-text').textContent = d.text;
    $('drawer-source').textContent = d.source;
    showCredit($('drawer-credit'), c.credit);
    $('drawer').classList.add('on');
    $('drawer').setAttribute('aria-hidden', 'false');
    document.body.classList.add('reading');
    this.globe.rig.setFrameShift(-0.12);
    if (this.playing) this.setPlaying(false);
  }

  closeDrawer() {
    if (!$('drawer').classList.contains('on')) return;
    $('drawer').classList.remove('on');
    $('drawer').setAttribute('aria-hidden', 'true');
    document.body.classList.remove('reading');
    this.globe.rig.setFrameShift(0.14);
  }

  get drawerOpen() { return $('drawer').classList.contains('on'); }

  /** The station's live numbers, beside the narration. */
  private telemetry(c: Chapter | null, dt: number) {
    const panel = $('telemetry');
    const show = c?.telemetry === 'iss' && this.lineReady && !this.drawerOpen && this.globe.station.altKm > 0;
    panel.classList.toggle('on', show);
    if (!show) return;
    this.telemetryAt -= dt;
    if (this.telemetryAt > 0) return;
    this.telemetryAt = 0.5;
    if (!this.countries) void loadCountries().then((c) => { this.countries = c; }).catch(() => {});
    const s = this.globe.station, now = this.globe.now;
    const light = s.daylight(now, (d) => sunDirection(d));
    const set = (id: string, v: string) => { const el = $(id); if (el.textContent !== v) el.textContent = v; };
    const w = t.station, k = t.compass;
    set('tm-alt', `${num(s.altKm)} ${t.units.km}`);
    set('tm-speed', `${num(s.speedKmh)} ${t.units.kmh}`);
    set('tm-below', placeBelow(this.countries, s.lon, s.lat));
    const min = light && Number.isFinite(light.minutes) ? num(Math.round(light.minutes)) : null;
    set('tm-light', !light ? '' : `${light.day ? w.day : w.night}${min ? ` · ${light.day ? w.sunsetIn(min) : w.sunriseIn(min)}` : ''}`);
    set('tm-pos', `${num(Math.abs(s.lat), 1)}° ${s.lat >= 0 ? k.N : k.S} · ${num(Math.abs(s.lon), 1)}° ${s.lon >= 0 ? k.E : k.W}`);
    set('tm-orbit', w.orbitOfDay(Math.floor(s.orbitsToday(now)) + 1));
  }

  tick(dt: number) {
    const c = this.chapter;
    if (c && this.playing && this.lineReady && !this.drawerOpen) {
      this.elapsed += dt;
      if (this.queue.length && this.elapsed >= this.readUntil) this.speak(this.queue.shift()!);
      if (c.chart && !this.chartShown && !this.detour && this.elapsed >= (c.chartAfter ?? 0)) { this.chartShown = true; showChart(c.chart); }
      const li = this.chapterEls[this.index];
      if (!li.classList.contains('scrub')) this.progress(li, Math.min(1, this.elapsed / c.duration));
      // The chapter ends when its time is over, its last shot has come and its words have been read;
      // a language that needs more words gets the seconds for them.
      const over = this.elapsed - c.duration;
      if (over >= 0 && ((this.lastShot && !this.reading) || over > 25)) {
        if (this.index === this.chapters.length - 1) {
          // The end: leave the viewer free to explore, and offer the next story.
          this.setPlaying(false);
          const next = STORIES[(STORIES.indexOf(this.story) + 1) % STORIES.length];
          if (next !== this.story) {
            $('next-story').querySelector('span')!.textContent = t.page.next(next.title);
            $('next-story').classList.add('on');
          }
          document.getElementById('hint')!.classList.add('on');
          setTimeout(() => document.getElementById('hint')!.classList.remove('on'), 7000);
          this.onEnd(next);
        } else this.next();
      }
    }

    // Follow the station across the sky.
    const s = this.globe.station;
    if (this.following && c?.follow === 'iss' && !this.globe.rig.busy && s.altKm > 0) {
      const rig = this.globe.rig;
      let dLon = s.lon - rig.lon;
      if (dLon > 180) dLon -= 360;
      if (dLon < -180) dLon += 360;
      const k = 1 - Math.exp(-dt * 1.5);
      rig.lon += dLon * k;
      rig.lat += (s.lat - rig.lat) * k;
      rig.drift = 0;
    }

    // Labels pinned to places.
    for (const a of this.anchors) {
      if (a.follow === 'iss') {
        a.lon = s.lon; a.lat = s.lat; a.alt = s.altKm;
        const small = a.el.querySelector('small');
        if (small && s.altKm > 0) small.textContent = `${num(s.altKm)} ${t.units.km} · ${num(s.speedKmh)} ${t.units.kmh}`;
      }
      const v = lonLatToVec(a.lon, a.lat, 1 + a.alt / 6371);
      const p = this.globe.screenOf(v);
      a.el.style.transform = `translate(${p.x}px, ${Math.max(76, p.y)}px)`;
      // Near the right edge the words go on the other side of the point, so they stay on screen.
      const w = (a.el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
      a.el.classList.toggle('left', p.x > innerWidth * 0.76 || p.x + 44 + w > innerWidth - 12);
      // Within about 50 km the station itself is on screen: the label would sit on it.
      const onTop = a.follow === 'iss' && s.range < 0.008;
      a.el.style.visibility = p.visible && !onTop ? 'visible' : 'hidden';
    }

    this.telemetry(c, dt);

    const frame = c?.clock === 'data' ? this.globe.dataFrameTime() : null;
    const dc = $('data-clock');
    const run = c?.clock === 'year' ? this.globe.yearRunning : null;
    const ring = c?.clock === 'rings' ? this.globe.ringYear : null;
    const replay = c?.clock === 'replay' && c.replay ? this.globe.spotProgress() : null;
    const lapse = c?.clock === 'lapse' ? this.globe.timeOffset : null;
    const pulse = c?.clock === 'pulse' ? this.globe.pulseCount : null;
    dc.classList.toggle('plain', !!pulse);
    // Over the planet, wherever the framing puts it.
    dc.style.setProperty('--globe-x', this.globe.rig.portrait ? '50%' : `${((0.5 + this.globe.rig.frameShift) * 100).toFixed(2)}%`);
    if (pulse) {
      // The people added to the world since the chapter began: born, died, and the difference.
      const more = pulse.born - pulse.died;
      $('data-time').textContent = `${more < 0 ? '−' : '+'}${num(Math.abs(more))}`;
      $('data-from').textContent = t.saldo.born(num(pulse.born));
      $('data-to').textContent = t.saldo.died(num(pulse.died));
      dc.classList.add('on');
    } else if (run) {
      $('data-time').textContent = String(Math.round(this.globe.year));
      $('data-from').textContent = String(run.from);
      $('data-to').textContent = String(run.to);
      $('data-dot').style.left = `${(((this.globe.year - run.from) / Math.max(1, run.to - run.from)) * 100).toFixed(2)}%`;
      dc.classList.add('on');
    } else if (ring) {
      $('data-time').textContent = String(ring.year);
      $('data-from').textContent = String(ring.from);
      $('data-to').textContent = String(ring.to);
      $('data-dot').style.left = `${(((ring.year - ring.from) / Math.max(1, ring.to - ring.from)) * 100).toFixed(2)}%`;
      dc.classList.add('on');
    } else if (lapse != null) {
      // The planet's clock, a day ahead of now at most.
      const start = new Date(Date.now()).toISOString(), at = this.globe.now.toISOString();
      $('data-time').textContent = `${dayMonthShort(at)} · ${timeUtc(at)} UTC`;
      $('data-from').textContent = `${timeUtc(start)} UTC`;
      $('data-to').textContent = '+24 h';
      $('data-dot').style.left = `${Math.min(100, (lapse / 864e5) * 100).toFixed(2)}%`;
      dc.classList.add('on');
    } else if (replay != null) {
      const [from, to] = c!.replay!;
      $('data-time').textContent = String(Math.round(from + replay * (to - from)));
      $('data-from').textContent = String(from);
      $('data-to').textContent = String(to);
      $('data-dot').style.left = `${(replay * 100).toFixed(2)}%`;
      dc.classList.add('on');
    } else if (frame) {
      const time = frame.time;
      const fmt = (iso: string) => (frame.cadence === 'hour' ? `${timeUtc(iso)} UTC` : frame.cadence === 'year' ? iso.slice(0, 4) : frame.cadence === 'month' ? monthYear(iso) : dayShort(iso));
      $('data-time').textContent = frame.cadence === 'year' ? time.slice(0, 4) : frame.cadence === 'month' ? monthYear(time)
        : frame.cadence === 'day' ? dayShort(time)
        : `${dayMonthShort(time)} · ${timeUtc(time)} UTC`;
      $('data-from').textContent = fmt(frame.first);
      $('data-to').textContent = fmt(frame.last);
      $('data-dot').style.left = `${(this.globe.dataFrameProgress() * 100).toFixed(2)}%`;
      dc.classList.add('on');
    } else dc.classList.remove('on');
  }
}
