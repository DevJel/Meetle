import type { Booking } from '../types/meetle.ts';
import { getPlatformMeta, isHttpUrl } from './platforms.ts';

function toUtcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export function getBookingStartEnd(booking: Booking): { start: Date; end: Date } {
  const start = new Date(`${booking.date}T${booking.time}:00`);
  const end = new Date(start.getTime() + booking.duration * 60_000);
  return { start, end };
}

export function buildCalendarLinks(booking: Booking, hostName = 'Jelvan Ricolcol') {
  const { start, end } = getBookingStartEnd(booking);
  const platform = getPlatformMeta(booking.location);
  const joinLink = booking.meetingLink || booking.zoomLink || '';
  const summary = `${booking.eventTitle} (${platform.shortLabel}) with ${hostName}`;

  const detailsLines = [
    `Platform: ${platform.label}`,
    `Join: ${joinLink}`,
  ];
  if (booking.meetingId && booking.meetingId !== '—') {
    detailsLines.push(`Meeting ID: ${booking.meetingId}`);
  }
  if (booking.passcode && booking.passcode !== '—') {
    detailsLines.push(`Passcode: ${booking.passcode}`);
  }
  detailsLines.push(`Manage booking: ${booking.meetleLink}`);

  const encodedSummary = encodeURIComponent(summary);
  const encodedDetails = encodeURIComponent(detailsLines.join('\n'));
  const encodedLocation = encodeURIComponent(isHttpUrl(joinLink) ? joinLink : platform.label);

  return {
    start,
    end,
    google: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodedSummary}&dates=${toUtcStamp(start)}/${toUtcStamp(end)}&details=${encodedDetails}&location=${encodedLocation}`,
    outlookLive: `https://outlook.live.com/calendar/0/deeplink/compose?path=/calendar/action/compose&rru=addevent&subject=${encodedSummary}&startdt=${encodeURIComponent(start.toISOString())}&enddt=${encodeURIComponent(end.toISOString())}&body=${encodedDetails}&location=${encodedLocation}`,
    outlook365: `https://outlook.office.com/calendar/0/deeplink/compose?path=/calendar/action/compose&rru=addevent&subject=${encodedSummary}&startdt=${encodeURIComponent(start.toISOString())}&enddt=${encodeURIComponent(end.toISOString())}&body=${encodedDetails}&location=${encodedLocation}`,
    yahoo: `https://calendar.yahoo.com/?v=60&title=${encodedSummary}&st=${toUtcStamp(start)}&et=${toUtcStamp(end)}&desc=${encodedDetails}&in_loc=${encodedLocation}`,
  };
}

export function buildIcsContent(
  booking: Booking,
  hostName = 'Jelvan Ricolcol',
  hostEmail = 'jelvan@meetle.app',
  options?: { method?: 'PUBLISH' | 'REQUEST' | 'CANCEL'; status?: 'CONFIRMED' | 'CANCELLED'; sequence?: number },
): string {
  const { start, end } = getBookingStartEnd(booking);
  const platform = getPlatformMeta(booking.location);
  const joinLink = booking.meetingLink || booking.zoomLink || '';
  const method = options?.method ?? 'PUBLISH';
  const status = options?.status ?? 'CONFIRMED';
  const sequence = options?.sequence ?? 0;
  const descriptionLines = [
    `Platform: ${platform.label}`,
    status !== 'CANCELLED' ? `Join: ${joinLink}` : 'This meeting has been cancelled.',
  ];
  if (status !== 'CANCELLED' && booking.meetingId && booking.meetingId !== '—') {
    descriptionLines.push(`Meeting ID: ${booking.meetingId}`);
  }
  if (status !== 'CANCELLED' && booking.passcode && booking.passcode !== '—') {
    descriptionLines.push(`Passcode: ${booking.passcode}`);
  }
  if (booking.notes) {
    descriptionLines.push(`Notes: ${booking.notes}`);
  }
  descriptionLines.push(`MEETLE: ${booking.meetleLink}`);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MEETLE//Scheduling Platform//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(booking.id)}@meetle.app`,
    `DTSTAMP:${toUtcStamp(new Date())}`,
    `DTSTART:${toUtcStamp(start)}`,
    `DTEND:${toUtcStamp(end)}`,
    `SEQUENCE:${sequence}`,
    `SUMMARY:${escapeIcsText(`${booking.eventTitle} (${platform.shortLabel}) with ${hostName}`)}`,
    `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
    `LOCATION:${escapeIcsText(isHttpUrl(joinLink) ? joinLink : platform.label)}`,
    `ORGANIZER;CN=${escapeIcsText(hostName)}:mailto:${escapeIcsText(hostEmail)}`,
    ...booking.guests.map(
      (guest) => `ATTENDEE;RSVP=TRUE:mailto:${escapeIcsText(guest)}`,
    ),
    `STATUS:${status}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return lines.join('\r\n');
}

export function downloadBookingIcs(
  booking: Booking,
  hostName = 'Jelvan Ricolcol',
  hostEmail = 'jelvan@meetle.app',
): void {
  const ics = buildIcsContent(booking, hostName, hostEmail);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `meetle-${booking.id.slice(0, 10)}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
