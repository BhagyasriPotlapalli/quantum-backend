export function nextDailySessionExpiry(
  now: Date,
  expiryHour: number,
  expiryMinute: number,
  timezone = "Asia/Kolkata",
): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(now);

  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const hour = get("hour") === 24 ? 0 : get("hour");
  const minute = get("minute");
  const second = get("second");

  const localNowAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetMs = localNowAsUtc - now.getTime();

  let targetLocalAsUtc = Date.UTC(year, month - 1, day, expiryHour, expiryMinute, 0);
  if (targetLocalAsUtc <= localNowAsUtc) {
    targetLocalAsUtc += 24 * 60 * 60 * 1000;
  }
  return new Date(targetLocalAsUtc - offsetMs);
}

export function marketDateString(date: Date = new Date(), timezone = "Asia/Kolkata"): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
