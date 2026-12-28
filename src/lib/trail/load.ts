// אילו אריחים צריך סביב נקודה, ובאיזה אזור היא נמצאת.
export interface RegionIndex {
  region: string;
  name: string;
  built: string;
  osmDate: string;
  tileSize: number;
  bounds: [number, number, number, number];
  /** קווי המתאר של השטח הנתמך: כל טבעת היא [lon, lat, lon, lat, ...] */
  area: number[][];
  tiles: string[];
}

/** האם הנקודה בתוך השטח הנתמך (כלל הזוגיות, ולכן חורים עובדים לבד). */
export function inArea(index: Pick<RegionIndex, "area">, lon: number, lat: number): boolean {
  let inside = false;
  for (const r of index.area) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if (r[i + 1] > lat !== r[j + 1] > lat && lon < ((r[j] - r[i]) * (lat - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
    }
  }
  return inside;
}

export function tilesAround(index: RegionIndex, lon: number, lat: number, radiusM: number): string[] {
  const has = new Set(index.tiles);
  const dy = radiusM / 110900;
  const dx = radiusM / (111320 * Math.cos((lat * Math.PI) / 180));
  const s = index.tileSize * 1e-5;
  const out: string[] = [];
  for (let ty = Math.floor((lat - dy) / s); ty <= Math.floor((lat + dy) / s); ty++) {
    for (let tx = Math.floor((lon - dx) / s); tx <= Math.floor((lon + dx) / s); tx++) {
      if (has.has(`${tx}_${ty}`)) out.push(`${tx}_${ty}`);
    }
  }
  return out;
}
