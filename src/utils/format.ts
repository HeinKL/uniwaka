function startOfDay(d: Date) {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}

/** Mid-sentence: "today", "tomorrow" or "Thu, 17 Dec" (dates keep their capitals). */
export function dayInSentence(iso: string) {
  const day = formatDay(iso);
  return day === 'Today' || day === 'Tomorrow' ? day.toLowerCase() : day;
}

export function formatDay(iso: string) {
  const date = new Date(iso);
  const diff = Math.round(
    (startOfDay(date).getTime() - startOfDay(new Date()).getTime()) / 86_400_000,
  );
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return date.toLocaleDateString('en-NZ', { weekday: 'short', month: 'short', day: 'numeric' });
}

/** "Today, Fri 14 Nov", "Tomorrow, Sat 15 Nov" or "Mon 17 Nov", for the date picker field. */
export function formatPickerDay(date: Date) {
  const day = formatDay(date.toISOString());
  const full = date.toLocaleDateString('en-NZ', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return day === 'Today' || day === 'Tomorrow' ? `${day}, ${full}` : full;
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });
}

/**
 * A trip's time is always the time at the campus: when you arrive on the way to it, and when you
 * leave on the way home. Shown as "Arrive 8:00 am" or "Leave 4:30 pm".
 */
export function formatTripTime(trip: { direction: 'toCampus' | 'fromCampus'; departAt: string }) {
  return `${trip.direction === 'toCampus' ? 'Arrive' : 'Leave'} ${formatTime(trip.departAt)}`;
}

export function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}
