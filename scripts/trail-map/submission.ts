// הגשה מהדף /trail-running/share/: פותח את השדה route_line לקובצי GPX, כדי להריץ עליהם את אותן בדיקות כמו על כל קובץ מבחוץ (tracks.py).
//   node scripts/trail-map/submission.ts <קובץ טקסט עם route_line> <תיקייה חדשה מחוץ לריפו>
// ההגשה היא טקסט שלא סומכים עליו: decode מקבל רק מספרים, פסיקים ונקודה-פסיק.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { decode, lengthOf, MAX_LINE } from "../../src/lib/trail/upload.ts";

const [src, dir] = process.argv.slice(2);
const text = readFileSync(src, "utf8").trim();
if (text.length > MAX_LINE) throw new Error("ארוך מדי: זה לא מה שהדף שולח");
const pieces = decode(text);
mkdirSync(dir); // נכשל אם התיקייה קיימת, כדי שלא יתערבבו הגשות
pieces.forEach((p, i) => {
  writeFileSync(`${dir}/${i}.gpx`, `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ENDURO" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>\n${p.map(([x, y]) => `<trkpt lat="${y.toFixed(5)}" lon="${x.toFixed(5)}"/>`).join("\n")}\n</trkseg></trk></gpx>\n`);
  console.log(`${i}.gpx: ${(lengthOf([p]) / 1000).toFixed(1)} ק"מ`);
});
console.log(`בסך הכול ${(lengthOf(pieces) / 1000).toFixed(1)} ק"מ ב-${pieces.length} חלקים`);
