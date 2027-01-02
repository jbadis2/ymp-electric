export function toNumber(text, thousands = false) {
  let raw = text.replace(/\s+/g, '');
  const sign = /^-/.test(raw) ? -1 : 1;
  raw = raw.replace(/^[+-]/, '');
  const comma = raw.lastIndexOf(','), dot = raw.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) raw = comma > dot ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
  else if (thousands && /^[1-9]\d{0,2}([.,]\d{3})+$/.test(raw)) raw = raw.replace(/[.,]/g, '');
  else raw = raw.replace(',', '.');
  return /^\d*\.?\d+$|^\d+\.$/.test(raw) ? sign * Number(raw) : NaN;
}

const NUMBER = /\d+(?:[.,]\d+)*/g;

export function numbersIn(text, thousands = true) {
  const joined = thousands ? text.replace(/(^|[^\d.,])(\d{1,3}) (\d{3})(?= ?(?:k?[WV]|k?VA)\b|$)/g, '$1$2$3') : text;
  return [...joined.matchAll(NUMBER)].map((match) => ({
    value: toNumber(match[0], thousands), index: match.index, end: match.index + match[0].length, text: joined,
  })).filter(({ value }) => Number.isFinite(value));
}

export function bestSplit(centers, columns) {
  const k = centers.length, n = columns.length;
  if (!k) return [];
  if (k >= n) return columns.map((x) => nearest(centers, x));
  const cost = Array.from({ length: k + 1 }, () => Array(n + 1).fill(Infinity));
  const from = Array.from({ length: k + 1 }, () => Array(n + 1).fill(0));
  cost[0][0] = 0;
  for (let i = 1; i <= k; i++) {
    for (let end = i; end <= n - (k - i); end++) {
      for (let start = i - 1; start < end; start++) {
        const middle = (columns[start] + columns[end - 1]) / 2;
        const total = cost[i - 1][start] + Math.abs(centers[i - 1] - middle);
        if (total < cost[i][end] - 1e-6) {
          cost[i][end] = total;
          from[i][end] = start;
        }
      }
    }
  }
  const owner = Array(n);
  for (let i = k, end = n; i > 0; i--) {
    const start = from[i][end];
    for (let c = start; c < end; c++) owner[c] = i - 1;
    end = start;
  }
  return owner;
}

function nearest(centers, x) {
  let best = 0;
  for (let i = 1; i < centers.length; i++) if (Math.abs(centers[i] - x) < Math.abs(centers[best] - x)) best = i;
  return best;
}
