export function letterOf({ key, code }) {
  const own = String(key ?? '').toLowerCase();
  return own.length === 1 && own > '\u007f' && /^Key[A-Z]$/.test(code) ? code[3].toLowerCase() : own;
}
