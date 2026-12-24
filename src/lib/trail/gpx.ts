import type { Route } from "./metrics.ts";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** קובץ GPX 1.1 עם גובה בכל נקודה. בלי זמנים, כי זה מסלול לניווט ולא פעילות שבוצעה. */
export function toGpx(r: Pick<Route, "line">, name: string, desc: string): string {
  const pts = r.line
    .map(([x, y, z]) => `      <trkpt lat="${y.toFixed(6)}" lon="${x.toFixed(6)}"><ele>${z.toFixed(1)}</ele></trkpt>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ENDURO sport4you.co.il" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>${esc(name)}</name>
    <desc>${esc(desc)}</desc>
    <copyright author="OpenStreetMap contributors">
      <license>https://www.openstreetmap.org/copyright</license>
    </copyright>
  </metadata>
  <trk>
    <name>${esc(name)}</name>
    <type>trail_running</type>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}
