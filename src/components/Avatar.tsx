import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Camera, Trash2, Upload } from 'lucide-react';
import { isSafeAvatarUrl } from '../lib/media.ts';

export function Avatar({
  src,
  name,
  initials,
  size = 'md',
  className = '',
}: {
  src?: string;
  name?: string;
  initials?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const safeSrc = src && isSafeAvatarUrl(src) && !failed ? src : '';

  const fallbackInitials =
    initials?.trim() ||
    (name || 'M')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') ||
    'M';

  const dim =
    size === 'xs'
      ? 'h-7 w-7 text-[10px]'
      : size === 'sm'
        ? 'h-9 w-9 text-xs'
        : size === 'lg'
          ? 'h-16 w-16 text-xl'
          : size === 'xl'
            ? 'h-20 w-20 text-2xl'
            : 'h-11 w-11 text-sm';

  if (safeSrc) {
    return (
      <img
        src={safeSrc}
        alt={name ? `${name} profile photo` : 'Profile photo'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`shrink-0 rounded-full border border-[var(--line)] bg-[var(--surface2)] object-cover ${dim} ${className}`}
      />
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--accent)] font-extrabold text-[var(--accent-ink)] select-none ${dim} ${className}`}
      aria-label={name ? `${name} initials` : 'User initials'}
    >
      {fallbackInitials}
    </span>
  );
}

const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_RAW_BYTES = 5 * 1024 * 1024; // 5 MB input before client-side resize

async function resizeImageToDataUrl(file: File): Promise<string> {
  if (!ALLOWED_MIME.has(file.type)) {
    throw new Error('Choose a PNG, JPG, or WebP image.');
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error('Image must be smaller than 5 MB.');
  }

  const bitmapUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = bitmapUrl;
  });

  // Square center crop scaled to 256x256 JPEG/WebP
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable in this browser.');

  const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const sx = ((img.naturalWidth || img.width) - side) / 2;
  const sy = ((img.naturalHeight || img.height) - side) / 2;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

  const webp = canvas.toDataURL('image/webp', 0.86);
  const dataUrl = webp.startsWith('data:image/webp;base64,')
    ? webp
    : canvas.toDataURL('image/jpeg', 0.86);

  if (!isSafeAvatarUrl(dataUrl)) {
    throw new Error('Processed image is too large. Please try a simpler image.');
  }
  return dataUrl;
}

export function AvatarUploader({
  avatarUrl,
  name,
  initials,
  onChange,
  onError,
}: {
  avatarUrl?: string;
  name: string;
  initials: string;
  onChange: (nextDataUrl: string) => void;
  onError?: (msg: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);

  async function processFile(file: File | undefined) {
    if (!file) return;
    setProcessing(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      onChange(dataUrl);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setProcessing(false);
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    void processFile(e.target.files?.[0]);
    e.target.value = '';
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    void processFile(e.dataTransfer.files?.[0]);
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`flex flex-wrap items-center gap-4 rounded-xl border border-dashed p-4 transition-colors ${
        dragging
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
          : 'border-[var(--line)] bg-[var(--surface2)]/40'
      }`}
    >
      <div className="relative">
        <Avatar src={avatarUrl} name={name} initials={initials} size="lg" />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label="Change profile photo"
          className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--accent)] text-[var(--accent-ink)] transition-opacity hover:opacity-90"
        >
          <Camera size={13} />
        </button>
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Profile photo</p>
        <p className="mt-0.5 text-xs text-[var(--muted)]">
          PNG, JPG, or WebP · automatically cropped to square (256 × 256).
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={processing}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold transition-colors hover:border-[var(--accent)] disabled:opacity-50"
          >
            <Upload size={13} />
            {processing ? 'Processing…' : avatarUrl ? 'Replace photo' : 'Upload photo'}
          </button>
          {avatarUrl && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/10"
            >
              <Trash2 size={13} /> Remove
            </button>
          )}
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFileChange}
        className="sr-only"
      />
    </div>
  );
}
