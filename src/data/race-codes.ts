// קודי ההנחה למרוצים כפי שהאתר מציג אותם. המקור היחיד: src/data/discount-codes.json.
import codes from "./discount-codes.json";
import racesData from "./races.json";
import { ruleForRace, withCode } from "./discount-code-rules.mjs";

type Rule = { match: string[]; code: string; organizer?: string; note?: string; until?: string };
const rules: Rule[] = codes.races;

export const israelRaces = (racesData.israel ?? []).map((race) => withCode(rules, race));

export const ruleFor = (name: string, date: string): Rule | null => ruleForRace(rules, name, date);

/** המרוצים הבולטים בראש הלוח, עם הקוד מהרשימה הכללית. */
export const featuredRaces = codes.featured.map((f) => ({ ...f, code: ruleFor(f.race, f.date)?.code ?? "" }));
