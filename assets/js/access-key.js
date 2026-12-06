/**
 * YMP Electric — shared access key: one username + password that anyone who
 * knows it can use to open the tools, without an account of their own.
 * A plain script, loaded in <head> of index.html and login.html.
 *
 * Neither the username nor the password is written here: only a salted
 * PBKDF2-SHA-256 hash of "username\npassword" (username in lower case). To
 * change the key, compute a new hash, e.g. in Node:
 *   crypto.pbkdf2Sync(`${user}\n${pass}`, Buffer.from(salt, 'hex'), 600000, 32, 'sha256').toString('hex')
 * Empty hash → no shared key.
 */
window.YMP_KEY = {
  salt: 'e0a735ee4dc4490793dcce59f2479ce2',
  iterations: 600000,
  hash: '337cc29359f25d6f8abee5062fd6b3bf885c173ec7888b6b22e8adc4c9f25f44',
};
