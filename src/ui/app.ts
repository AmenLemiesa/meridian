import { Globe } from '../globe/globe';
import { MediaStore } from '../media/store';
import { loadPlaces, placesReady, placeAt } from '../story/places';
import { buildStory } from '../story/build';
import { scan, filesFromDrop, filesFromInput, type Found } from '../ingest/scan';
import type { Story, Stop, Photo } from '../model/types';
import { h, $, wait } from './dom';
import { icons } from './icons';
import * as F from './format';
import { km } from '../globe/geo';

type ViewName = 'welcome' | 'reading' | 'overview' | 'story' | 'end';
type Pos = { stop: number; photo: number };

const BASE = new URL('./', location.href).href;
const SPEEDS = [3000, 5000, 8000];

export class App {
  globe: Globe;
  media = new MediaStore(BASE);
  story?: Story;
  view: ViewName = 'welcome';
  pos: Pos = { stop: 0, photo: 0 };
  playing = false;
  speed = 1;
  private root = $('#app')!;
  private layer?: HTMLElement;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private zoneAt?: (lat: number, lng: number) => string | undefined;
  private playTimer = 0;
  private navToken = 0;
  private live = h('div', { class: 'sr', 'aria-live': 'polite' });
  private idleTimer = 0;
  private credits: { file: string; title: string; author: string; license: string; url: string }[] = [];
  private sampleMode = false;
  private photoById = new Map<number, Photo>();
  private lastSunMs = Date.now();
  private test = new URLSearchParams(location.search).has('test');
  private ingestCtl?: AbortController;
  private chapterTimer = 0;
  private clockToken = 0;
  private placeStop = -1;
  private sampleCtl?: AbortController;
  private reframeAfterFlight = false;
  /** A stop-to-stop flight is under way (not just a camera re-aim at the current stop). */
  private hopping() { return this.globe.flying && this.placeStop !== this.story?.stops[this.pos.stop]?.id; }

  constructor(canvas: HTMLCanvasElement) {
    this.globe = new Globe(canvas, { lowPower: (navigator.hardwareConcurrency ?? 8) <= 4 && matchMedia('(pointer: coarse)').matches });
    this.globe.reducedMotion = this.reduced;
    document.body.append(this.live);
    let wasNarrow = this.narrow();
    const fit = () => {
      this.globe.resize(innerWidth, innerHeight);
      if (this.view === 'story') {
        this.brand(!this.narrow());
        this.layoutFrame();
        if (wasNarrow !== this.narrow()) {
          if (this.hopping()) this.reframeAfterFlight = true;
          else { const f = this.storyFrame(); this.globe.flyTo({ dist: f.dist, tilt: f.tilt }, { frameX: f.frameX, frameY: f.frameY, instant: true }); }
        }
      } else if (wasNarrow !== this.narrow()) {
        if (this.view === 'overview' && this.story) this.frameOverview(600);
        else if (this.view === 'end' && this.story) this.frameEnd(600);
        else if (this.view === 'welcome') this.frameWelcome(true);
      }
      wasNarrow = this.narrow();
    };
    fit();
    let reframeT = 0;
    const reframe = () => {
      if (this.view === 'overview' && this.story) this.frameOverview(500);
      else if (this.view === 'end' && this.story) this.frameEnd(500);
      else if (this.view === 'welcome') this.frameWelcome(true);
      else if (this.view === 'story' && this.hopping()) this.reframeAfterFlight = true;
      else if (this.view === 'story' && this.story) {
        const st = this.story.stops[this.pos.stop], f = this.storyFrame();
        if (st) this.globe.flyTo({ lat: st.lat, lng: st.lng, dist: f.dist, tilt: f.tilt }, { frameX: f.frameX, frameY: f.frameY, maxMs: 500, minMs: 250 });
      }
      if (this.view === 'story' && this.story) {
        const st = this.story.stops[this.pos.stop], ph = st && this.photoById.get(st.photos[this.pos.photo]);
        if (st && ph && this.placeStop === st.id) this.renderPlace(st, ph); else this.fitPlaceName();
      }
    };
    window.addEventListener('resize', () => { fit(); clearTimeout(reframeT); reframeT = window.setTimeout(reframe, 150); });
    this.globe.on('pick', (i) => this.onPick(i));
    this.globe.on('interact', () => { if (this.playing) this.pause(); this.hoverEl?.remove(); this.hoverEl = undefined; });
    this.globe.on('hover', (i) => this.onHover(i));
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('pointerdown', () => { try { window.focus(); } catch { /* sandboxed */ } }, { once: true });
    window.addEventListener('pointermove', () => this.wake(), { passive: true });
    this.bindDrop();
  }

  async boot() {
    const g = this.globe;
    const tzLng = (-new Date().getTimezoneOffset() / 60) * 15;
    g.view = { lat: 18, lng: tzLng - 25, dist: 3.4, tilt: 0 };
    // Today, at the hour when the day/night line crosses the visible face of the globe.
    const today = Math.floor(Date.now() / 86400000) * 86400000;
    g.setSun(today + ((((12 - (tzLng - 25 + 55) / 15) % 24) + 24) % 24) * 3600e3);
    const texturesReady = new Promise<void>((res) => g.loadTextures(BASE + 'earth', res).catch(() => res()));
    // Sharp close-up tiles (src/globe/tiles.ts); without earth/tiles/tiles.json the base globe stays.
    void g.loadTiles(BASE + 'earth/tiles');
    g.loadBorders(BASE + 'data/borders.b64.txt');
    loadPlaces(BASE + 'data/places.b64.txt').catch((e) => console.warn('places', e));
    import('@photostructure/tz-lookup').then((m) => { const f = (m.default ?? m) as unknown as (a: number, b: number) => string; this.zoneAt = (a, b) => { try { return f(a, b); } catch { return undefined; } }; }).catch(() => {});
    this.showWelcome();
    await texturesReady;
    document.body.classList.add('ready');
    (window as unknown as { __meridian: unknown }).__meridian = this;
  }

  // ───────────────────────── Views

  private setLayer(name: ViewName, el: HTMLElement) {
    this.view = name;
    this.layer?.remove();
    this.layer = el;
    this.root.append(el);
    document.body.dataset.view = name;
    this.hoverEl?.remove(); this.hoverEl = undefined;
    const head = el.querySelector<HTMLElement>('h1, h2');
    const active = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive;
    if (head && active && name !== 'story' && name !== 'reading') { head.tabIndex = -1; head.focus({ preventScroll: true }); }
  }

  private frameWelcome(instant: boolean) {
    const narrow = this.narrow();
    // Squarer windows: pull the globe back and right so it clears the text.
    const k = Math.max(0, Math.min(1, (1.6 - innerWidth / innerHeight) / 0.3));
    this.globe.flyTo({ dist: narrow ? 3.9 : 3.35 + 0.55 * k, tilt: 0 }, { frameX: narrow ? 0 : 0.24 + 0.06 * k, frameY: narrow ? -0.16 : 0, instant });
  }

  showWelcome() {
    this.stop();
    const g = this.globe;
    g.setPins([]);
    g.autoRotate = 2.2;
    this.frameWelcome(this.view === 'welcome' && !this.layer);
    const folder = h('input', { type: 'file', webkitdirectory: true, multiple: true, 'aria-label': 'Choose a folder of photos' });
    const coarseP = matchMedia('(pointer: coarse)').matches;
    const pick = h('input', { type: 'file', multiple: true, accept: 'image/*,.heic,.heif,.HEIC', 'aria-label': coarseP ? 'Choose photos' : 'Pick photos' });
    folder.addEventListener('change', () => folder.files?.length && this.ingest(filesFromInput(folder.files)));
    pick.addEventListener('change', () => pick.files?.length && this.ingest(filesFromInput(pick.files)));
    const coarse = matchMedia('(pointer: coarse)').matches;
    const el = h('section', { class: 'welcome', 'aria-label': 'Welcome' },
      h('div', { class: 'copy' },
        h('p', { class: 'eyebrow rise', style: { '--i': 0 } }, 'A story told on the globe'),
        h('h1', { class: 'display rise', style: { '--i': 1 }, html: 'Every photo<br>has a <em>place.</em>' }),
        h('p', { class: 'lede rise', style: { '--i': 2 } }, 'Choose a folder of photos. Meridian reads where and when each one was taken, then flies you through the story, stop by stop.'),
        h('div', { class: 'actions rise', style: { '--i': 3 } },
          coarse
            ? h('label', { class: 'btn primary' }, h('span', { html: icons.photos }), 'Choose photos', pick)
            : h('label', { class: 'btn primary' }, h('span', { html: icons.folder }), 'Choose a folder', folder),
          coarse ? null : h('label', { class: 'btn' }, 'Pick photos', pick),
        ),
        h('button', { class: 'btn quiet sample rise', style: { '--i': 4 }, onclick: () => this.playSample() }, h('span', { html: icons.play }), 'Or play the sample trip'),
        h('p', { class: 'privacy rise', style: { '--i': 5 } }, 'Your photos never leave this device. Nothing is uploaded.'),
        h('button', { class: 'credits-link rise', style: { '--i': 6 }, onclick: () => this.showCredits() }, 'Credits'),
        coarse ? null : h('p', { class: 'hint rise', style: { '--i': 6 } }, 'You can also drop a folder anywhere. iPhone HEIC photos work.'),
      ),
    );
    this.setLayer('welcome', el);
    this.brand(true);
  }

  private brand(show: boolean) {
    let b = $('.brand');
    if (!b) {
      b = h('button', { class: 'brand', style: { background: 'none', border: 0, padding: 0 }, 'aria-label': 'Meridian, back to start', onclick: () => { if (this.view !== 'welcome') this.reset(); } }, h('span', { class: 'mark' }), 'Meridian');
      document.body.insertBefore(b, this.root);
    }
    b.hidden = !show;
  }

  private reset() {
    this.ingestCtl?.abort();
    this.sampleCtl?.abort();
    this.stop();
    this.media.clear();
    this.story = undefined;
    this.showWelcome();
  }

  // ───────────────────────── Reading

  private async ingest(found: Found[], sample = false) {
    if (!sample) this.sampleCtl?.abort();
    this.stop();
    this.media.clear();
    this.sampleMode = sample;
    this.ingestCtl?.abort();
    const ctl = (this.ingestCtl = new AbortController());
    const g = this.globe;
    g.autoRotate = 1.2;
    g.flyTo({ dist: 3.3, tilt: 0 }, { frameX: 0, frameY: -0.06 });
    const count = h('div', { class: 'count', text: '0' });
    const fill = h('i');
    const sub = h('div', { class: 'sub', text: 'Looking through your folder…' });
    this.setLayer('reading', h('section', { class: 'reading fade-in', role: 'status' }, count, h('div', { class: 'bar' }, fill), sub));
    const located: { lat: number; lng: number }[] = [];
    let lastPins = 0;
    const res = await scan(found, (p) => {
      count.textContent = F.n(p.read);
      fill.style.width = `${(p.read / Math.max(1, p.total)) * 100}%`;
      sub.textContent = `Reading ${F.n(p.read)} of ${F.n(p.total)} · ${F.plural(p.located, 'place')} found`;
      if (p.latest?.meta.lat !== undefined) located.push({ lat: p.latest.meta.lat, lng: p.latest.meta.lng! });
      const now = performance.now();
      if (now - lastPins > 250 && located.length) { lastPins = now; g.setPins(dedupePins(located)); g.setProgress(-1, -1); }
    }, (a, b) => this.zoneAt?.(a, b), ctl.signal);
    if (ctl.signal.aborted) return;
    if (!res.photos.length) {
      sub.textContent = res.videos ? `Meridian plays photos, and this folder has ${F.plural(res.videos, 'video')} only.` : 'No photos were found here. Meridian reads JPEG, HEIC, PNG and WebP.';
      count.textContent = '0';
      this.layer!.append(h('div', { style: { display: 'flex', justifyContent: 'center', gap: '10px', marginTop: '6px' } }, h('button', { class: 'btn', onclick: () => this.showWelcome() }, 'Choose another folder')));
      return;
    }
    sub.textContent = 'Building your story…';
    for (let i = 0; i < 40 && !placesReady(); i++) await wait(100);
    if (ctl.signal.aborted) return;
    const story = buildStory(res.photos);
    story.stats.videos += res.videos;
    story.stats.unreadable = res.skipped;
    this.story = story;
    this.photoById = new Map(story.photos.map((p) => [p.id, p]));
    this.showOverview();
  }

  private async fetchSample(signal: AbortSignal): Promise<Found[]> {
    const man = await (await fetch(BASE + 'sample/manifest.json', { signal })).json() as { files: { file: string; title: string; author: string; license: string; url: string; modified?: number }[] };
    this.credits = man.files;
    let done = 0;
    const count = $('.reading .count'), sub = $('.reading .sub');
    return Promise.all(man.files.map(async (f) => {
      const b = await (await fetch(BASE + 'sample/' + f.file, { signal })).blob();
      done++;
      if (count) count.textContent = String(done);
      if (sub) sub.textContent = `Opening the sample trip · ${done} of ${man.files.length}`;
      return { file: new File([b], f.file, { type: b.type, lastModified: f.modified ?? Date.now() }), path: 'sample/' + f.file };
    }));
  }

  async playSample() {
    this.sampleCtl?.abort();
    const ctl = (this.sampleCtl = new AbortController());
    this.setLayer('reading', h('section', { class: 'reading fade-in', role: 'status' }, h('div', { class: 'count', text: '0' }), h('div', { class: 'bar' }, h('i')), h('div', { class: 'sub', text: 'Opening the sample trip…' })));
    try {
      const found = await this.fetchSample(ctl.signal);
      if (ctl.signal.aborted) return;
      await this.ingest(found, true);
    } catch (e) {
      if (ctl.signal.aborted) return;
      console.warn(e);
      this.toast('The sample trip could not be opened here.');
      this.showWelcome();
    }
  }

  // ───────────────────────── Overview

  private frameOverview(maxMs: number) {
    const s = this.story!;
    const narrow = this.narrow();
    const fit = fitView(s.stops);
    // On wide screens the globe sits in the space right of the text column (matches .overview in app.css).
    const W = innerWidth, side = !narrow && W < 761, colR = side ? W * 0.58 : Math.max(470, Math.min(580, W * 0.32));
    const short = innerHeight <= 560;
    const dist = narrow ? Math.max(fit.dist, discDist()) : Math.max(fit.dist, short ? 3.6 : 0, side ? 5.2 : 0, (3.7 * innerHeight) / (W - colR));
    this.globe.flyTo({ ...fit, dist, tilt: 0 }, { frameX: narrow ? 0 : (colR + W) / 2 / W - 0.5, frameY: narrow ? -0.22 : 0, maxMs });
    return fit;
  }

  showOverview() {
    const s = this.story!;
    this.stop();
    this.brand(true);
    const g = this.globe;
    g.autoRotate = 0;
    g.setPins(s.stops.map((st) => ({ lat: st.lat, lng: st.lng, inferred: st.inferred, weight: Math.min(1, Math.sqrt(st.photos.length) / 6) })));
    g.setProgress(-1, -1);
    g.showRouteAll(0.35);
    const fit = this.frameOverview(2600);
    // Light the journey: the sun of the middle of the story, at mid-afternoon over the route's centre.
    const mid = s.stops.length ? s.stops[Math.floor(s.stops.length / 2)].start : Date.now();
    const day = Math.floor(mid / 86400000) * 86400000;
    g.setSun(day + ((((15 - fit.lng / 15) % 24) + 24) % 24) * 3600e3);
    const first = s.photos.filter((p) => !p.hidden).reduce((a, p) => Math.min(a, p.utc), Infinity);
    const last = s.photos.filter((p) => !p.hidden).reduce((a, p) => Math.max(a, p.utc), -Infinity);
    const title = storyTitle(s);
    const list = h('ol', { class: 'chapters', 'aria-label': 'Chapters' },
      ...s.chapters.map((c, i) => h('li', {},
        h('button', { onclick: () => this.startStory(c.stops[0]), 'aria-label': `Chapter ${i + 1}: ${c.title}, ${c.subtitle}` },
          h('span', { class: 'num', text: String(i + 1).padStart(2, '0') }),
          h('span', { class: 'name', text: c.title }),
          h('span', { class: 'when', text: F.dateShort(c.start, s.stops[c.stops[0]].offsetMin) }),
        ))));
    const st = s.stats;
    const stats = h('div', { class: 'stats eyebrow' },
      h('span', {}, h('b', { text: F.n(st.shown) }), st.shown === 1 ? 'photo' : 'photos'),
      h('span', {}, h('b', { text: F.n(st.places) }), st.places === 1 ? 'place' : 'places'),
      st.countries ? h('span', { class: 'countries' }, h('b', { text: F.n(st.countries) }), st.countries === 1 ? 'country' : 'countries') : null,
      st.km > 30 ? h('span', {}, h('b', { text: F.n(st.km) }), 'km') : null,
      h('span', {}, h('b', { text: F.n(st.days) }), st.days === 1 ? 'day' : 'days'),
    );
    const notes: HTMLElement[] = [];
    const exact = s.photos.filter((p) => !p.hidden && p.confidence === 'exact').length;
    if (!exact) notes.push(h('div', { class: 'notice' }, h('b', { text: 'These photos have no locations.' }), h('span', { text: 'The story still plays in time order. Photos chosen from the iPhone photo picker lose their locations: pick them from the Files app, or copy the originals to a computer first.' })));
    else if (st.noGps) notes.push(h('div', { class: 'notice eyebrow', style: { textTransform: 'none', letterSpacing: 0, fontFamily: 'var(--sans)', fontSize: '13px' } }, `${F.plural(st.noGps, 'photo')} had no location, so Meridian placed ${st.noGps === 1 ? 'it' : 'them'} from the photos taken around the same time.`));
    const skipped = st.hidden + st.unreadable;
    let ri = 3;
    const rise = (el: HTMLElement | null) => { if (el) { el.classList.add('rise'); el.style.setProperty('--i', String(ri++)); } return el; };
    const side = h('div', { class: 'side' },
      h('div', { class: 'title' },
        h('p', { class: 'eyebrow rise', style: { '--i': 0 }, text: Number.isFinite(first) ? F.dateRange(first, last, s.stops[0]?.offsetMin) : '' }),
        h('h1', { class: 'display rise', style: { '--i': 1 }, text: title }),
        h('div', { class: 'rise', style: { '--i': 2 } }, stats),
      ),
      h('div', { class: 'actions rise', style: { '--i': 3 } },
        h('button', { class: 'btn primary', onclick: () => this.startStory(0) }, h('span', { html: icons.play }), 'Begin the story'),
        h('button', { class: 'btn quiet', onclick: () => this.reset() }, 'Choose another folder'),
      ),
      ...notes.map(rise),
      rise(h('div', { class: 'list-wrap', style: { minHeight: 0, display: 'flex', flexDirection: 'column' } }, list)),
      skipped ? rise(h('p', { class: 'eyebrow', style: { textTransform: 'none', letterSpacing: '0.01em', color: 'var(--ink-3)' }, text: skippedLine(st) })) : null,
      rise(h('button', { class: 'btn quiet', style: { alignSelf: 'flex-start', height: '36px' }, onclick: () => this.showCredits() }, this.sampleMode ? 'Photo credits' : 'Credits')),
    );
    this.setLayer('overview', h('section', { class: 'overview', 'aria-label': 'Your story' }, side));
    this.say(`${title}. ${st.places} places, ${st.shown} photos.`);
  }

  // ───────────────────────── Story

  private frame?: HTMLElement;
  private imgs: HTMLImageElement[] = [];
  private placeEl?: HTMLElement;
  private trackEl?: HTMLElement;
  private filmEl?: HTMLElement;
  private chapterEl?: HTMLElement;
  private clockEl?: HTMLElement;
  private playBtn?: HTMLButtonElement;
  private posEl?: HTMLElement;
  private tipEl?: HTMLElement;

  startStory(stopIdx = 0) {
    const s = this.story!;
    if (!s.stops.length) return;
    this.brand(!this.narrow());
    this.imgs = [h('img', { alt: '', decoding: 'async', draggable: 'false' }), h('img', { alt: '', decoding: 'async', draggable: 'false' }), h('img', { alt: '', class: 'ph', draggable: 'false' })];
    this.frame = h('div', { class: 'frame out', role: 'img', tabindex: '-1', 'aria-label': 'Photo' }, this.imgs[2], this.imgs[0], this.imgs[1],
      h('div', { class: 'caption' }, h('span', { class: 'eyebrow cap-a' }), h('span', { class: 'eyebrow cap-b' })), h('div', { class: 'spinner' }));
    this.bindFrame(this.frame);
    this.placeEl = h('div', { class: 'place out', 'aria-hidden': 'true' });
    this.chapterEl = h('div', { class: 'chapter-card', 'aria-hidden': 'true' }, h('div'));
    this.clockEl = h('div', { class: 'clock', 'aria-hidden': 'true' });
    this.playBtn = h('button', { class: 'play', 'aria-label': 'Play', html: icons.play, onclick: () => this.togglePlay() });
    this.posEl = h('span', { class: 'pos' });
    this.trackEl = h('div', { class: 'track', role: 'slider', tabindex: '0', 'aria-label': 'Story timeline', 'aria-valuemin': '1', 'aria-valuemax': String(s.stops.length) });
    this.tipEl = h('div', { class: 'tip' }, h('img', { alt: '' }), h('span'));
    this.filmEl = h('div', { class: 'film', role: 'group', 'aria-label': 'Photos at this stop' });
    this.filmEl.inert = true;
    const fsOk = document.fullscreenEnabled;
    const bar = h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Story controls' },
      h('div', { class: 'left' }, this.playBtn,
        h('button', { class: 'icon-btn', 'aria-label': 'Previous photo', html: icons.prev, onclick: () => this.prev() }),
        h('button', { class: 'icon-btn', 'aria-label': 'Next photo', html: icons.next, onclick: () => this.next() })),
      this.trackEl,
      h('div', { class: 'right' }, this.posEl,
        h('button', { class: 'icon-btn hide-sm', 'aria-label': 'Photos at this stop', title: 'Photos at this stop', html: icons.grid, onclick: () => this.toggleFilm() }),
        h('button', { class: 'icon-btn', 'aria-label': 'Whole journey', title: 'Whole journey (O)', html: icons.globe, onclick: () => this.showOverview() }),
        fsOk ? h('button', { class: 'icon-btn hide-sm fs', 'aria-label': 'Full screen', title: 'Full screen (F)', html: icons.expand, onclick: () => this.toggleFullscreen() }) : null,
        matchMedia('(pointer: coarse)').matches ? null : h('button', { class: 'icon-btn hide-sm', 'aria-label': 'Keyboard shortcuts', title: 'Shortcuts (?)', html: icons.keys, onclick: () => this.showKeys() })));
    this.trackEl.append(h('div', { class: 'rail' }), h('div', { class: 'fill' }), this.tipEl);
    s.stops.forEach((st, i) => {
      const t = h('i', { class: 'tick' + (i > 0 && st.chapter !== s.stops[i - 1].chapter ? ' ch' : '') });
      t.style.left = `${this.trackX(i) * 100}%`;
      t.dataset.i = String(i);
      this.trackEl!.append(t);
    });
    this.bindTrack(this.trackEl);
    this.setLayer('story', h('section', { class: 'story', 'aria-label': 'Story' }, this.chapterEl, this.placeEl, h('div', { class: 'stage' }, this.frame), this.clockEl, this.filmEl, bar));
    this.globe.showRouteAll(0);
    const active = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive;
    if (active) this.frame.focus({ preventScroll: true });
    this.pos = { stop: -1, photo: 0 };
    this.placeStop = -1;
    const firstPhoto = this.photoById.get(s.stops[stopIdx].photos[0]);
    this.lastSunMs = firstPhoto ? firstPhoto.utc - 6 * 3600e3 : Date.now();
    this.goStop(stopIdx, 0);
  }

  private trackX(i: number) {
    const n = this.story!.stops.length;
    return n <= 1 ? 0.5 : i / (n - 1);
  }

  /** Portrait-style layout: matches the phone media queries in app.css. */
  private narrow() {
    const w = innerWidth, h = innerHeight, r = w / h;
    return r <= 0.8 || (w < 761 && h > 500 && !(h <= 560 && r >= 1.3));
  }

  /** Camera framing while photos are on screen: the place glows under its name, the limb as a horizon. */
  private storyFrame() {
    // Far enough back that the Earth map stays sharp behind the photo.
    if (this.narrow()) return { frameX: 0, frameY: 0.06, dist: 1.7, tilt: 0.42 };
    // Put the place under the middle of the text column, whatever the window width.
    const W = innerWidth;
    const gutter = Math.max(24, Math.min(80, W * 0.05));
    const px = gutter + Math.min(W * 0.28, 400) * 0.5;
    return { frameX: px / W - 0.5, frameY: innerHeight < 340 ? 0.38 : innerHeight <= 560 ? 0.41 : 0.36, dist: 1.5, tilt: 0.55 };
  }

  async goStop(i: number, photo = 0, opts: { quick?: boolean } = {}) {
    const s = this.story;
    if (!s) return;
    i = Math.max(0, Math.min(s.stops.length - 1, i));
    if (this.view !== 'story' || !this.frame?.isConnected) { this.startStory(i); return; }
    i = Math.max(0, Math.min(s.stops.length - 1, i));
    clearTimeout(this.playTimer);
    const token = ++this.navToken;
    const stop = s.stops[i];
    const prevStop = this.pos.stop >= 0 ? s.stops[this.pos.stop] : undefined;
    const g = this.globe;
    const first = this.photoById.get(stop.photos[photo] ?? stop.photos[0])!;
    const fr = this.storyFrame();
    const unknown = stop.photos.every((id) => this.photoById.get(id)?.confidence === 'unplaced');
    const same = (prevStop && km({ lat: prevStop.lat, lng: prevStop.lng }, stop) < 5) || (unknown && !!prevStop);
    this.pos = { stop: i, photo };
    this.updateBar();
    if (this.filmEl?.classList.contains('on')) this.updateFilm();
    this.media.focus(this.upcoming(8));
    void this.media.display(first, this.displayEdge(first), 0).catch(() => {});
    g.setProgress(unknown ? -1 : i, i);
    if (same) {
      this.runClock(this.lastSunMs, first.utc, 500, stop.offsetMin);
      g.sweepSun(this.lastSunMs, first.utc, 500);
      this.lastSunMs = first.utc;
      this.renderPlace(stop, first);
      await this.showPhoto(token);
      return;
    }
    this.globe.cancelGroup('nav');
    // Leave the current photo, fly, and land.
    this.frame?.classList.add('out');
    this.placeEl?.classList.add('out');
    const newChapter = !prevStop || prevStop.chapter !== stop.chapter;
    const quick = opts.quick || this.reduced;
    const maxMs = quick ? 650 : this.playing ? 4500 : 2600;
    const minMs = quick ? 350 : 1100;
    const to = { lat: stop.lat, lng: stop.lng, dist: fr.dist, tilt: fr.tilt };
    const dur = g.flightDuration(to, maxMs, minMs);
    g.drawHop(i, dur * 0.8);
    const fromMs = this.lastSunMs;
    const toMs = first.utc;
    g.sweepSun(fromMs, toMs, dur);
    this.lastSunMs = toMs;
    this.runClock(fromMs, toMs, dur, stop.offsetMin);
    if (newChapter && (!quick || this.reduced)) this.showChapter(stop.chapter, Math.max(dur, this.reduced ? 1600 : 0));
    // While flying only the globe and the clock are on screen.
    this.frame?.classList.add('away');
    const landed = await g.flyTo(to, { maxMs, minMs, frameX: fr.frameX, frameY: fr.frameY });
    if (token !== this.navToken) return;
    if (this.reframeAfterFlight) {
      this.reframeAfterFlight = false;
      const f = this.storyFrame();
      void g.flyTo({ lat: stop.lat, lng: stop.lng, dist: f.dist, tilt: f.tilt }, { frameX: f.frameX, frameY: f.frameY, maxMs: 600, minMs: 300 });
    }
    // A drag or scroll can cut the flight short: still show this stop, wherever the camera is.
    if (landed) g.ripple(stop);
    this.renderPlace(stop, first);
    // A filmstrip pick during the flight: carry the clock and sun on to that photo.
    const picked = this.photoById.get(stop.photos[this.pos.photo]);
    if (picked && picked !== first && picked.utc !== first.utc) {
      this.runClock(first.utc, picked.utc, 450, picked.offsetMin);
      g.sweepSun(first.utc, picked.utc, 450);
      this.lastSunMs = picked.utc;
    }
    this.say(`Stop ${i + 1} of ${s.stops.length}. ${stop.place?.label ?? 'Unknown place'}, ${F.dateShort(stop.start, stop.offsetMin)}.`);
    await this.showPhoto(token);
  }

  private upcoming(n: number): number[] {
    const s = this.story!;
    const out: number[] = [];
    let { stop, photo } = this.pos;
    while (out.length < n && stop < s.stops.length) {
      const st = s.stops[stop];
      if (photo < st.photos.length) { out.push(st.photos[photo]); photo++; }
      else { stop++; photo = 0; }
    }
    const back = s.stops[this.pos.stop]?.photos[this.pos.photo - 1];
    if (back !== undefined) out.splice(1, 0, back);
    return out;
  }

  private displayEdge(p: Photo) {
    const stage = $('.stage');
    const r = stage?.getBoundingClientRect() ?? { width: innerWidth, height: innerHeight };
    const dpr = Math.min(2, devicePixelRatio || 1);
    const a = p.aspect || 1.5;
    const w = Math.min(r.width, r.height * a), hgt = w / a;
    return Math.min(3072, Math.ceil(Math.max(w, hgt) * dpr / 128) * 128);
  }

  private renderPlace(stop: Stop, p: Photo) {
    const s = this.story!;
    this.placeStop = stop.id;
    const ch = s.chapters[stop.chapter];
    const el = this.placeEl!;
    const unknown = !stop.place && stop.photos.every((id) => this.photoById.get(id)?.confidence === 'unplaced');
    const name = stop.place ? stop.place.name : unknown ? 'Place unknown' : 'Somewhere';
    const near = stop.place && stop.place.km > 18 && stop.place.km <= 40;
    const where = stop.place ? (stop.place.region ?? stop.place.country) : '';
    el.replaceChildren(
      h('p', { class: 'eyebrow chapter', text: `${String(stop.chapter + 1).padStart(2, '0')}\u00a0·\u00a0${ch.title === name ? ch.subtitle.split(' · ')[0] : ch.title.startsWith(name + ', ') ? ch.title.slice(name.length + 2) : ch.title}` }),
      h('h2', {}, near ? h('span', { class: 'near', text: 'near' }) : null, name),
      h('p', { class: 'when', text: `${where && where !== name ? where + ', ' : ''}${F.dateRange(stop.start, stop.end, stop.offsetMin, innerHeight <= 560 && (innerWidth / innerHeight >= 1.3 || innerWidth < 600))}` }),
      h('div', { class: 'meta eyebrow' }, unknown ? null : h('span', { text: F.coords(stop.lat, stop.lng) }), h('span', { text: F.plural(stop.photos.length, 'photo') })),
      ...(stop.inferred && !unknown ? [h('span', { class: 'est', title: 'None of these photos had a location, so the place comes from photos taken around the same time.', text: 'Place estimated from nearby photos' })] : []),
    );
    void p;
    this.fitPlaceName();
    requestAnimationFrame(() => el.classList.remove('out'));
  }

  /** Never break a place name mid-word: shrink it until its longest word fits the column. */
  private fitPlaceName(waitFont = true) {
    const h2 = this.placeEl?.querySelector('h2') as HTMLElement | null;
    if (!h2) return;
    h2.style.fontSize = '';
    h2.style.overflowWrap = 'normal';
    let fs = parseFloat(getComputedStyle(h2).fontSize);
    for (let k = 0; k < 4 && h2.scrollWidth > h2.clientWidth + 1 && fs > 18; k++) {
      fs = Math.max(18, Math.floor(((fs * h2.clientWidth) / h2.scrollWidth) * 10) / 10);
      h2.style.fontSize = `${fs}px`;
    }
    // Only a name too long even at the floor may wrap inside a word.
    if (h2.scrollWidth > h2.clientWidth + 1) h2.style.overflowWrap = '';
    // A font subset for accented letters may still be loading: fit again once it arrives.
    const font = getComputedStyle(h2).font, text = h2.textContent ?? '';
    if (waitFont && !document.fonts.check(font, text)) void document.fonts.load(font, text).then(() => { if (h2.isConnected) this.fitPlaceName(false); }).catch(() => {});
  }

  private async showPhoto(token: number) {
    const s = this.story!;
    const stop = s.stops[this.pos.stop];
    const p = this.photoById.get(stop.photos[this.pos.photo])!;
    if (this.placeStop !== this.pos.stop) this.renderPlace(stop, p);
    this.updateBar();
    this.updateFilm();
    this.layoutFrame(p);
    const frame = this.frame!;
    const [a, b, ph] = this.imgs;
    const showing = a.classList.contains('top') ? a : b.classList.contains('top') ? b : a.classList.contains('on') ? a : b.classList.contains('on') ? b : undefined;
    const next = showing === a ? b : a;
    const arriving = frame.classList.contains('away') || frame.classList.contains('out');
    if (arriving) { a.classList.remove('on', 'top'); b.classList.remove('on', 'top'); }
    const quick = this.media.peekDisplay(p.id);
    if (!quick) {
      const thumb = this.media.peekThumb(p.id)?.url;
      const t = thumb ?? this.media.placeholder(p);
      const rot: Record<number, string> = { 3: 'rotate(180deg)', 6: 'rotate(90deg)', 8: 'rotate(-90deg)' };
      ph.style.rotate = !thumb && p.meta.orientation ? (rot[p.meta.orientation] ?? '').replace('rotate(', '').replace(')', '') : '';
      if (t) { ph.src = t; ph.classList.add('on'); } else ph.classList.remove('on');
      frame.classList.add('loading');
    }
    // Coming in from a flight: wait for the photo (briefly) so the old one never shows beside the new place.
    let revealT = 0;
    if (arriving) revealT = window.setTimeout(() => { if (token === this.navToken) frame.classList.remove('out', 'away'); }, 900);
    else frame.classList.remove('out', 'away');
    frame.setAttribute('aria-label', `Photo ${this.pos.photo + 1} of ${stop.photos.length} at ${stop.place?.label ?? 'an unknown place'}, ${F.dateLong(p.utc, p.offsetMin)}`);
    $('.cap-a', frame)!.textContent = `${F.time(p.utc, p.offsetMin)} · ${F.stamp(p.utc, p.offsetMin)}`;
    $('.cap-b', frame)!.textContent = p.confidence === 'exact' ? F.coords(p.lat!, p.lng!) : p.confidence === 'unplaced' ? 'Place unknown' : 'Place estimated';
    this.media.focus(this.upcoming(8), stop.photos.slice(0, 40));
    let img: { url: string };
    try {
      img = await this.media.display(p, this.displayEdge(p), 0);
    } catch {
      if (token !== this.navToken) return;
      this.showFail(p, token);
      return;
    }
    if (token !== this.navToken) return;
    frame.querySelector('.fail')?.remove();
    next.src = img.url;
    try { await next.decode(); } catch {
      if (token !== this.navToken) return;
      if (next.complete && next.naturalWidth) { /* a spurious rejection: the image is fine */ } else {
      this.media.failed.add(p.id);
      this.showFail(p, token);
      return;
      }
    }
    if (token !== this.navToken) return;
    next.classList.remove('kb');
    void next.offsetWidth;
    if (!this.reduced) {
      const kx = (Math.random() - 0.5) * 2.4, ky = (Math.random() - 0.5) * 1.6;
      next.style.setProperty('--kx', `${kx}%`); next.style.setProperty('--ky', `${ky}%`);
      next.style.setProperty('--kb', `${(this.playing ? this.dwell(stop) : 9000) + 1400}ms`);
      next.classList.add('kb');
    }
    next.classList.add('on', 'top');
    showing?.classList.remove('top');
    if (arriving) { clearTimeout(revealT); setTimeout(() => { if (token === this.navToken) frame.classList.remove('out', 'away'); }, 120); }
    frame.classList.remove('loading');
    setTimeout(() => {
      if (token !== this.navToken) return;
      ph.classList.remove('on');
      if (showing && showing !== next) showing.classList.remove('on');
    }, 760);
    // Warm up what comes next.
    const light = this.media.onMainThread;
    for (const id of this.upcoming(light ? 2 : 4).slice(1)) { const q = this.photoById.get(id)!; this.media.display(q, this.displayEdge(q), 1).catch(() => {}); }
    if (!light) for (const id of stop.photos.slice(0, 30)) this.media.thumb(this.photoById.get(id)!, 20).catch(() => {});
    this.schedule();
  }

  private showFail(p: Photo, token: number) {
    const frame = this.frame!;
    for (const im of this.imgs) im.classList.remove('on', 'top');
    frame.classList.remove('loading', 'out', 'away');
    frame.querySelector('.fail')?.remove();
    frame.append(h('div', { class: 'fail', text: `This photo couldn't be opened (${p.name}).` }));
    void token;
    this.schedule();
  }

  private layoutFrame(p?: Photo) {
    const s = this.story;
    if (!s || !this.frame) return;
    const stop = s.stops[this.pos.stop];
    p ??= this.photoById.get(stop?.photos[this.pos.photo]);
    if (!p) return;
    const stageEl = $('.stage');
    if (!stageEl) return;
    const stage = stageEl.getBoundingClientRect();
    const a = p.aspect || 1.5;
    let w = stage.width, hh = w / a;
    if (hh > stage.height) { hh = stage.height; w = hh * a; }
    this.frame.style.width = `${Math.round(w)}px`;
    this.frame.style.height = `${Math.round(hh)}px`;
  }

  private dwell(stop: Stop) {
    const base = SPEEDS[this.speed];
    return stop.photos.length > 12 ? Math.max(2200, base * 0.55) : stop.photos.length > 6 ? base * 0.75 : base;
  }

  private schedule() {
    clearTimeout(this.playTimer);
    if (!this.playing || this.test) return;
    const stop = this.story!.stops[this.pos.stop];
    this.playTimer = window.setTimeout(() => this.advance(true), this.dwell(stop));
  }

  /** In Play, very full stops show a selection; clicking through shows every photo. */
  private advance(auto: boolean) {
    const s = this.story!;
    const stop = s.stops[this.pos.stop];
    let nextPhoto = this.pos.photo + 1;
    if (auto && stop.photos.length > 14) {
      const step = stop.photos.length / 12;
      nextPhoto = Math.ceil((Math.floor(this.pos.photo / step) + 1) * step);
    }
    if (nextPhoto < stop.photos.length) { this.goPhoto(nextPhoto); return; }
    if (this.pos.stop + 1 < s.stops.length) { this.goStop(this.pos.stop + 1, 0); return; }
    this.showEnd();
  }

  next() { if (this.globe.flying) { this.globe.finishFlight(); return; } this.advance(false); }
  prev() {
    if (this.globe.flying) { this.globe.finishFlight(); return; }
    const s = this.story!;
    if (this.pos.photo > 0) this.goPhoto(this.pos.photo - 1);
    else if (this.pos.stop > 0) this.goStop(this.pos.stop - 1, s.stops[this.pos.stop - 1].photos.length - 1, { quick: this.globe.flying });
  }
  nextStop() { if (this.pos.stop + 1 < this.story!.stops.length) this.goStop(this.pos.stop + 1, 0, { quick: this.globe.flying }); else this.showEnd(); }
  prevStop() { this.goStop(this.pos.stop - (this.pos.photo > 0 ? 0 : 1), 0, { quick: this.globe.flying }); }

  goPhoto(i: number) {
    clearTimeout(this.playTimer);
    if (this.hopping()) {
      // Land first; the arriving stop shows photo i (the strip may still show the previous stop).
      const n = this.story!.stops[this.pos.stop]?.photos.length ?? 1;
      this.pos.photo = Math.max(0, Math.min(n - 1, i));
      this.globe.finishFlight();
      return;
    }
    if (this.globe.flying) this.globe.finishFlight(); // a re-aim at this stop: settle it and carry on
    const token = ++this.navToken;
    const s = this.story!;
    const st = s.stops[this.pos.stop];
    const prev = this.photoById.get(st.photos[this.pos.photo]);
    this.pos.photo = i;
    const p = this.photoById.get(st.photos[i]);
    if (prev && p && prev.utc !== p.utc) {
      this.runClock(prev.utc, p.utc, 450, p.offsetMin);
      this.globe.sweepSun(prev.utc, p.utc, 450);
      this.lastSunMs = p.utc;
    }
    this.showPhoto(token);
  }

  togglePlay() { this.playing ? this.pause() : this.play(); }
  play() {
    if (this.view !== 'story') { this.startStory(0); }
    this.playing = true;
    this.playBtn!.innerHTML = icons.pause;
    this.playBtn!.setAttribute('aria-label', 'Pause');
    this.schedule();
    this.wake();
  }
  pause() {
    this.playing = false;
    clearTimeout(this.playTimer);
    if (this.playBtn) { this.playBtn.innerHTML = icons.play; this.playBtn.setAttribute('aria-label', 'Play'); }
    this.wake();
  }
  private stop() {
    this.navToken++;
    this.clockToken++;
    this.pause();
    this.globe.cancelFlight();
    this.globe.cancelGroup('nav');
    clearTimeout(this.chapterTimer);
    $('.film')?.remove();
    document.body.classList.remove('idle');
  }

  private updateBar() {
    const s = this.story!;
    const { stop, photo } = this.pos;
    const st = s.stops[stop];
    if (!this.trackEl || !st) return;
    const n = s.stops.length;
    const x0 = this.trackX(stop), x1 = n > 1 ? this.trackX(Math.min(n - 1, stop + 1)) : 1;
    const within = st.photos.length > 1 ? photo / (st.photos.length - 1) : 1;
    ($('.fill', this.trackEl) as HTMLElement).style.width = `${(x0 + (stop + 1 < n ? (x1 - x0) * within * 0.6 : 0)) * 100}%`;
    for (const t of this.trackEl.querySelectorAll<HTMLElement>('.tick')) {
      const i = +t.dataset.i!;
      t.classList.toggle('seen', i < stop);
      t.classList.toggle('cur', i === stop);
    }
    this.trackEl.setAttribute('aria-valuenow', String(stop + 1));
    this.trackEl.setAttribute('aria-valuetext', `Stop ${stop + 1} of ${n}, ${st.place?.label ?? ''}`);
    this.posEl!.textContent = `${String(photo + 1).padStart(2, '0')} / ${String(st.photos.length).padStart(2, '0')}`;
  }

  private updateFilm() {
    const f = this.filmEl;
    if (!f || !f.classList.contains('on')) return;
    const st = this.story!.stops[this.pos.stop];
    if (f.dataset.stop !== String(this.pos.stop)) {
      f.dataset.stop = String(this.pos.stop);
      f.replaceChildren(...st.photos.map((id, i) => {
        const p = this.photoById.get(id)!;
        const img = h('img', { alt: '', loading: 'lazy' });
        const t = this.media.peekThumb(id);
        if (t) img.src = t.url; else this.media.thumb(p, 15).then((x) => (img.src = x.url)).catch(() => {});
        return h('button', { 'aria-label': `Photo ${i + 1}, ${F.time(p.utc, p.offsetMin)}`, onclick: () => this.goPhoto(i) }, img);
      }));
    }
    [...f.children].forEach((b, i) => { b.classList.toggle('cur', i === this.pos.photo); b.setAttribute('aria-current', String(i === this.pos.photo)); });
    (f.children[this.pos.photo] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: this.reduced ? 'auto' : 'smooth' });
  }

  private toggleFilm(force?: boolean) {
    const f = this.filmEl!;
    f.classList.toggle('on', force);
    f.inert = !f.classList.contains('on');
    f.dataset.stop = '';
    this.updateFilm();
    this.layoutFrame();
  }

  private showChapter(i: number, dur: number) {
    const s = this.story!;
    const c = s.chapters[i];
    const el = this.chapterEl!;
    el.firstElementChild!.replaceChildren(
      h('p', { class: 'eyebrow', text: `Chapter ${i + 1} of ${s.chapters.length}` }),
      h('h2', { class: 'display', text: c.title }),
      h('p', { class: 'lede', style: { margin: '0 auto', fontFamily: 'var(--serif)', fontStyle: 'italic' }, text: c.subtitle }),
    );
    el.classList.add('on');
    clearTimeout(this.chapterTimer);
    this.chapterTimer = window.setTimeout(() => el.classList.remove('on'), Math.max(1200, dur - 500));
  }

  /** The date counter at the top runs from the last photo's day to the next while we fly. */
  private runClock(from: number, to: number, dur: number, off?: number) {
    const el = this.clockEl;
    if (!el) return;
    const t0 = performance.now();
    const tok = ++this.clockToken;
    const step = (now: number) => {
      if (tok !== this.clockToken) return;
      const t = Math.min(1, (now - t0) / Math.max(1, dur));
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      el.textContent = `${F.stamp(from + (to - from) * e, off)}  ·  ${F.time(from + (to - from) * e, off).toUpperCase()}`;
      if (t < 1 && this.view === 'story') requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private frameEnd(maxMs: number) {
    const fv = fitView(this.story!.stops);
    this.globe.flyTo({ ...fv, dist: this.narrow() ? Math.max(fv.dist, discDist()) : Math.min(4.2, fv.dist * 1.3), tilt: 0 }, { frameX: 0, frameY: this.narrow() ? 0.16 : innerHeight <= 560 ? 0.42 : 0.3, maxMs });
  }

  showEnd() {
    const s = this.story!;
    this.stop();
    const g = this.globe;
    g.setProgress(-1, -1);
    this.frameEnd(3000);
    g.autoRotate = 0;
    const st = s.stats;
    this.setLayer('end', h('section', { class: 'end' }, h('div', { class: 'fade-in' },
      h('p', { class: 'eyebrow', text: 'The end, for now' }),
      h('h2', { class: 'display', text: storyTitle(s) }),
      h('div', { class: 'stats eyebrow' },
        h('span', {}, h('b', { text: F.n(st.shown) }), 'photos'), h('span', {}, h('b', { text: F.n(st.places) }), 'places'),
        st.km > 30 ? h('span', {}, h('b', { text: F.n(st.km) }), 'km') : null,
        h('span', {}, h('b', { text: F.n(st.days) }), st.days === 1 ? 'day' : 'days')),
      h('div', { class: 'actions', style: { display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' } },
        h('button', { class: 'btn primary', onclick: () => this.startStory(0) }, h('span', { html: icons.replay }), 'Start again'),
        h('button', { class: 'btn', onclick: () => this.showOverview() }, 'See the whole journey'),
        h('button', { class: 'btn quiet', onclick: () => this.reset() }, 'Choose another folder')),
    )));
  }

  // ───────────────────────── Input

  private bindFrame(frame: HTMLElement) {
    let sx = 0, sy = 0, st = 0;
    frame.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; st = performance.now(); });
    frame.addEventListener('pointerup', (e) => {
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) && performance.now() - st < 600) { dx < 0 ? this.next() : this.prev(); return; }
      if (Math.abs(dx) + Math.abs(dy) > 10) return;
      const r = frame.getBoundingClientRect();
      (e.clientX - r.left) < r.width * 0.3 ? this.prev() : this.next();
    });
  }

  private bindTrack(t: HTMLElement) {
    const at = (x: number) => {
      const r = t.getBoundingClientRect();
      const n = this.story!.stops.length;
      return Math.max(0, Math.min(n - 1, Math.round(((x - r.left) / r.width) * (n - 1))));
    };
    let dragging = false, target = -1;
    t.addEventListener('pointerdown', (e) => { dragging = true; t.setPointerCapture(e.pointerId); target = at(e.clientX); this.tip(target); this.navToken++; clearTimeout(this.playTimer); this.globe.cancelFlight(); });
    t.addEventListener('pointermove', (e) => {
      const i = at(e.clientX);
      this.tip(i);
      if (dragging && i !== target) {
        target = i;
        const st = this.story!.stops[i];
        this.globe.flyTo({ lat: st.lat, lng: st.lng }, { instant: true });
      }
    });
    t.addEventListener('pointerleave', () => { if (!dragging) this.tip(-1); });
    const end = () => { if (dragging) { dragging = false; this.tip(-1); this.goStop(target, 0, { quick: true }); } };
    t.addEventListener('pointerup', end);
    t.addEventListener('pointercancel', end);
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); this.nextStop(); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); this.prevStop(); }
      if (e.key === 'Home') { e.preventDefault(); this.goStop(0); }
      if (e.key === 'End') { e.preventDefault(); this.goStop(this.story!.stops.length - 1); }
    });
  }

  private tip(i: number) {
    const tip = this.tipEl!;
    if (i < 0) { tip.classList.remove('on'); return; }
    const s = this.story!;
    const st = s.stops[i];
    tip.style.left = `${this.trackX(i) * 100}%`;
    const img = tip.querySelector('img')!;
    const first = this.photoById.get(st.photos[0])!;
    const th = this.media.peekThumb(first.id);
    const src = th?.url ?? this.media.placeholder(first);
    if (src) img.src = src; else img.removeAttribute('src');
    if (!th) this.media.thumb(first, 5).then((x) => { if (tip.dataset.i === String(i)) img.src = x.url; }).catch(() => {});
    tip.dataset.i = String(i);
    tip.querySelector('span')!.replaceChildren(document.createTextNode(st.place?.label ?? 'Somewhere'), h('small', { text: F.dateShort(st.start, st.offsetMin) }));
    tip.classList.add('on');
    if (this.filmEl?.classList.contains('on')) this.toggleFilm(false);
  }

  private onPick(i: number) {
    if (this.view === 'overview' || this.view === 'end') this.startStory(i);
    else if (this.view === 'story') this.goStop(i, 0, { quick: false });
  }

  private hoverEl?: HTMLElement;
  private onHover(i: number) {
    if (!this.story || i < 0 || (this.view !== 'overview' && this.view !== 'end')) { this.hoverEl?.remove(); this.hoverEl = undefined; return; }
    const st = this.story.stops[i];
    const p = this.globe.project(st);
    this.hoverEl?.remove();
    this.hoverEl = h('div', { class: 'toast on', style: { left: `${p.x + 14}px`, top: `${p.y - 18}px`, right: 'auto', padding: '8px 12px', pointerEvents: 'none' } },
      h('div', { style: { color: 'var(--ink)', fontWeight: '560' }, text: st.place?.label ?? 'Somewhere' }),
      h('div', { class: 'eyebrow', text: `${F.dateShort(st.start, st.offsetMin)} · ${F.plural(st.photos.length, 'photo')}` }));
    document.body.append(this.hoverEl);
  }

  private onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
    if ($('dialog[open]')) return;
    const k = e.key;
    const t = e.target as HTMLElement;
    if ((k === ' ' || k === 'Enter') && t.closest?.('button, a, [role=slider], label')) return;
    if (this.view === 'overview' && (k === 'Enter' || k === ' ') && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); this.startStory(0); return; }
    if (this.view !== 'story') { if (k === '?') this.showKeys(); return; }
    if (e.target === this.trackEl && /Arrow/.test(k)) return;
    const map: Record<string, () => void> = {
      ArrowRight: () => (e.shiftKey ? this.nextStop() : this.next()),
      ArrowLeft: () => (e.shiftKey ? this.prevStop() : this.prev()),
      ' ': () => this.togglePlay(),
      o: () => this.showOverview(), O: () => this.showOverview(),
      f: () => this.toggleFullscreen(), F: () => this.toggleFullscreen(),
      g: () => this.peekGlobe(), G: () => this.peekGlobe(),
      p: () => this.toggleFilm(), P: () => this.toggleFilm(),
      '?': () => this.showKeys(),
      Escape: () => { if (this.filmEl?.classList.contains('on')) this.toggleFilm(false); else if (!document.fullscreenElement) this.showOverview(); },
      ArrowUp: () => this.toggleFilm(true), ArrowDown: () => this.toggleFilm(false),
    };
    const f = map[k];
    if (f) { e.preventDefault(); f(); this.wake(); }
  }

  /** G: hide the photo for a moment to look at the globe. */
  private peekGlobe() {
    if (this.globe.flying) return;
    const f = this.frame!, pl = this.placeEl!;
    const hide = !f.classList.contains('out');
    f.classList.toggle('out', hide);
    pl.classList.toggle('out', hide);
    if (hide) this.pause();
  }

  private toggleFullscreen() {
    if (!document.fullscreenEnabled) return;
    const btn = $('.fs');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
    setTimeout(() => { if (btn) btn.innerHTML = document.fullscreenElement ? icons.shrink : icons.expand; }, 300);
  }

  private wake() {
    document.body.classList.remove('idle');
    clearTimeout(this.idleTimer);
    if (this.view === 'story' && this.playing && matchMedia('(hover: hover)').matches) {
      this.idleTimer = window.setTimeout(() => {
        if (document.querySelector('.bar:hover, .bar :focus-visible')) return this.wake();
        document.body.classList.add('idle');
      }, 2600);
    }
  }

  private bindDrop() {
    const zone = h('div', { class: 'drop-zone', 'aria-hidden': 'true' }, 'Drop to begin');
    document.body.append(zone);
    let depth = 0;
    window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { depth++; zone.classList.add('on'); e.preventDefault(); } });
    window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
    window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) zone.classList.remove('on'); });
    window.addEventListener('drop', async (e) => {
      e.preventDefault();
      depth = 0; zone.classList.remove('on');
      if (!e.dataTransfer) return;
      this.stop();
      this.setLayer('reading', h('section', { class: 'reading fade-in', role: 'status' }, h('div', { class: 'count', text: '…' }), h('div', { class: 'bar' }, h('i')), h('div', { class: 'sub', text: 'Opening the folder…' })));
      const found = await filesFromDrop(e.dataTransfer.items);
      if (found.length) this.ingest(found);
      else { this.toast('That folder looks empty. Try another one.'); this.showWelcome(); }
    });
  }

  // ───────────────────────── Dialogs

  showKeys() {
    const rows: [string, string][] = [['→  ←', 'Next or previous photo'], ['⇧ →  ⇧ ←', 'Next or previous place'], ['Space', 'Play or pause'], ['↑  P', 'Photos at this place'], ['O', 'Whole journey'], ['G', 'Look at the globe'], ...(document.fullscreenEnabled ? [['F', 'Full screen'] as [string, string]] : []), ['?', 'This list']];
    this.dialog('Shortcuts', h('table', {}, ...rows.map(([k, v]) => h('tr', {}, h('td', { html: k.split('  ').map((x) => `<kbd>${F.escape(x)}</kbd>`).join(' ') }), h('td', { text: v })))));
  }

  showCredits() {
    this.dialog('Credits', h('div', { class: 'credits' },
      !this.credits.length ? null : h('p', { style: { margin: '0 0 6px' }, text: 'The sample trip uses freely licensed photos. Their dates and places were set for this sample.' }),
      ...this.credits.map((c) => h('div', {}, h('b', { style: { color: 'var(--ink)', fontWeight: '500' }, text: c.title }), ` · ${/^unknown$/i.test(c.author) ? 'Unknown photographer' : c.author} · ${c.license} · `, h('a', { href: c.url, target: '_blank', rel: 'noopener', style: { color: 'var(--accent)', whiteSpace: 'nowrap' }, text: 'source' }))),
      h('p', { style: { margin: '10px 0 0' }, text: 'Daytime Earth: NASA Blue Marble Next Generation, July 2004 (Reto Stöckli, NASA Earth Observatory). Night lights and clouds: Solar System Scope (CC BY 4.0), based on NASA. Places: GeoNames (CC BY 4.0). Borders: Natural Earth. HEIC decoding: libheif (LGPL-3.0).' }),
    ));
  }

  private dialog(title: string, body: HTMLElement) {
    const d = h('dialog', { 'aria-label': title }, h('h3', { text: title }), body, h('button', { class: 'icon-btn close', 'aria-label': 'Close', html: icons.close, onclick: () => d.close() }));
    d.addEventListener('close', () => d.remove());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    document.body.append(d);
    d.showModal();
    (d.querySelector('.close') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  toast(msg: string) {
    const t = h('div', { class: 'toast', role: 'status', text: msg });
    document.body.append(t);
    requestAnimationFrame(() => t.classList.add('on'));
    setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 400); }, 4200);
  }

  private say(msg: string) { this.live.textContent = msg; }
}

// ───────────────────────── Helpers

/** Camera distance at which the whole globe fits the window's width (for tall, narrow screens). */
function discDist() {
  const hh = Math.atan(Math.tan((15 * Math.PI) / 180) * (innerWidth / innerHeight));
  return 1.1 / Math.sin(hh);
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const words = (n: number) => (n < 10 ? WORDS[n] : String(n));

function dedupePins(ps: { lat: number; lng: number }[]) {
  const seen = new Set<string>();
  return ps.filter((p) => { const k = `${Math.round(p.lat * 4)}:${Math.round(p.lng * 4)}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** A camera view that shows every stop. */
function fitView(stops: { lat: number; lng: number }[]) {
  if (!stops.length) return { lat: 20, lng: 0, dist: 3 };
  let x = 0, y = 0, z = 0;
  for (const s of stops) {
    const la = (s.lat * Math.PI) / 180, lo = (s.lng * Math.PI) / 180;
    x += Math.cos(la) * Math.cos(lo); y += Math.cos(la) * Math.sin(lo); z += Math.sin(la);
  }
  const c = { lat: (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI, lng: (Math.atan2(y, x) * 180) / Math.PI };
  const spread = Math.max(...stops.map((s) => km(c, s)));
  const dist = spread < 30 ? 0.9 : spread < 400 ? 1.2 : spread < 1500 ? 1.7 : spread < 4000 ? 2.4 : 3.1;
  return { lat: Math.max(-60, Math.min(60, c.lat)), lng: c.lng, dist };
}

function storyTitle(s: Story) {
  const trips = s.chapters.filter((c) => !c.home);
  const countries = new Set(s.stops.filter((x) => x.place).map((x) => x.place!.country));
  if (trips.length === 1 && s.chapters.length <= 3) return trips[0].title;
  const first = s.stops[0], last = s.stops[s.stops.length - 1];
  const y0 = new Date(first.start).getUTCFullYear(), y1 = new Date(last.end).getUTCFullYear();
  if (countries.size > 1) return `${words(countries.size)} countries`;
  if (countries.size === 1) return [...countries][0];
  return y0 === y1 ? String(y0) : `${y0}–${y1}`;
}

function skippedLine(st: Story['stats']) {
  const parts: string[] = [];
  if (st.hidden) parts.push(`${F.plural(st.hidden, 'repeat')} and screenshots set aside`);
  if (st.unreadable) parts.push(`${F.plural(st.unreadable, 'file')} couldn't be read`);
  if (st.videos) parts.push(`${F.plural(st.videos, 'video')} skipped`);
  return parts.join(' · ');
}

export { placeAt };
