import type { Booking, DayAvailability, Settings } from '../types/meetle.ts';

export const pad2 = (value: number): string => String(value).padStart(2, '0');

export const toDateKey = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

export const parseDateKey = (dateKey: string): Date => {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
};

export const formatLongDate = (dateKey: string): string =>
  parseDateKey(dateKey).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

export const formatShortDate = (dateKey: string): string =>
  parseDateKey(dateKey).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

export const formatTime12h = (time24: string): string => {
  const [hour = 0, minute = 0] = time24.split(':').map(Number);
  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${pad2(minute)} ${period}`;
};

export const toSlug = (title: string): string =>
  title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'meeting';

export const makeId = (): string =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ML';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getDaySchedule(dateKey: string, hours: DayAvailability[]): DayAvailability | undefined {
  const dayIndex = parseDateKey(dateKey).getDay();
  return hours[(dayIndex + 6) % 7];
}

export function isDateBookable(
  dateKey: string,
  todayKey: string,
  blocked: string[],
  hours: DayAvailability[],
  bookings: Booking[],
  maxPerDay: number,
  excludeBookingId?: string | null,
): boolean {
  if (dateKey < todayKey) return false;
  if (blocked.includes(dateKey)) return false;
  const schedule = getDaySchedule(dateKey, hours);
  if (!schedule || !schedule.on) return false;
  const count = bookings.filter(
    (b) => b.date === dateKey && b.id !== excludeBookingId,
  ).length;
  return count < maxPerDay;
}

export interface TimeSlotOption {
  time: string;
  taken: boolean;
}

function toMinutes(time24: string): number {
  const [h = 0, m = 0] = time24.split(':').map(Number);
  return h * 60 + m;
}

export function buildTimeSlots(params: {
  dateKey: string;
  duration: number;
  hours: DayAvailability[];
  bookings: Booking[];
  settings: Settings;
  excludeBookingId?: string | null;
}): TimeSlotOption[] {
  const { dateKey, duration, hours, bookings, settings, excludeBookingId } = params;
  const schedule = getDaySchedule(dateKey, hours);
  if (!schedule || !schedule.on) return [];

  const startMin = toMinutes(schedule.start);
  const endMin = toMinutes(schedule.end);
  if (endMin <= startMin) return [];

  const step = Math.max(15, Math.min(30, duration));
  const buffer = Math.max(0, settings.buffer || 0);
  const minNoticeCutoff = Date.now() + Math.max(0, settings.minNotice || 0) * 3_600_000;

  const existing = bookings.filter(
    (b) => b.date === dateKey && b.id !== excludeBookingId,
  );
  if (existing.length >= Math.max(1, settings.maxPerDay || 6)) {
    return [];
  }

  const slots: TimeSlotOption[] = [];
  for (let current = startMin; current + duration <= endMin; current += step) {
    const time = `${pad2(Math.floor(current / 60))}:${pad2(current % 60)}`;
    const slotStartDate = new Date(`${dateKey}T${time}:00`);
    if (slotStartDate.getTime() < minNoticeCutoff) continue;

    const slotStart = current;
    const slotEnd = current + duration;
    const taken = existing.some((booking) => {
      const bStart = toMinutes(booking.time);
      const bEnd = bStart + booking.duration;
      return slotStart < bEnd + buffer && slotEnd + buffer > bStart;
    });

    slots.push({ time, taken });
  }

  return slots;
}
