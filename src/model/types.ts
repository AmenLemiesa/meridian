export type Kind = 'heic' | 'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'video' | 'other';

/** How sure we are about a photo's place. */
export type Confidence = 'exact' | 'interpolated' | 'nearby' | 'trip' | 'unplaced';

/** Where a photo's time came from, best first. */
export type TimeSource = 'exif+offset' | 'exif+gps' | 'exif+zone' | 'exif+neighbour' | 'exif' | 'filename' | 'file';

export type RawMeta = {
  /** Local wall-clock time as written by the camera, "YYYY-MM-DDTHH:MM:SS(.sss)". */
  local?: string;
  offsetMin?: number;        // from OffsetTimeOriginal
  gpsUtc?: number;           // ms, from GPSDateStamp + GPSTimeStamp
  lat?: number;
  lng?: number;
  alt?: number;
  gpsError?: number;         // metres
  direction?: number;        // degrees the camera faced
  make?: string;
  model?: string;
  lens?: string;
  software?: string;
  width?: number;
  height?: number;
  orientation?: number;      // EXIF 1..8
  uniqueId?: string;
  isScreenshot?: boolean;
  /** Small embedded JPEG preview (EXIF IFD1), if any. */
  thumb?: ArrayBuffer | Blob;
};

export type Photo = {
  id: number;
  file: File;
  name: string;
  path: string;
  size: number;
  kind: Kind;
  meta: RawMeta;
  /** Resolved instant (UTC ms) used for ordering. */
  utc: number;
  /** Offset from UTC in minutes for display (local time = utc + offset). Undefined when floating. */
  offsetMin?: number;
  timeSource: TimeSource;
  lat?: number;
  lng?: number;
  confidence: Confidence;
  /** Display aspect ratio (width / height) after orientation. */
  aspect: number;
  /** Set when this photo is hidden from the story (burst duplicate, screenshot, copy). */
  hidden?: 'duplicate' | 'burst' | 'screenshot';
};

export type Place = { name: string; region?: string; country: string; cc: string; lat: number; lng: number; km: number; label: string };

export type Moment = { photos: number[]; start: number; end: number };

export type Stop = {
  id: number;
  lat: number;
  lng: number;
  place: Place | null;
  /** All the photos here, in time order (story photos only). */
  photos: number[];
  moments: Moment[];
  start: number;
  end: number;
  offsetMin?: number;
  inferred: boolean;   // every photo here has an estimated location
  chapter: number;
  home: boolean;
};

export type Chapter = {
  id: number;
  title: string;       // "Japan" / "California" / "At home"
  subtitle: string;    // "April 2024 · 6 days"
  stops: number[];
  start: number;
  end: number;
  home: boolean;
};

export type Story = {
  photos: Photo[];
  stops: Stop[];
  chapters: Chapter[];
  home?: { lat: number; lng: number; place: Place | null };
  stats: { photos: number; shown: number; places: number; countries: number; km: number; days: number; hidden: number; unplaced: number; noGps: number; videos: number; unreadable: number };
};
