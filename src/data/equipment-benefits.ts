// קודי הציוד נמצאים ב-src/data/discount-codes.json (רשימת gear). כאן רק החלוקה לתצוגה:
// הריבועים הראשיים (main), ואחריהם "קודי הנחה נוספים".
import codes from "./discount-codes.json";

export interface EquipmentBenefit {
  brand: string;
  hebrew?: string;
  discount: string; // למשל "25% הנחה"
  code: string;
  note?: string;
  details?: string[]; // שורות הסבר נוספות, למשל איך מממשים
  main?: boolean;
}

const gear: EquipmentBenefit[] = codes.gear;
export const mainBenefits = gear.filter((g) => g.main);
export const moreBenefits = gear.filter((g) => !g.main);
