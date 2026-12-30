import { useState } from 'react';
import { Copy, Plus, X } from 'lucide-react';
import type { DayAvailability } from '../types/meetle.ts';
import { parseDateKey, toDateKey } from '../lib/dates.ts';
import { Toggle } from './Toggle.tsx';

const inputClass =
  'rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';
const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-bold text-[var(--accent-ink)] transition hover:opacity-90 active:scale-[.98]';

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
  const [dateToBlock, setDateToBlock] = useState('');
  const todayKey = toDateKey(new Date());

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

  return (
    <section className="rise min-w-0 max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[clamp(1.6rem,3vw,2.15rem)] font-extrabold tracking-tight">
            Availability
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Weekly hours in {timezone}. Booking slots are generated automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={copyMondayToWeekdays}
          className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-xs font-bold transition hover:border-[var(--accent)] sm:w-auto"
        >
          <Copy size={13} /> Copy Mon to weekdays
        </button>
      </div>

      <div className="divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-4 sm:px-5">
        {hours.map((item, idx) => (
          <div
            key={item.day}
            className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-center justify-between gap-4 sm:w-44 sm:justify-start">
              <span className="w-24 text-sm font-extrabold">{item.day}</span>
              <Toggle
                on={item.on}
                label={`${item.day} available`}
                onChange={(on) =>
                  onChangeHours(hours.map((row, i) => (i === idx ? { ...row, on } : row)))
                }
              />
            </div>
            {item.on ? (
              <div className="flex flex-wrap items-center gap-2 text-sm sm:flex-nowrap">
                <input
                  type="time"
                  aria-label={`${item.day} start`}
                  value={item.start}
                  className={`${inputClass} min-w-0 flex-1 sm:flex-none`}
                  onChange={(e) =>
                    onChangeHours(
                      hours.map((row, i) =>
                        i === idx ? { ...row, start: e.target.value } : row,
                      ),
                    )
                  }
                />
                <span className="text-xs font-semibold text-[var(--muted)]">to</span>
                <input
                  type="time"
                  aria-label={`${item.day} end`}
                  value={item.end}
                  className={`${inputClass} min-w-0 flex-1 sm:flex-none`}
                  onChange={(e) =>
                    onChangeHours(
                      hours.map((row, i) =>
                        i === idx ? { ...row, end: e.target.value } : row,
                      ),
                    )
                  }
                />
              </div>
            ) : (
              <span className="text-sm font-semibold text-[var(--muted)]">Unavailable</span>
            )}
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-6">
        <h3 className="text-base font-extrabold">Blocked dates</h3>
        <p className="mt-0.5 text-sm text-[var(--muted)]">
          Holidays, travel, or focus days — guests cannot book on these dates.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="date"
            value={dateToBlock}
            min={todayKey}
            onChange={(e) => setDateToBlock(e.target.value)}
            className={`${inputClass} w-full sm:max-w-[220px]`}
            aria-label="Date to block"
          />
          <button
            type="button"
            className={`${primaryBtn} w-full sm:w-auto`}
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
              onToast('Date blocked — remember to save');
            }}
          >
            <Plus size={15} /> Block date
          </button>
        </div>

        {blocked.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {blocked.map((dateKey) => (
              <span
                key={dateKey}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface2)] px-3 py-1.5 text-xs font-bold"
              >
                {parseDateKey(dateKey).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
                <button
                  type="button"
                  aria-label={`Unblock ${dateKey}`}
                  onClick={() => onChangeBlocked(blocked.filter((d) => d !== dateKey))}
                >
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          className={`${primaryBtn} w-full px-7 py-3 disabled:opacity-60 sm:w-auto`}
          onClick={() => void onSave()}
        >
          {saving ? 'Saving…' : 'Save availability'}
        </button>
      </div>
    </section>
  );
}
