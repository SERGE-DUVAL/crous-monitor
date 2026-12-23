import { config } from '../config';

/**
 * Scan interval for a given moment: fast during the day, slower at night
 * (few listings are released then), to keep the load on the CROUS site low.
 * Hours are read in the configured time zone (Europe/Paris by default).
 */

function hourIn(timeZone: string, at: Date): number {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(at);
  return Number(h) % 24;
}

export function isNightTime(at: Date = new Date()): boolean {
  const night = config.nightHours;
  if (!night) return false;
  const h = hourIn(config.timeZone, at);
  return night.start <= night.end ? h >= night.start && h < night.end : h >= night.start || h < night.end;
}

export function currentIntervalMinutes(at: Date = new Date()): number {
  return isNightTime(at) ? config.nightIntervalMinutes : config.checkIntervalMinutes;
}
