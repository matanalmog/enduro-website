// קישורים מעמודי שירות למאמרים (ביקורת קידום והמרות, 3.12.2026).
// עד עכשיו אף עמוד שירות לא קישר למאמר, והקישורים זרמו רק מהמאמרים החוצה.
// כל שורה: "blog/<slug>" או "tel-aviv-marathon/<slug>". מאמר שעוד לא פורסם (טיוטה או תאריך עתידי)
// פשוט לא יוצג, כך שאפשר להוסיף כאן מאמר מראש.

export const articlesForPlan: Record<string, string[]> = {
  beginners: [
    "blog/zone-2-training",
    "blog/choosing-running-shoes",
    "blog/shin-splints-runners",
  ],
  "half-marathon": [
    "blog/half-marathon-how-long-to-prepare",
    "tel-aviv-marathon/choosing-your-distance",
    "blog/recovery-sleep-foam-rolling-stretching",
  ],
  marathon: [
    "tel-aviv-marathon/the-long-run",
    "tel-aviv-marathon/target-marathon-pace",
    "tel-aviv-marathon/long-run-fueling",
  ],
  "ultra-marathon": [
    "tel-aviv-marathon/long-run-fueling",
    "blog/strength-training-for-runners",
    "blog/recovery-sleep-foam-rolling-stretching",
  ],
};

export const articlesForKidsPages: string[] = ["blog/kids-strength-training"];

export const articlesForPersonalCoaching: Record<string, string[]> = {
  seniors: ["blog/seniors-fitness"],
};

// לוח המרוצים: העמוד עם הכי הרבה תנועה מגוגל
export const articlesForRaces: string[] = [
  "blog/race-calendar-planning",
  "tel-aviv-marathon/choosing-your-distance",
  "tel-aviv-marathon/tune-up-race",
];

// בחירה ידנית לסוף מאמר, כשהבחירה האוטומטית לפי מילות מפתח חלשה. ממלאים קודם מכאן, והשאר אוטומטי.
export const relatedOverrides: Record<string, string[]> = {
  "blog/zone-2-training": [
    "tel-aviv-marathon/quality-workouts",
    "tel-aviv-marathon/the-long-run",
    "blog/recovery-sleep-foam-rolling-stretching",
  ],
  "blog/seniors-fitness": ["blog/strength-training-for-runners", "blog/cross-training-runners"],
  "blog/music-and-exercise": ["blog/zone-2-training", "tel-aviv-marathon/quality-workouts"],
};
