const OLD = {
  salt: 'e0a735ee4dc4490793dcce59f2479ce2',
  iterations: 600000,
  hash: '337cc29359f25d6f8abee5062fd6b3bf885c173ec7888b6b22e8adc4c9f25f44',
};

const bytes = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function isOldLogin(username, password, old = OLD) {
  if (!globalThis.crypto?.subtle) return false;
  const typed = new TextEncoder().encode(`${username.trim().toLowerCase()}\n${password}`);
  const material = await crypto.subtle.importKey('raw', typed, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(old.salt), iterations: old.iterations }, material, 256);
  return hex(bits) === old.hash;
}
