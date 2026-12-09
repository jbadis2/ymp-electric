/**
 * PV Layout — beta gate: the tool is still in progress.
 */
import { t } from '../../i18n.js?v=__BUILD__';

export function createBetaGate(app) {
  const { $, map } = app;

  /* ── beta gate: the tool is still in progress ────────────────────── */
  // SHA-256 of "ympbeta:" + code; a light gate, not security.
  const BETA_HASH = 'fe9478bef2a13f845d190dcb35081ceea622a32a3aaa91e74c344aa69aae7bc3';
  const betaEl = $('#ly-beta');
  const betaInput = $('#ly-beta-code');
  const betaError = $('#ly-beta-err');
  let betaUnlocked = false;
  let betaAttempt = 0;
  try { localStorage.removeItem('ymp:beta'); } catch { /* storage unavailable */ }

  function betaGate() {
    betaEl.hidden = betaUnlocked;
    if (!betaUnlocked) betaInput.focus({ preventScroll: true });
  }
  async function betaTry() {
    const attempt = ++betaAttempt;
    const code = betaInput.value.trim().toLowerCase();
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ympbeta:${code}`));
    if (attempt !== betaAttempt) return;
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (hex !== BETA_HASH) { betaError.textContent = t('ly.beta.bad'); return; }
    betaUnlocked = true;
    betaInput.value = '';
    betaError.textContent = '';
    betaGate();
    map.redraw();
  }
  function betaReset() {
    betaAttempt++;
    betaUnlocked = false;
    betaEl.hidden = false;
    betaInput.value = '';
    betaError.textContent = '';
  }
  const betaOpen = () => betaUnlocked;
  $('#ly-beta-go').addEventListener('click', betaTry);
  betaInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') betaTry(); });

  return { betaGate, betaReset, betaOpen };
}
