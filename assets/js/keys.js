/** The letter of a key press in Latin lower case, whatever the keyboard layout: Ctrl+Ζ of a Greek one is Ctrl+Z. */
export function letterOf({ key, code }) {
  const own = String(key ?? '').toLowerCase();
  return own.length === 1 && own > '\u007f' && /^Key[A-Z]$/.test(code) ? code[3].toLowerCase() : own;
}
