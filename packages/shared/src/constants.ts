/** Stored money is always integer pence. Never pounds, never a float. */
export const MONEY_MINOR_UNIT = 'pence' as const;

/** Calendar dates and "today" use this IANA zone. */
export const APP_TIMEZONE = 'Europe/London' as const;

/** Interest rates are integer basis points. 5.25% AER is 525. */
export const RATE_UNIT = 'basis_points' as const;
