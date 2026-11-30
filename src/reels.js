/* ---------- reels: how many reels of strip to order ----------
   Pure. Every tube strip and hub ring is cut from a reel in one piece (no soldered joins). The count is the fewest
   reels that hold every piece: an exhaustive search from the minimum (total ÷ reel) upwards, which is quick for the
   few dozen pieces here. If it ever takes too many steps, it falls back to largest-first packing (a few reels more
   at worst), and says so. */

/**
 * @param {number[]} pieces LEDs in each piece (one per tube strip and hub ring)
 * @param {number} perReel LEDs on one reel
 * @returns {{ reels: number[][], minimum: number, tooLong: number[], exact: boolean }} the pieces cut from each reel;
 *   the fewest reels if pieces could be joined; pieces longer than a reel (they'd need a join); whether the count is
 *   proven the fewest
 */
function packReels(pieces, perReel) {
  const tooLong = pieces.filter(n => n > perReel);
  const fit = pieces.filter(n => n > 0 && n <= perReel).sort((a, b) => b - a);
  const total = pieces.reduce((a, n) => a + Math.max(0, n), 0);
  const minimum = Math.ceil(total / perReel);
  // largest first, each into the first reel with room: the fallback, and the most reels the search needs to try
  const greedy = /** @type {number[][]} */ ([]), left = /** @type {number[]} */ ([]);
  fit.forEach(n => { const i = left.findIndex(r => r >= n); if (i >= 0) { greedy[i].push(n); left[i] -= n; } else { greedy.push([n]); left.push(perReel - n); } });
  let steps = 0;
  const tryReels = (/** @type {number} */ k) => {
    const room = Array(k).fill(perReel), cut = Array.from({ length: k }, () => /** @type {number[]} */ ([]));
    const place = (/** @type {number} */ i) => {
      if (i === fit.length) return true;
      if (++steps > 200000) throw new Error('too many steps');
      const tried = new Set();   // reels with the same room left are interchangeable
      for (let b = 0; b < k; b++) {
        if (room[b] < fit[i] || tried.has(room[b])) continue;
        tried.add(room[b]); room[b] -= fit[i]; cut[b].push(fit[i]);
        if (place(i + 1)) return true;
        room[b] += fit[i]; cut[b].pop();
      }
      return false;
    };
    return place(0) ? cut.filter(r => r.length) : null;
  };
  try {
    for (let k = Math.max(1, Math.ceil(fit.reduce((a, n) => a + n, 0) / perReel)); k < greedy.length; k++) {
      const cut = tryReels(k);
      if (cut) return { reels: cut, minimum, tooLong, exact: true };
    }
    return { reels: greedy, minimum, tooLong, exact: true };
  } catch (e) {
    return { reels: greedy, minimum, tooLong, exact: false };
  }
}

