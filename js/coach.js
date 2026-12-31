/* Rates moves while a game is being played. Every player's app works the rating out for itself, with a
   fixed search depth and an empty memory each time, so they all come to the same answer. */
import {scorePosition, grade} from "./review.js";

export function makeCoach(changed, depth = Infinity){     // depth: how many of the latest moves to rate
  let G = null, A = [], job = 0;
  async function run(){
    const mine = ++job, g = G, scores = A, n = g.pos.length - 1;
    try {
      for (let i = n; i >= Math.max(0, n - depth - 1); i--) {      // newest first
        if (scores[i]) continue;
        const line = await scorePosition(g, i, true);
        if (job !== mine) return;
        scores[i] = line; changed();
      }
    } catch (e) { console.warn("Rating moves:", e); }
  }
  return {
    watch(g){                                      // the game to follow, or null to stop
      if (g === G || (g && G && g.start === G.start && g.m === G.m)) { G = g; return; }
      if (!(g && G && g.start === G.start && g.m.startsWith(G.m))) A = [];
      G = g; if (g && g.moves.length) run(); else job++;
    },
    /* the move from position i to i+1. The position before it counts too, so wait for that */
    grade:i => G && i >= 0 && i < G.moves.length && (i === 0 || A[i-1]) ? grade(G, A, i) : null
  };
}
