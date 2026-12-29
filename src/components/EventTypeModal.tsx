import { useState, type FormEvent } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import type { EventType, PlatformId } from '../types/meetle.ts';
import { EVENT_COLORS } from '../lib/defaults.ts';
import { makeId, toSlug } from '../lib/dates.ts';
import { PLATFORM_LIST } from '../lib/platforms.ts';
import { PlatformIcon } from './PlatformBadge.tsx';

const labelClass = 'mb-1.5 block text-xs font-bold uppercase tracking-wider text-[var(--muted)]';
const inputClass =
  'w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]';

const DURATION_PRESETS = [15, 20, 30, 45, 60, 90, 120];

export function EventTypeModal({
  initial,
  handle,
  onClose,
  onSave,
  onDelete,
}: {
  initial: EventType | null;
  handle: string;
  onClose: () => void;
  onSave: (eventType: EventType) => void;
  onDelete?: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [duration, setDuration] = useState(initial?.duration ?? 30);
  const [customDuration, setCustomDuration] = useState(
    initial && !DURATION_PRESETS.includes(initial.duration) ? String(initial.duration) : '',
  );
  const [description, setDescription] = useState(initial?.description ?? '');
  const [location, setLocation] = useState<PlatformId>(initial?.location ?? 'ms_teams');
  const [allowedPlatforms, setAllowedPlatforms] = useState<PlatformId[]>(
    initial?.allowedPlatforms?.length
      ? initial.allowedPlatforms
      : [initial?.location ?? 'ms_teams', 'zoom', 'google_meet'],
  );
  const [physicalAddress, setPhysicalAddress] = useState(initial?.physicalAddress ?? '');
  const [customUrl, setCustomUrl] = useState(initial?.customUrl ?? '');
  const [color, setColor] = useState(initial?.color ?? EVENT_COLORS[0]);
  const [price, setPrice] = useState(initial?.price ?? 'Free');
  const [question, setQuestion] = useState(
    initial?.question ?? 'What would you like to cover?',
  );
  const [error, setError] = useState('');

  const slug = toSlug(title);
  const effectiveDuration = customDuration ? Number(customDuration) : duration;

  function toggleAllowed(id: PlatformId) {
    if (id === location) return;
    setAllowedPlatforms((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function handleSelectPrimary(id: PlatformId) {
    setLocation(id);
    setAllowedPlatforms((prev) => (prev.includes(id) ? prev : [id, ...prev]));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) {
      setError('Please enter a title for this event type.');
      return;
    }
    if (!Number.isFinite(effectiveDuration) || effectiveDuration < 5 || effectiveDuration > 480) {
      setError('Duration must be between 5 and 480 minutes.');
      return;
    }
    if (
      customUrl.trim() &&
      !/^https?:\/\//i.test(customUrl.trim())
    ) {
      setError('Custom URL must start with https:// or http://');
      return;
    }
    setError('');
    onSave({
      id: initial?.id ?? `ev-${makeId()}`,
      localKey: initial?.localKey,
      recordId: initial?.recordId,
      title: title.trim(),
      duration: Math.round(effectiveDuration),
      description: description.trim(),
      location,
      allowedPlatforms: Array.from(new Set<PlatformId>([location, ...allowedPlatforms])),
      physicalAddress: physicalAddress.trim() || undefined,
      customUrl: customUrl.trim() || undefined,
      color,
      price: price.trim() || 'Free',
      active: initial?.active ?? true,
      slug,
      question: question.trim(),
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/45 px-4 py-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={initial ? 'Edit event type' : 'New event type'}
    >
      <div className="flex min-h-full items-center justify-center">
        <form
          onSubmit={handleSubmit}
          className="pop w-full max-w-2xl rounded-[26px] bg-[var(--surface)] p-6 shadow-2xl sm:p-7"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-xl font-extrabold">
              {initial ? 'Edit event type' : 'New event type'}
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="rounded-full border border-[var(--line)] p-2 transition hover:border-[var(--accent)]"
            >
              <X size={16} />
            </button>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <label className={labelClass} htmlFor="et-title">
                Title *
              </label>
              <input
                id="et-title"
                className={inputClass}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. 45 Min Architecture Review"
                autoFocus
              />
              <p className="mt-1 font-mono text-xs text-[var(--muted)]">
                /{handle}/{slug}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className={labelClass} htmlFor="et-dur">
                  Duration
                </label>
                <select
                  id="et-dur"
                  className={inputClass}
                  value={customDuration ? 'custom' : String(duration)}
                  onChange={(e) => {
                    if (e.target.value === 'custom') {
                      setCustomDuration(String(duration));
                    } else {
                      setCustomDuration('');
                      setDuration(Number(e.target.value));
                    }
                  }}
                >
                  {DURATION_PRESETS.map((d) => (
                    <option key={d} value={d}>
                      {d} minutes
                    </option>
                  ))}
                  <option value="custom">Custom...</option>
                </select>
              </div>
              {customDuration !== '' ? (
                <div>
                  <label className={labelClass} htmlFor="et-custom-dur">
                    Custom (min)
                  </label>
                  <input
                    id="et-custom-dur"
                    type="number"
                    min={5}
                    max={480}
                    className={inputClass}
                    value={customDuration}
                    onChange={(e) => setCustomDuration(e.target.value)}
                  />
                </div>
              ) : null}
              <div className={customDuration !== '' ? '' : 'sm:col-span-2'}>
                <label className={labelClass} htmlFor="et-price">
                  Price label
                </label>
                <input
                  id="et-price"
                  className={inputClass}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="Free"
                />
              </div>
            </div>

            <div>
              <label className={labelClass} htmlFor="et-desc">
                Description
              </label>
              <textarea
                id="et-desc"
                rows={2}
                className={inputClass}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What is this meeting for?"
              />
            </div>

            <div>
              <span className={labelClass}>Default platform</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
                {PLATFORM_LIST.map((platform) => {
                  const selected = location === platform.id;
                  return (
                    <button
                      key={platform.id}
                      type="button"
                      onClick={() => handleSelectPrimary(platform.id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-xs font-bold transition ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--line)] hover:border-[var(--accent)]'
                      }`}
                    >
                      <PlatformIcon platform={platform.id} size={13} />
                      <span className="truncate">{platform.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className={labelClass}>
                Additional platforms guests can pick upon scheduling
              </span>
              <div className="flex flex-wrap gap-2">
                {PLATFORM_LIST.map((platform) => {
                  const isPrimary = location === platform.id;
                  const checked = isPrimary || allowedPlatforms.includes(platform.id);
                  return (
                    <button
                      key={platform.id}
                      type="button"
                      disabled={isPrimary}
                      onClick={() => toggleAllowed(platform.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                        checked
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--line)] text-[var(--muted)] hover:border-[var(--accent)]'
                      } ${isPrimary ? 'opacity-90' : ''}`}
                    >
                      {checked ? <Check size={12} /> : <PlatformIcon platform={platform.id} size={12} />}
                      {platform.shortLabel}
                      {isPrimary ? ' (default)' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {(location === 'in_person' || allowedPlatforms.includes('in_person')) && (
              <div>
                <label className={labelClass} htmlFor="et-address">
                  In-person location / address
                </label>
                <input
                  id="et-address"
                  className={inputClass}
                  value={physicalAddress}
                  onChange={(e) => setPhysicalAddress(e.target.value)}
                  placeholder="e.g. BGC Studio, 26th St, Taguig"
                />
              </div>
            )}

            {(location === 'custom' || allowedPlatforms.includes('custom')) && (
              <div>
                <label className={labelClass} htmlFor="et-custom-url">
                  Custom meeting URL
                </label>
                <input
                  id="et-custom-url"
                  type="url"
                  className={inputClass}
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="https://whereby.com/your-room"
                />
              </div>
            )}

            <div>
              <span className={labelClass}>Accent color</span>
              <div className="flex flex-wrap gap-2">
                {EVENT_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Color ${swatch}`}
                    onClick={() => setColor(swatch)}
                    className={`h-8 w-8 rounded-full transition active:scale-90 ${
                      color === swatch
                        ? 'ring-2 ring-[var(--ink)] ring-offset-2 ring-offset-[var(--surface)]'
                        : ''
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className={labelClass} htmlFor="et-q">
                Booking question
              </label>
              <input
                id="et-q"
                className={inputClass}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />
            </div>

            {error && (
              <p className="rounded-xl bg-[var(--danger)]/10 px-3.5 py-2 text-sm font-semibold text-[var(--danger)]">
                {error}
              </p>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-5">
            {onDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] px-4 py-2 text-sm font-semibold text-[var(--danger)] transition hover:border-[var(--danger)]"
              >
                <Trash2 size={15} /> Delete
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="ml-auto rounded-full border border-[var(--line)] px-5 py-2.5 text-sm font-semibold transition hover:border-[var(--accent)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-bold text-[var(--accent-ink)] transition hover:opacity-90 active:scale-[.98]"
            >
              {initial ? 'Save changes' : 'Create event type'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
