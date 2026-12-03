/** UTC so a row can never contradict a server timestamp. */
export function formatUtcDate(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${twoDigits(date.getUTCMonth() + 1)}-${twoDigits(date.getUTCDate())}`;
}

export function formatUtcDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  return `${formatUtcDate(timestamp)} ${twoDigits(date.getUTCHours())}:${twoDigits(date.getUTCMinutes())}`;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}
