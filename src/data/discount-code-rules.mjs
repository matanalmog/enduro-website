// התאמת קוד הנחה למרוץ לפי src/data/discount-codes.json. משמש גם את האתר וגם את הסקריפטים.

const clean = (s) => s.toLowerCase().replace(/['"׳״`´’‘”“]/g, "").replace(/[^\p{L}\p{N}.]+/gu, " ").trim();

const cache = new Map();
function phraseRegex(phrase) {
  if (!cache.has(phrase)) {
    const parts = phrase.split("...").map((p) => clean(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    // סוף ביטוי הוא סוף מילה: "מרוץ מדבר" לא תופס "מדברי". בתחילת מילה מותרות אותיות שימוש (ה, ב, ו).
    cache.set(phrase, new RegExp(parts.join("(?:.* )?[והבלמשכ]{0,2}") + "(?!\\p{L})", "u"));
  }
  return cache.get(phrase);
}

export const matchesPhrase = (name, phrase) => phraseRegex(phrase).test(clean(name).replace(/\s+/g, " "));

/** הכלל הראשון שמתאים לשם המרוץ ולתאריך שלו (YYYY-MM-DD), או null. */
export function ruleForRace(rules, name, date) {
  return rules.find((r) => (!r.until || !date || date <= r.until) && r.match.some((p) => matchesPhrase(name, p))) ?? null;
}

export function withCode(rules, race) {
  const rule = ruleForRace(rules, race.name, race.date);
  return { ...race, discountCode: rule?.code ?? null, discountOrganizer: rule?.organizer ?? null };
}
