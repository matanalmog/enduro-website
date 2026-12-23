type Rule = { match: string[]; code: string; organizer?: string; note?: string; until?: string };
export function matchesPhrase(name: string, phrase: string): boolean;
export function ruleForRace(rules: Rule[], name: string, date: string): Rule | null;
export function withCode<T extends { name: string; date: string }>(
  rules: Rule[],
  race: T,
): T & { discountCode: string | null; discountOrganizer: string | null };
