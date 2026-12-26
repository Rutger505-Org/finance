import type { Day } from "./dates";

/** Calendar weeks run Monday–Sunday. */

/** Monday of the week (Mon–Sun) containing `day`. Day 0 (1970-01-01) is a Thursday. */
export const startOfWeek = (day: Day): Day => day - ((((day + 3) % 7) + 7) % 7);

/** 0 = Monday ... 6 = Sunday. */
export const weekday = (day: Day): number => day - startOfWeek(day);

export const weekdayNames = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];
