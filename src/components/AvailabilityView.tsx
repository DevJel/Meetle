import { useMemo, useState } from 'react';
import { CalendarOff, Clock, Copy, Globe, Plus, Save, X } from 'lucide-react';
import type { DayAvailability } from '../types/meetle.ts';
import { parseDateKey, toDateKey } from '../lib/dates.ts';
import { Toggle } from './Toggle.tsx';

type AvailabilitySubtab = 'hours' | 'blocked' | 'summary';

const inputClass =
  'rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 active:scale-[.98] disabled:opacity-50';
const secondaryBtn =
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]';

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number(n));
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

function formatDurationMinutes(mins: number): string {
  if (mins <= 0) return 'Invalid range';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m === 0) return `${h}h open`;
  return `${h}h ${m}m open`;
}

export function AvailabilityView({
  hours,
  blocked,
  timezone,
  saving = false,
  onChangeHours,
  onChangeBlocked,
  onSave,
  onToast,
}: {
  hours: DayAvailability[];
  blocked: string[];
  timezone: string;
  saving?: boolean;
  onChangeHours: (next: DayAvailability[]) => void;
  onChangeBlocked: (next: string[]) => void;
  onSave: () => Promise<void>;
  onToast: (message: string) => void;
}) {
  const [subtab, setSubtab] = useState<AvailabilitySubtab>('hours');
  const [dateToBlock, setDateToBlock] = useState('');
  const todayKey = toDateKey(new Date());

  const summary = useMemo(() => {
    let activeDays = 0;
    let totalMinutes = 0;
    let invalidDays = 0;
    for (const day of hours) {
      if (!day.on) continue;
      activeDays += 1;
      const diff = parseMinutes(day.end) - parseMinutes(day.start);
      if (diff <= 0) invalidDays += 1;
      else totalMinutes += diff;
    }
    const upcomingBlocked = blocked.filter((d) => d >= todayKey).length;
    return {
      activeDays,
      totalHours: totalMinutes / 60,
      invalidDays,
      upcomingBlocked,
    };
  }, [hours, blocked, todayKey]);

  function copyMondayToWeekdays() {
    const monday = hours[0];
    if (!monday) return;
    onChangeHours(
      hours.map((entry, idx) =>
        idx >= 1 && idx <= 4
          ? { ...entry, on: monday.on, start: monday.start, end: monday.end }
          : entry,
      ),
    );
    onToast('Copied Monday hours to Tue–Fri');
  }

  function applyWeekdaysNineToFive() {
    onChangeHours(
      hours.map((entry, idx) =>
        idx <= 4
          ? { ...entry, on: true, start: '09:00', end: '17:00' }
          : { ...entry, on: false },
      ),
    );
    onToast('Applied Mon–Fri 9:00 AM – 5:00 PM preset');
  }

  function applyEveryDayNineToFive() {
    onChangeHours(hours.map((entry) => ({ ...entry, on: true, start: '09:00', end: '17:00' })));
    onToast('Applied 7-day 9:00 AM – 5:00 PM preset');
  }

  return (
    <section className="rise min-w-0 max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1
            className="text-[clamp(1.65rem,2.8vw,2.1rem)] font-bold tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Availability
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Configure weekly working hours in <span className="font-medium text-[var(--ink)]">{timezone}</span>.
            Booking time slots adjust automatically for guests in any timezone.
          </p>
        </div>
        <button
          type="button"
          disabled={saving || summary.invalidDays > 0}
          className={primaryBtn}
          onClick={() => void onSave()}
        >
          <Save size={15} /> {saving ? 'Saving…' : 'Save availability'}
        </button>
      </div>

      {/* Real calculated schedule summary */}
      <div className="grid grid-cols-2 divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-[var(--muted)]">Open days</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{summary.activeDays} / 7</p>
        </div>
        <div className="border-l border-[var(--line)] px-4 py-3.5 sm:border-l-0 sm:px-5">
          <p className="text-xs font-medium text-[var(--muted)]">Weekly capacity</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">
            {summary.totalHours % 1 === 0 ? summary.totalHours : summary.totalHours.toFixed(1)}h
          </p>
        </div>
        <div className="border-t border-[var(--line)] px-4 py-3.5 sm:border-t-0 sm:px-5">
          <p className="text-xs font-medium text-[var(--muted)]">Blocked dates</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{summary.upcomingBlocked}</p>
        </div>
        <div className="border-l border-t border-[var(--line)] px-4 py-3.5 sm:border-l-0 sm:border-t-0 sm:px-5">
          <p className="text-xs font-medium text-[var(--muted)]">Active timezone</p>
          <p className="mt-1.5 truncate text-sm font-semibold text-[var(--ink)]">{timezone}</p>
        </div>
      </div>

      {summary.invalidDays > 0 && (
        <p className="rounded-lg border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-4 py-2.5 text-xs font-medium text-[var(--danger)]">
          One or more active days have an end time earlier than or equal to the start time. Fix
          those rows before saving.
        </p>
      )}

      {/* Subtabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-[var(--line)]" role="tablist" aria-label="Availability sections">
        {([
          { key: 'hours', label: 'Weekly Hours', Icon: Clock, count: summary.activeDays },
          { key: 'blocked', label: 'Blocked Dates', Icon: CalendarOff, count: summary.upcomingBlocked },
          { key: 'summary', label: 'Timezone & Rules', Icon: Globe },
        ] as const).map(({ key, label, Icon, ...rest }) => {
          const active = subtab === key;
          const count = 'count' in rest ? rest.count : undefined;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubtab(key)}
              className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 text-sm font-semibold transition ${
                active ? 'text-[var(--ink)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon size={15} className={active ? 'text-[var(--accent)]' : ''} />
              {label}
              {count !== undefined && count > 0 && (
                <span className="text-[11px] font-bold tabular-nums text-[var(--muted)]">{count}</span>
              )}
              {active && <span className="absolute inset-x-1 bottom-0 h-0.5 bg-[var(--accent)]" />}
            </button>
          );
        })}
      </div>

      {/* Quick Presets */}
      {subtab === 'hours' && (
      <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-medium text-[var(--muted)]">Quick presets:</span>
        <button type="button" onClick={copyMondayToWeekdays} className={secondaryBtn}>
          <Copy size={13} /> Copy Mon to Tue–Fri
        </button>
        <button type="button" onClick={applyWeekdaysNineToFive} className={secondaryBtn}>
          Mon–Fri 9:00–17:00
        </button>
        <button type="button" onClick={applyEveryDayNineToFive} className={secondaryBtn}>
          All week 9:00–17:00
        </button>
      </div>

      {/* Weekly schedule rows */}
      <div className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 sm:px-6">
        {hours.map((item, idx) => {
          const durationMins = item.on ? parseMinutes(item.end) - parseMinutes(item.start) : 0;
          const isInvalid = item.on && durationMins <= 0;

          return (
            <div
              key={item.day}
              className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center justify-between gap-4 sm:w-48 sm:justify-start">
                <span className="w-24 text-sm font-semibold text-[var(--ink)]">{item.day}</span>
                <Toggle
                  on={item.on}
                  label={`${item.day} available`}
                  onChange={(on) =>
                    onChangeHours(hours.map((row, i) => (i === idx ? { ...row, on } : row)))
                  }
                />
              </div>

              {item.on ? (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      aria-label={`${item.day} start`}
                      value={item.start}
                      className={`${inputClass} min-w-0 flex-1 tabular-nums sm:flex-none`}
                      onChange={(e) =>
                        onChangeHours(
                          hours.map((row, i) =>
                            i === idx ? { ...row, start: e.target.value } : row,
                          ),
                        )
                      }
                    />
                    <span className="text-xs text-[var(--muted)]">to</span>
                    <input
                      type="time"
                      aria-label={`${item.day} end`}
                      value={item.end}
                      className={`${inputClass} min-w-0 flex-1 tabular-nums sm:flex-none ${
                        isInvalid ? 'border-[var(--danger)]' : ''
                      }`}
                      onChange={(e) =>
                        onChangeHours(
                          hours.map((row, i) =>
                            i === idx ? { ...row, end: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </div>
                  <span
                    className={`min-w-[78px] text-xs tabular-nums sm:text-right ${
                      isInvalid ? 'font-semibold text-[var(--danger)]' : 'text-[var(--muted)]'
                    }`}
                  >
                    {formatDurationMinutes(durationMins)}
                  </span>
                </div>
              ) : (
                <span className="text-xs text-[var(--muted)]">Unavailable</span>
              )}
            </div>
          );
        })}
      </div>
      </div>
      )}

      {/* Blocked dates */}
      {subtab === 'blocked' && (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <CalendarOff size={18} className="mt-0.5 shrink-0 text-[var(--muted)]" />
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold">Date overrides &amp; blocked days</h3>
            <p className="mt-0.5 text-sm text-[var(--muted)]">
              Block holidays, travel, or focus days so guests cannot schedule on those dates.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="date"
            value={dateToBlock}
            min={todayKey}
            onChange={(e) => setDateToBlock(e.target.value)}
            className={`${inputClass} w-full tabular-nums sm:max-w-[220px]`}
            aria-label="Date to block"
          />
          <button
            type="button"
            className={`${secondaryBtn} w-full py-2.5 sm:w-auto`}
            onClick={() => {
              if (!dateToBlock) {
                onToast('Pick a date first');
                return;
              }
              if (blocked.includes(dateToBlock)) {
                onToast('That date is already blocked');
                return;
              }
              onChangeBlocked([...blocked, dateToBlock].sort());
              setDateToBlock('');
              onToast('Date blocked — click Save availability to apply');
            }}
          >
            <Plus size={14} /> Block date
          </button>
        </div>

        {blocked.length === 0 ? (
          <p className="mt-4 text-xs text-[var(--muted)]">
            No blocked dates scheduled. Guests can book any open day from your weekly hours above.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">
            {blocked.map((dateKey) => {
              const isPast = dateKey < todayKey;
              return (
                <div
                  key={dateKey}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <span className="tabular-nums">
                    <span className="font-semibold text-[var(--ink)]">
                      {parseDateKey(dateKey).toLocaleDateString('en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </span>
                    <span className="text-[var(--muted)]">
                      {' '}· {isPast ? 'Past date' : 'Blocked for guests'}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Unblock ${dateKey}`}
                    onClick={() => onChangeBlocked(blocked.filter((d) => d !== dateKey))}
                    className="inline-flex items-center gap-1 font-semibold text-[var(--muted)] transition-colors hover:text-[var(--danger)]"
                  >
                    <X size={13} /> Remove
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {subtab === 'summary' && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="text-base font-bold">Timezone &amp; scheduling behavior</h3>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Your weekly hours are stored in <span className="font-semibold text-[var(--ink)]">{timezone}</span>.
              Guests visiting your booking page automatically see available times converted to their local device timezone.
            </p>
          </div>
          <div className="grid gap-3 border-t border-[var(--line)] pt-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold text-[var(--muted)]">Open days per week</p>
              <p className="mt-1 font-bold tabular-nums">{summary.activeDays} days ({summary.totalHours % 1 === 0 ? summary.totalHours : summary.totalHours.toFixed(1)} total hours)</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-[var(--muted)]">Blocked upcoming dates</p>
              <p className="mt-1 font-bold tabular-nums">{summary.upcomingBlocked} date override{summary.upcomingBlocked === 1 ? '' : 's'}</p>
            </div>
          </div>
          <p className="text-xs text-[var(--muted)]">
            Adjust buffer times, minimum notice, and daily call caps inside <strong>Settings &rarr; Booking Rules</strong>.
          </p>
        </div>
      )}

      <div className="flex flex-col items-stretch justify-between gap-3 border-t border-[var(--line)] pt-4 sm:flex-row sm:items-center">
        <p className="text-xs text-[var(--muted)]">
          Changes apply immediately to your public booking page after saving.
        </p>
        <button
          type="button"
          disabled={saving || summary.invalidDays > 0}
          className={primaryBtn}
          onClick={() => void onSave()}
        >
          <Save size={15} /> {saving ? 'Saving…' : 'Save availability'}
        </button>
      </div>
    </section>
  );
}
