/**
 * The clinic's timezone: the org's is `Asia/Kolkata` by default — the real clock, never the
 * prototype's simulated one (D15). In a file of its own, for the locale store reads it on the
 * first paint, where the rest of the clinic clock has no place.
 */
export const APP_TIME_ZONE = 'Asia/Kolkata';
