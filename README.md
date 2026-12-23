# Meridian

Choose a folder of photos and Meridian flies you through them on a 3D globe, stop by stop, in the order they were taken. It reads each photo's date, time and location on your own device. Nothing is uploaded.

**[Open Meridian](https://amenlemiesa.github.io/meridian/)** and press **Or play the sample trip**, or choose a folder of your own photos (Chrome works best).

## What it does

- Reads a whole folder, nested folders included: JPEG, PNG, WebP and iPhone HEIC (decoded in the browser with libheif).
- Works out each photo's local time from EXIF offsets, GPS time or the place's time zone.
- Places photos that have no location next to the nearest photos taken around the same time, and marks them as estimated.
- Groups photos into stops and chapters (home and trips), names places offline from GeoNames, and skips duplicates, screenshots and bursts.
- Flies between stops with the sun where it really was at each photo's time, with a timeline, filmstrip, keyboard shortcuts and a Play mode.

## Run it locally

```
npm install
npm run dev        # or: npx vite build, then serve dist/
```

`npx vitest run` runs the unit tests. `scripts/` rebuilds the place data (`build-data.mjs`), the sample trip (`make_sample.py`) and the sharp close-up Earth tiles (`make_tiles.py`, from the 21600 × 10800 NASA map).

## Credits

- Daytime Earth: [NASA Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/), July 2004, with topography and bathymetry (Reto Stöckli, NASA Earth Observatory).
- Night lights and clouds: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0), based on NASA imagery.
- Place names: [GeoNames](https://www.geonames.org/) via all-the-cities (CC BY 4.0). Borders: [Natural Earth](https://www.naturalearthdata.com/) (public domain).
- HEIC decoding: [libheif](https://github.com/strukturag/libheif) via libheif-js (LGPL-3.0), shipped unmodified in `public/vendor/libheif`.
- Time zones: @photostructure/tz-lookup. 3D: three.js. Fonts: Fraunces, Geist and Geist Mono (SIL Open Font License).
- Sample trip photos: CC0 (Unsplash 2016 archive, Hugues Hoppe) and public domain (Immich test assets). Their dates and places were set for the sample. Each photo's source is listed in `public/sample/manifest.json` and in the app's Photo credits.
