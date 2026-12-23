"""Builds the sample trip (public/sample) and test fixtures (tests/fixtures) from the gathered photos.
Dates and places are set by this script for the sample; they are not the photos' original metadata.
Usage: python3 -I scripts/make_sample.py SRC_DIR OUT_ROOT"""
import json, os, sys, shutil
from PIL import Image, ImageOps
import piexif

SRC, ROOT = sys.argv[1], sys.argv[2]
SAMPLE = os.path.join(ROOT, 'public/sample')
FIX = os.path.join(ROOT, 'tests/fixtures')
for d in (SAMPLE, FIX):
    shutil.rmtree(d, ignore_errors=True); os.makedirs(d)

HOME = (47.6205, -122.3212)
IPH = ('Apple', 'iPhone 15 Pro')
SONY = ('SONY', 'ILCE-7M4')
# file, local time, offset minutes (None: camera wrote none), (lat, lng) or None, camera
S = [
 ('home-coffee-pourover-01', '2025-01-11 09:12:30', -480, HOME, IPH),
 ('home-flowers-vase-01', '2025-01-19 13:40:02', -480, HOME, IPH),
 ('home-cat-basket-01', '2025-01-26 16:05:44', -480, HOME, IPH),
 ('home-seattle-skyline-01', '2025-02-02 17:18:10', -480, (47.6050, -122.3450), IPH),
 ('home-pancakes-01', '2025-02-16 10:30:05', -480, HOME, IPH),
 ('travel-airplane-01', '2025-03-21 07:40:00', -420, None, IPH),
 ('nyc-flatiron-01', '2025-03-21 17:10:21', -240, (40.7411, -73.9897), IPH),
 ('food-burger-fries-01', '2025-03-21 19:32:00', -240, None, IPH),
 ('nyc-central-park-aerial-01', '2025-03-22 11:15:40', -240, (40.7593, -73.9794), IPH),
 ('nyc-empire-state-01', '2025-03-22 15:40:12', -240, (40.7484, -73.9857), IPH),
 ('nyc-skyline-sunset-01', '2025-03-22 19:05:33', -240, (40.7003, -73.9967), IPH),
 ('nyc-brooklyn-bridge-01', '2025-03-23 08:30:09', -240, (40.7061, -73.9969), IPH),
 ('nyc-brooklyn-bridge-02', '2025-03-23 08:55:51', -240, None, IPH),
 ('nyc-dumbo-manhattan-bridge-01', '2025-03-23 10:10:27', -240, (40.7033, -73.9894), IPH),
 ('home-hike-lake-lillian-01', '2025-04-19 12:30:00', -420, (47.40878, -121.33953), IPH),
 ('home-dog-car-01', '2025-04-26 14:00:15', -420, HOME, IPH),
 ('sf-golden-gate-tower-fog-01', '2025-05-16 08:20:00', -420, (37.8199, -122.4783), IPH),
 ('sf-golden-gate-baker-beach-01', '2025-05-16 19:40:00', -420, (37.7936, -122.4837), IPH),
 ('sf-golden-gate-aerial-01', '2025-05-17 10:00:00', -420, (37.8324, -122.4795), IPH),
 ('california-point-reyes-lighthouse-01', '2025-05-17 16:30:00', -420, (37.9955, -123.0230), IPH),
 ('california-mavericks-surf-01', '2025-05-18 09:45:00', -420, (37.4925, -122.5009), IPH),
 ('california-coast-01', '2025-05-18 17:30:00', -420, None, IPH),
 ('yosemite-tunnel-view-01', '2025-05-20 18:10:00', -420, (37.7156, -119.6767), IPH),
 ('yosemite-half-dome-01', '2025-05-21 07:30:00', -420, (37.7280, -119.5735), IPH),
 ('california-mono-lake-01', '2025-05-22 19:20:00', -420, (37.9416, -119.0256), IPH),
 ('arizona-antelope-canyon-01', '2025-05-24 11:30:00', -420, (36.8619, -111.3743), IPH),
 ('iceland-reynisfjara-01', '2025-06-14 22:40:00', 0, (63.4044, -19.0450), IPH),
 ('iceland-selfoss-01', '2025-06-15 14:00:00', 0, (65.8133, -16.3846), IPH),
 ('iceland-oxararfoss-01', '2025-06-16 11:20:00', 0, (64.2655, -21.1167), IPH),
 ('iceland-kirkjufell-01', '2025-06-17 23:30:00', 0, (64.9265, -23.3112), IPH),
 ('iceland-ellidaey-01', '2025-06-18 10:15:00', None, None, SONY),
 ('uk-london-eye-01', '2025-06-19 21:30:00', 60, (51.5033, -0.1196), IPH),
 ('uk-bath-pulteney-bridge-01', '2025-06-21 18:40:00', 60, (51.3833, -2.3576), IPH),
 ('uk-bath-roman-baths-01', '2025-06-21 20:10:00', 60, None, IPH),
 ('uk-durdle-door-01', '2025-06-22 15:00:00', 60, (50.6212, -2.2766), IPH),
 ('uk-lake-district-glenridding-01', '2025-06-24 10:20:00', 60, (54.5446, -2.9502), IPH),
 ('uk-lake-district-catbells-01', '2025-06-24 16:40:00', 60, (54.5675, -3.1709), IPH),
 ('uk-skye-quiraing-01', '2025-06-26 20:30:00', 60, (57.6262, -6.2702), IPH),
 ('amsterdam-canal-01', '2025-06-28 13:10:00', 120, (52.3667, 4.8846), IPH),
 ('amsterdam-amstel-01', '2025-06-28 21:50:00', 120, (52.3610, 4.9050), IPH),
 ('zaanse-schans-windmill-01', '2025-06-29 11:00:00', 120, (52.4740, 4.8180), IPH),
 ('swiss-st-moritz-01', '2025-07-01 18:30:00', 120, (46.5163, 9.8770), IPH),
 ('swiss-engadin-valley-01', '2025-07-02 10:30:00', 120, (46.5170, 9.9025), IPH),
 ('swiss-lago-bianco-01', '2025-07-02 13:45:00', 120, (46.4163, 10.0222), IPH),
 ('swiss-bernina-express-lago-bianco-01', '2025-07-02 15:10:00', 120, (46.4069, 10.0247), IPH),
 ('swiss-brusio-spiral-viaduct-01', '2025-07-03 11:00:00', 120, (46.2600, 10.1230), IPH),
 ('swiss-matterhorn-sunset-01', '2025-07-04 21:15:00', 120, (45.9850, 7.7310), IPH),
 ('italy-burano-01', '2025-07-05 16:20:00', 120, (45.4855, 12.4167), IPH),
 ('paris-eiffel-night-01', '2025-07-07 22:55:00', 120, (48.8584, 2.2945), IPH),
 ('street-food-crepes-01', '2025-07-07 23:30:00', 120, None, IPH),
 ('portugal-sintra-pena-palace-01', '2025-07-09 11:30:00', 60, (38.7876, -9.3906), IPH),
 ('portugal-nazare-01', '2025-07-10 18:30:00', 60, (39.6050, -9.0790), IPH),
 ('home-cactus-window-01', '2025-08-02 09:00:00', -420, HOME, IPH),
 ('home-book-flowers-01', '2025-08-10 15:20:00', -420, HOME, IPH),
 ('home-cat-01', '2025-08-24 11:11:20', -420, HOME, IPH),
]

def rat(x, d=10000):
    return (int(round(x * d)), d)

def dms(v):
    v = abs(v); d = int(v); m = int((v - d) * 60); s = (v - d - m / 60) * 3600
    return ((d, 1), (m, 1), rat(s, 100))

def off_str(o):
    s = '-' if o < 0 else '+'; o = abs(o)
    return f'{s}{o // 60:02d}:{o % 60:02d}'

def exif_bytes(local, off, ll, cam, w, h, orientation=1):
    zeroth = {piexif.ImageIFD.Make: cam[0], piexif.ImageIFD.Model: cam[1], piexif.ImageIFD.Orientation: orientation, piexif.ImageIFD.Software: 'Meridian sample'}
    ex = {piexif.ExifIFD.DateTimeOriginal: local.replace('-', ':'), piexif.ExifIFD.DateTimeDigitized: local.replace('-', ':'),
          piexif.ExifIFD.PixelXDimension: w, piexif.ExifIFD.PixelYDimension: h}
    if off is not None:
        ex[piexif.ExifIFD.OffsetTimeOriginal] = off_str(off)
    gps = {}
    if ll:
        gps = {piexif.GPSIFD.GPSLatitudeRef: 'N' if ll[0] >= 0 else 'S', piexif.GPSIFD.GPSLatitude: dms(ll[0]),
               piexif.GPSIFD.GPSLongitudeRef: 'E' if ll[1] >= 0 else 'W', piexif.GPSIFD.GPSLongitude: dms(ll[1]),
               piexif.GPSIFD.GPSHPositioningError: (5, 1)}
    return piexif.dump({'0th': zeroth, 'Exif': ex, 'GPS': gps, '1st': {}, 'thumbnail': None})

TITLES = {'home-coffee-pourover-01': 'Pour-over coffee', 'home-flowers-vase-01': 'Flowers in a vase', 'home-cat-basket-01': 'Cat in a basket', 'home-seattle-skyline-01': 'Seattle waterfront at sunset', 'home-pancakes-01': 'Pancakes for breakfast', 'travel-airplane-01': 'Plane overhead', 'nyc-flatiron-01': 'Flatiron Building, New York', 'food-burger-fries-01': 'Burger and fries', 'nyc-central-park-aerial-01': 'Central Park from above', 'nyc-empire-state-01': 'Empire State Building', 'nyc-skyline-sunset-01': 'Manhattan skyline at sunset', 'nyc-brooklyn-bridge-01': 'Brooklyn Bridge', 'nyc-brooklyn-bridge-02': 'Brooklyn Bridge walkway', 'nyc-dumbo-manhattan-bridge-01': 'Manhattan Bridge from DUMBO', 'home-hike-lake-lillian-01': 'Lake Lillian trail, Washington', 'home-dog-car-01': 'Dog in the car', 'sf-golden-gate-tower-fog-01': 'Golden Gate tower in fog', 'sf-golden-gate-baker-beach-01': 'Golden Gate from Baker Beach', 'sf-golden-gate-aerial-01': 'Golden Gate Bridge from above', 'california-point-reyes-lighthouse-01': 'Point Reyes Lighthouse', 'california-mavericks-surf-01': 'Surfing at Mavericks', 'california-coast-01': 'California coast', 'yosemite-tunnel-view-01': 'Tunnel View, Yosemite', 'yosemite-half-dome-01': 'Half Dome, Yosemite', 'california-mono-lake-01': 'Mono Lake tufa', 'arizona-antelope-canyon-01': 'Antelope Canyon, Arizona', 'iceland-reynisfjara-01': 'Reynisfjara beach', 'iceland-selfoss-01': 'Selfoss waterfall', 'iceland-oxararfoss-01': 'Öxarárfoss, Þingvellir', 'iceland-kirkjufell-01': 'Kirkjufell', 'iceland-ellidaey-01': 'Elliðaey island', 'uk-london-eye-01': 'London Eye at dusk', 'uk-bath-pulteney-bridge-01': 'Pulteney Bridge, Bath', 'uk-bath-roman-baths-01': 'Roman Baths, Bath', 'uk-durdle-door-01': 'Durdle Door, Dorset', 'uk-lake-district-glenridding-01': 'Glenridding, Lake District', 'uk-lake-district-catbells-01': 'Catbells, Lake District', 'uk-skye-quiraing-01': 'The Quiraing, Isle of Skye', 'amsterdam-canal-01': 'Amsterdam canal', 'amsterdam-amstel-01': 'The Amstel at night', 'zaanse-schans-windmill-01': 'Windmill at Zaanse Schans', 'swiss-st-moritz-01': 'St. Moritz from Muottas Muragl', 'swiss-engadin-valley-01': 'Engadin valley', 'swiss-lago-bianco-01': 'Lago Bianco', 'swiss-bernina-express-lago-bianco-01': 'Bernina Express at Lago Bianco', 'swiss-brusio-spiral-viaduct-01': 'Brusio spiral viaduct', 'swiss-matterhorn-sunset-01': 'Matterhorn at sunset', 'italy-burano-01': 'Burano, Venice', 'paris-eiffel-night-01': 'Eiffel Tower at night', 'street-food-crepes-01': 'Crêpe stand', 'portugal-sintra-pena-palace-01': 'Pena Palace, Sintra', 'portugal-nazare-01': 'Nazaré', 'home-cactus-window-01': 'Cactus on the windowsill', 'home-book-flowers-01': 'Book and flowers', 'home-cat-01': 'Cat at home'}
srcs = {l.split('|')[1].strip(): l for l in open(os.path.join(SRC, 'SOURCES.md'), encoding='utf-8') if l.startswith('| ') and not l.startswith('| File')}
manifest = []
import datetime
for name, local, off, ll, cam in S:
    im = Image.open(os.path.join(SRC, name + '.jpg'))
    im = ImageOps.exif_transpose(im).convert('RGB')
    im.thumbnail((1800, 1800), Image.LANCZOS)
    w, h = im.size
    out = f'{name}.jpg'
    im.save(os.path.join(SAMPLE, out), 'JPEG', quality=78, optimize=True, progressive=True, exif=exif_bytes(local, off, ll, cam, w, h))
    row = [c.strip() for c in srcs[name + '.jpg'].split('|')]
    author, lic, url = row[8], row[9], row[10]
    title = TITLES[name]
    t = datetime.datetime.fromisoformat(local) - datetime.timedelta(minutes=off or 0)
    manifest.append({'file': out, 'title': title, 'author': author.split(' (')[0], 'license': lic.split(' (')[0], 'url': url.split(' ')[0], 'modified': int(t.replace(tzinfo=datetime.timezone.utc).timestamp() * 1000) + 86400000 * 400})
json.dump({'note': 'Dates and places were set for this sample.', 'files': manifest}, open(os.path.join(SAMPLE, 'manifest.json'), 'w'), indent=1)
print('sample', len(manifest), sum(os.path.getsize(os.path.join(SAMPLE, f)) for f in os.listdir(SAMPLE)) // 1024, 'KB')

# Fixtures: HEIC with and without GPS, a rotated JPEG, a screenshot, a duplicate, a video stand-in, junk.
import pillow_heif
pillow_heif.register_heif_opener()
F = os.path.join(FIX, 'folder')
os.makedirs(os.path.join(F, 'nested'))
def heic(src, dst, local, off, ll, orient=1):
    im = ImageOps.exif_transpose(Image.open(os.path.join(SAMPLE, src))).convert('RGB')
    im.thumbnail((3024, 3024))
    im.save(dst, 'HEIF', quality=80, exif=exif_bytes(local, off, ll, IPH, im.width, im.height, orient))
heic('iceland-kirkjufell-01.jpg', os.path.join(F, 'IMG_4101.HEIC'), '2024-06-17 23:30:00', 0, (64.9265, -23.3112))
heic('iceland-reynisfjara-01.jpg', os.path.join(F, 'IMG_4102.HEIC'), '2024-06-18 09:00:00', 0, None)
heic('paris-eiffel-night-01.jpg', os.path.join(F, 'nested', 'IMG_4103.HEIC'), '2024-06-19 21:30:00', 60, (51.5033, -0.1196))
shutil.copy(os.path.join(SRC, 'omaha-iphone-heic-01.heic'), os.path.join(F, 'IMG_2682.HEIC'))
im = Image.open(os.path.join(SAMPLE, 'paris-eiffel-night-01.jpg'))
rot = im.transpose(Image.ROTATE_90)  # stored sideways, Orientation 6 makes it upright again
rot.save(os.path.join(F, 'IMG_4104.JPG'), 'JPEG', quality=80, exif=exif_bytes('2024-06-21 22:55:00', 120, (48.8584, 2.2945), IPH, rot.width, rot.height, 6))
shutil.copy(os.path.join(F, 'IMG_4104.JPG'), os.path.join(F, 'nested', 'IMG_4104 copy.JPG'))
Image.new('RGB', (1170, 2532), (30, 30, 40)).save(os.path.join(F, 'Screenshot 2024-06-20 at 10.00.00.png'))
open(os.path.join(F, 'IMG_4105.MOV'), 'wb').write(b'\x00\x00\x00\x14ftypqt  \x00\x00\x00\x00qt  ' + b'\x00' * 64)
open(os.path.join(F, '.DS_Store'), 'wb').write(b'\x00\x00\x00\x01Bud1')
open(os.path.join(F, 'IMG_4101.AAE'), 'w').write('<plist/>')
print('fixtures', sorted(os.listdir(F)))
