export const SWATCH_PALETTE: Array<{ name: string; hex: string }> = [
  { name: 'Emerald', hex: '#1a9e6a' },
  { name: 'Teal', hex: '#0d9488' },
  { name: 'Blue', hex: '#3b82f6' },
  { name: 'Indigo', hex: '#4f46e5' },
  { name: 'Violet', hex: '#8b5cf6' },
  { name: 'Rose', hex: '#e11d48' },
  { name: 'Amber', hex: '#d97706' },
  { name: 'Slate', hex: '#64748b' },
];

export function isHexColor(value: string | undefined): value is string {
  return Boolean(value && /^#[0-9a-fA-F]{6}$/.test(value));
}

export function hexAlpha(hex: string | undefined, alphaHex: string): string {
  if (!isHexColor(hex)) return 'transparent';
  return `${hex}${alphaHex}`;
}
