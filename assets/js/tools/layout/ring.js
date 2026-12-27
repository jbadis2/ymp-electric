export function ringHolds(ring, x, y) {
  if (!ring.length) return false;
  let holds = false, [px, py] = ring[ring.length - 1];
  for (const [qx, qy] of ring) {
    if (qy > y !== py > y) {
      const side = (qx - px) * (y - py) - (qy - py) * (x - px);
      if (qy > py ? side > 0 : side < 0) holds = !holds;
    }
    px = qx; py = qy;
  }
  return holds;
}
