const LIGATURES = { 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬀ': 'ff', 'ﬃ': 'ffi', 'ﬄ': 'ffl' };

export function plain(text) {
  return text
    .replace(/[ﬁﬂﬀﬃﬄ]/g, (c) => LIGATURES[c])
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[\u2010-\u2015\u2212\ufe63\uff0d]/g, '-')
    .replace(/[\u02d0\uff1a]/g, ':')
    .replace(/[\u223c\u301c\uff5e\u02dc]/g, '~')
    .replace(/[\u00d7\u2715\u2716\u2a2f]/g, 'x')
    .replace(/[\u0001\u00a0\u2000-\u200a\u202f\u3000]/g, ' ');
}

export function fold(text) {
  return plain(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ς/g, 'σ').replace(/[μm][ρp][ρp]([τt]?)(?![α-ω])/g, (m, t) => (t ? 'mppt' : 'mpp'))
    .replace(/\s+/g, ' ').trim();
}

function upright(item) {
  const { x, y, turn } = item;
  if (turn === 1) return { x: y, y: -x };
  if (turn === 2) return { x: -x, y: -y };
  if (turn === 3) return { x: -y, y: x };
  return { x, y };
}

function pieces(item) {
  const text = plain(item.str);
  const { x, y } = upright(item);
  const per = item.width / Math.max(1, text.length);
  const found = [];
  for (const match of text.matchAll(/\S+/g)) {
    found.push({
      text: match[0], x0: x + match.index * per, x1: x + (match.index + match[0].length) * per, y, size: item.size,
      loose: match.index > 0,
    });
  }
  return found;
}

function lineWords(line) {
  const words = [];
  for (const piece of line.sort((a, b) => a.x0 - b.x0)) {
    const last = words.at(-1);
    const size = Math.min(piece.size, last?.size ?? piece.size);
    if (last && !piece.loose && piece.x0 - last.x1 < 0.12 * size) {
      if (piece.x0 < last.x1 - 0.5 * size && last.text.endsWith(piece.text)) continue;
      last.text += piece.text;
      last.x1 = Math.max(last.x1, piece.x1);
      last.size = Math.max(last.size, piece.size);
    } else words.push({ ...piece });
  }
  return words;
}

function lineCells(words, gap) {
  const cells = [];
  for (const word of words) {
    const last = cells.at(-1);
    if (last && word.x0 - last.x1 < gap * Math.min(word.size, last.size)) {
      last.words.push(word);
      last.text += ` ${word.text}`;
      last.x1 = Math.max(last.x1, word.x1);
      last.size = Math.max(last.size, word.size);
    } else cells.push({ text: word.text, x0: word.x0, x1: word.x1, y: word.y, size: word.size, words: [word] });
  }
  return cells;
}

function levelRows(lines) {
  lines.sort((a, b) => a.y - b.y);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.pieces.length) continue;
    for (const other of lines.slice(i + 1)) {
      if (other.y - line.y > 12) break;
      if (!other.pieces.length || other.y - line.y > 0.55 * Math.min(line.size, other.size)) continue;
      const clash = other.pieces.some((a) => line.pieces.some((b) => a.x0 < b.x1 + 0.3 * a.size && a.x1 > b.x0 - 0.3 * a.size));
      if (clash) continue;
      if (other.pieces.length > line.pieces.length) line.y = other.y;
      line.pieces.push(...other.pieces);
      other.pieces = [];
    }
  }
}

function hangSmall(lines) {
  for (const line of lines) {
    for (const piece of [...line.pieces]) {
      let host = null;
      for (const other of lines) {
        if (Math.abs(other.y - piece.y) > 12) continue;
        for (const near of other.pieces) {
          if (near === piece || piece.size > 0.82 * near.size || !/[\p{L})\d]$/u.test(near.text)) continue;
          const drop = Math.abs(piece.y - near.y);
          const gap = piece.x0 - near.x1;
          if (drop > 0.6 * near.size || gap < -0.25 * near.size || gap > 0.35 * near.size) continue;
          if (!host || gap < host.gap) host = { near, line: other, gap };
        }
      }
      if (!host || !/^[\p{L}\d)*,.]{1,8}$/u.test(piece.text) || (/^\d/.test(piece.text) && !/\p{L}$/u.test(host.near.text))) continue;
      line.pieces.splice(line.pieces.indexOf(piece), 1);
      if (/\p{L}$/u.test(host.near.text)) {
        host.near.text += piece.text;
        host.near.x1 = Math.max(host.near.x1, piece.x1);
      }
    }
  }
}

export function pageViews(pages) {
  const views = [];
  for (const { number, items } of pages) {
    for (const turn of [0, 1, 2, 3]) {
      const all = items.filter((item) => item.turn === turn && item.size > 1).flatMap(pieces);
      if (all.length < 4) continue;
      const lines = [];
      for (const piece of all.sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
        const line = lines.findLast((l) => Math.abs(l.y - piece.y) < 0.3 * Math.min(l.size, piece.size));
        if (line) line.pieces.push(piece);
        else lines.push({ y: piece.y, size: piece.size, pieces: [piece] });
      }
      hangSmall(lines);
      levelRows(lines);
      const rows = lines.filter((line) => line.pieces.length).map(({ y, pieces: content }) => {
        const words = lineWords(content);
        return { y, words, cells: lineCells(words, 0.75), text: words.map((w) => w.text).join(' ') };
      });
      views.push({ page: number, turn, rows });
    }
  }
  return views;
}
