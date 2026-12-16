export function sanitizeAlphabeticName(value: string): string {
  return value.replace(/[^A-Za-z ]/g, "");
}

export function isAlphabeticName(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && /^[A-Za-z ]+$/.test(trimmed);
}
