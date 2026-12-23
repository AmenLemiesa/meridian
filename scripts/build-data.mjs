// Builds the offline data the app ships with: a compact place table for reverse geocoding
// (GeoNames via all-the-cities, CC BY 4.0) and country border / coastline lines
// (Natural Earth via world-atlas, public domain).
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const cities = require('all-the-cities');
const countries = require('i18n-iso-countries');
const topo = require('topojson-client');

const US_STATES = {AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'Washington, D.C.',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',PR:'Puerto Rico'};
const SHORT = { US: 'United States', GB: 'United Kingdom', RU: 'Russia', KR: 'South Korea', KP: 'North Korea', IR: 'Iran', SY: 'Syria', VN: 'Vietnam', LA: 'Laos', BO: 'Bolivia', VE: 'Venezuela', TZ: 'Tanzania', MD: 'Moldova', TW: 'Taiwan', CZ: 'Czechia', BN: 'Brunei', CD: 'DR Congo', CG: 'Congo', FM: 'Micronesia', PS: 'Palestine', VA: 'Vatican City', MK: 'North Macedonia', CI: "Côte d'Ivoire" };

const keep = cities;
const ccList = [...new Set(keep.map((c) => c.country))].sort();
const ccName = ccList.map((cc) => SHORT[cc] ?? countries.getName(cc, 'en', { select: 'official' }) ?? cc);
const names = [];
const n = keep.length;
const lat = new Int32Array(n), lng = new Int32Array(n), pop = new Uint32Array(n), cc = new Uint16Array(n), adm = new Uint8Array(n);
const states = Object.keys(US_STATES);
keep.forEach((c, i) => {
  lat[i] = Math.round(c.loc.coordinates[1] * 1e5); lng[i] = Math.round(c.loc.coordinates[0] * 1e5);
  pop[i] = c.population; cc[i] = ccList.indexOf(c.country);
  adm[i] = c.country === 'US' ? states.indexOf(c.adminCode) + 1 : 0;
  names.push(c.name);
});
const meta = JSON.stringify({ n, countries: ccList, countryNames: ccName, usStates: states.map((s) => US_STATES[s]) });
const text = new TextEncoder().encode(names.join('\n'));
const metaB = new TextEncoder().encode(meta);
const head = new Uint32Array([0x4d455231, n, metaB.length, text.length]);
const pad = (b) => { const p = (4 - (b.length % 4)) % 4; return Buffer.concat([Buffer.from(b), Buffer.alloc(p)]); };
const buf = Buffer.concat([Buffer.from(head.buffer), Buffer.from(lat.buffer), Buffer.from(lng.buffer), Buffer.from(pop.buffer), pad(new Uint8Array(cc.buffer)), pad(adm), pad(metaB), Buffer.from(text)]);
fs.writeFileSync('public/data/places.b64.txt', Buffer.from(buf).toString('base64'));
console.log('places', n, (buf.length / 1e6).toFixed(2), 'MB');

// Lines: country borders (interior arcs only) and land outlines, as Int16 lat/lng * 100 pairs per segment.
function lines(file, filter) {
  const t = JSON.parse(fs.readFileSync(require.resolve('world-atlas/' + file)));
  const key = Object.keys(t.objects)[0];
  const mesh = topo.mesh(t, t.objects[key], filter);
  const out = [];
  for (const line of mesh.coordinates) for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    if (Math.abs(a[0] - b[0]) > 180) continue;
    out.push(Math.round(a[1] * 100), Math.round(a[0] * 100), Math.round(b[1] * 100), Math.round(b[0] * 100));
  }
  return Int16Array.from(out);
}
const borders = lines('countries-50m.json', (a, b) => a !== b);
const coast = lines('land-50m.json');
fs.writeFileSync('public/data/borders.b64.txt', Buffer.from(borders.buffer).toString('base64'));
console.log('borders', borders.length / 4, 'coast', coast.length / 4);
