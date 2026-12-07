const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function shortDate(iso: string): string {
  return day.format(new Date(iso));
}

export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
  if (minutes > -1) {
    return "Just now";
  }
  if (minutes > -60) {
    return relative.format(minutes, "minute");
  }
  if (minutes > -24 * 60) {
    return relative.format(Math.round(minutes / 60), "hour");
  }
  return shortDate(iso);
}
