/** Calendar day YYYY-MM-DD in the given IANA timezone (defaults to Europe/Bratislava). */
export function todayInTimezone(timeZone = 'Europe/Bratislava'): string {
  return new Date().toLocaleDateString('en-CA', { timeZone });
}

/** Add calendar days to a YYYY-MM-DD string (UTC noon to avoid DST edge cases). */
export function addDaysToDateOnly(dateOnly: string, days: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return dt.toISOString().slice(0, 10);
}

/** Add calendar months to a YYYY-MM-DD string. */
export function addMonthsToDateOnly(dateOnly: string, months: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1 + months, d!));
  return dt.toISOString().slice(0, 10);
}
