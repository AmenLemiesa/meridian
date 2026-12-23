"""Cut equirectangular Earth maps into padded tiles for sharp close-ups (see src/globe/tiles.ts).

python3 -I scripts/make_tiles.py --day DAY.jpg [--night NIGHT.jpg] --out public/earth [--cols 16 --rows 8]
           [--day-size 1350 --night-size 840 --pad 4 --quality 84] [--base]

Writes <out>/tiles/day/{j}-{i}.webp (row j from the north, column i from 180°W), the same for night,
and <out>/tiles/tiles.json. With --base it also rewrites the whole-globe day/night maps at 2048 and 4096
from the same sources, so tiles and globe match in colour.
"""
import argparse, json, os
from PIL import Image

Image.MAX_IMAGE_PIXELS = None


def cut(src_path, out_dir, cols, rows, size, pad, quality, tint=None):
    os.makedirs(out_dir, exist_ok=True)
    im = Image.open(src_path).convert('RGB')
    W, H = cols * size, rows * size
    if im.size != (W, H):
        im = im.resize((W, H), Image.LANCZOS)
    # Wrap a few columns around the date line so edge tiles get real neighbours in their padding.
    wide = Image.new('RGB', (W + 2 * pad, H + 2 * pad))
    wide.paste(im, (pad, pad))
    wide.paste(im.crop((W - pad, 0, W, H)), (0, pad))
    wide.paste(im.crop((0, 0, pad, H)), (W + pad, pad))
    # Poles: repeat the edge rows.
    wide.paste(wide.crop((0, pad, W + 2 * pad, pad + 1)).resize((W + 2 * pad, pad)), (0, 0))
    wide.paste(wide.crop((0, H + pad - 1, W + 2 * pad, H + pad)).resize((W + 2 * pad, pad)), (0, H + pad))
    total = 0
    for j in range(rows):
        for i in range(cols):
            x, y = i * size, j * size
            t = wide.crop((x, y, x + size + 2 * pad, y + size + 2 * pad))
            if tint:
                t = Image.blend(t, Image.new('RGB', t.size, tint), 0.35)
            p = os.path.join(out_dir, f'{j}-{i}.webp')
            t.save(p, 'WEBP', quality=quality, method=6)
            total += os.path.getsize(p)
    return im, total


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--day', required=True)
    a.add_argument('--night')
    a.add_argument('--out', required=True)
    a.add_argument('--cols', type=int, default=16)
    a.add_argument('--rows', type=int, default=8)
    a.add_argument('--day-size', type=int, default=1350)
    a.add_argument('--night-size', type=int, default=840)
    a.add_argument('--pad', type=int, default=4)
    a.add_argument('--quality', type=int, default=84)
    a.add_argument('--base', action='store_true')
    a.add_argument('--debug-tint', action='store_true')
    o = a.parse_args()
    tiles = os.path.join(o.out, 'tiles')
    man = {'cols': o.cols, 'rows': o.rows}
    day, n = cut(o.day, os.path.join(tiles, 'day'), o.cols, o.rows, o.day_size, o.pad, o.quality, (255, 0, 0) if o.debug_tint else None)
    man['day'] = {'size': o.day_size, 'pad': o.pad, 'path': 'day/{j}-{i}.webp'}
    print('day tiles', round(n / 1e6, 1), 'MB')
    night = None
    if o.night:
        night, n = cut(o.night, os.path.join(tiles, 'night'), o.cols, o.rows, o.night_size, o.pad, o.quality)
        man['night'] = {'size': o.night_size, 'pad': o.pad, 'path': 'night/{j}-{i}.webp'}
        print('night tiles', round(n / 1e6, 1), 'MB')
    with open(os.path.join(tiles, 'tiles.json'), 'w') as f:
        json.dump(man, f)
    if o.base:
        for name, im in (('day', day), ('night', night)):
            if im is None:
                continue
            for w in (2048, 4096):
                im.resize((w, w // 2), Image.LANCZOS).save(os.path.join(o.out, f'{name}-{w}.webp'), 'WEBP', quality=88, method=6)
        print('base maps rewritten')


if __name__ == '__main__':
    main()
