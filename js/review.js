/* Game review: Stockfish scores every position, then each move is graded by how much
   winning chance it gave away (the same idea, and the same cut-offs, chess.com describes). */
import {START, VAL, isW, whiteToMove, legal, mv, fen, sqIndex} from "./rules.js";

export const GRADE = {
  book:{icon:"≡", text:"is a book move"},
  brilliant:{icon:"!!", text:"is brilliant"}, great:{icon:"!", text:"is a great move"}, best:{icon:"★", text:"is the best move"},
  excellent:{icon:"✓", text:"is excellent"}, good:{icon:"✓", text:"is good"}, forced:{icon:"→", text:"is forced"},
  inaccuracy:{icon:"?!", text:"is an inaccuracy"}, miss:{icon:"✕", text:"misses a chance"}, mistake:{icon:"?", text:"is a mistake"}, blunder:{icon:"??", text:"is a blunder"}
};

/* main lines of common openings; moves that follow one are book moves */
const BOOK = `e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6|e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4|e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6|e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5
e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5|e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5|e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6|e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5|e4 e5 Nf3 Nc6 Nc3 Nf6|e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5|e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6
e4 e5 Bc4 Nf6 d3|e4 e5 Bc4 Nc6|e4 e5 Bc4 Bc5|e4 e5 Nc3 Nf6 f4 d5|e4 e5 f4 exf4 Nf3 g5|e4 e5 d4 exd4 Qxd4 Nc6
e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6|e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5|e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6|e4 c5 Nf3 Nc6 Bb5 g6|e4 c5 c3 Nf6 e5 Nd5|e4 c5 Nc3 Nc6 g3 g6
e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7|e4 e6 d4 d5 Nc3 Bb4 e5 c5|e4 e6 d4 d5 e5 c5 c3 Nc6|e4 e6 d4 d5 exd5 exd5|e4 e6 d4 d5 Nd2 Nf6
e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5|e4 c6 d4 d5 e5 Bf5|e4 c6 d4 d5 exd5 cxd5|e4 d5 exd5 Qxd5 Nc3 Qa5|e4 d5 exd5 Nf6|e4 d6 d4 Nf6 Nc3 g6|e4 g6 d4 Bg7|e4 Nf6 e5 Nd5 d4 d6
d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O|d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5|d4 d5 c4 e6 Nf3 Nf6|d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4|d4 d5 c4 c6 Nf3 Nf6 Nc3 e6|d4 d5 c4 dxc4 Nf3 Nf6 e3 e6|d4 d5 Bf4 Nf6 e3 c5|d4 d5 Nf3 Nf6 c4 e6|d4 d5 Nf3 Nf6 Bf4
d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O|d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5|d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O|d4 Nf6 c4 e6 Nf3 b6 g3|d4 Nf6 c4 e6 g3 d5|d4 Nf6 c4 c5 d5 e6|d4 Nf6 Bf4|d4 Nf6 Nf3 g6|d4 f5 g3 Nf6
c4 e5 Nc3 Nf6|c4 c5 Nc3 Nc6|c4 Nf6 Nc3 e6|c4 e6|Nf3 d5 g3 Nf6 Bg2|Nf3 d5 c4|Nf3 Nf6 c4 g6|b3 e5 Bb2|f4 d5 Nf3`.split(/[|\n]/).map(l => l + " ");
const inBook = (g, i) => g.pos[0].b === START && g.pos[0].t === "w" && BOOK.some(l => l.startsWith(g.san.slice(0, i+1).join(" ") + " "));

let worker = null, waiting = null;
function engine(){
  if (worker) return worker;
  worker = new Worker("engine/stockfish.wasm.js");
  worker.onmessage = e => waiting?.line(String(e.data));
  worker.onerror = () => { const w = waiting; waiting = null; worker = null; w?.fail(new Error("engine failed")); };
  worker.postMessage("uci");
  worker.postMessage("setoption name MultiPV value 2");
  worker.postMessage("setoption name Contempt value 0");
  return worker;
}
let queue = Promise.resolve();
const cache = new Map();
/* score a position, always from white's side: [{cp, mate, uci}] with the best line first */
export function analyse(f, quick){
  const id = (quick ? "quick " : "") + f;
  if (cache.has(id)) return Promise.resolve(cache.get(id));
  const run = () => cache.has(id) ? cache.get(id) : new Promise((ok, fail) => {
    const lines = [], sign = f.split(" ")[1] === "w" ? 1 : -1, w = engine();
    const timer = setTimeout(() => { waiting = null; worker?.terminate(); worker = null; fail(new Error("engine timeout")); }, 20000);
    waiting = {
      fail:e => { clearTimeout(timer); fail(e); },
      line:l => {
        const m = l.match(/ multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*? pv (\S+)/);
        if (m) lines[m[1]-1] = m[2] === "mate" ? {mate:sign * m[3], uci:m[4]} : {cp:sign * m[3], uci:m[4]};
        if (l.startsWith("bestmove")) { clearTimeout(timer); waiting = null; cache.set(id, lines); ok(lines); }
      }
    };
    if (quick) w.postMessage("ucinewgame");        // forget earlier searches, so everyone gets the same result
    w.postMessage("position fen " + f);
    w.postMessage(quick ? "go depth 11" : "go depth 15 movetime 900");
  });
  return queue = queue.then(run, run);
}

/* white's winning chance, 0 to 1. This engine scores a pawn at about 1.6 times today's scale, hence PAWN */
const PAWN = 160;
export const chance = l => l.mate !== undefined ? (l.mate > 0 ? 1 : 0) : 1 / (1 + Math.exp(-0.368208 * l.cp / PAWN));
export const score = l => l.mate !== undefined ? (l.text || (l.mate < 0 ? "-M" : "M") + Math.abs(l.mate)) : (l.cp > 0 ? "+" : "") + (l.cp / PAWN).toFixed(1);

export function scorePosition(g, i, quick){
  if (i === g.pos.length - 1 && g.over) return Promise.resolve([g.over.mate ? {mate:g.over.win === "w" ? 1 : -1, text:"Mate"} : {cp:0}]);
  const black = g.pos[0].t === "b" ? 1 : 0;
  return analyse(fen(g.pos[i], g.half[i], 1 + (i + black >> 1)), quick);
}

/* does the move leave a piece that can be won for good? */
function sacrifice(s, n, {f, t}){
  const p = s.b[f].toLowerCase(); if (p === "p" || p === "k") return false;
  const won = s.b[t] === "." ? 0 : VAL[s.b[t].toLowerCase()];
  for (let i = 0; i < 64; i++) {
    if (n.b[i] === "." || isW(n.b[i]) !== whiteToMove(n) || !legal(n, i).includes(t)) continue;
    const c = mv(n, i, t);
    let back = 0;
    for (let j = 0; j < 64; j++) if (c.b[j] !== "." && isW(c.b[j]) === whiteToMove(c) && legal(c, j).includes(t)) { back = VAL[n.b[i].toLowerCase()]; break; }
    if (VAL[p] - won - back >= 2) return true;
  }
  return false;
}
const options = s => { let n = 0; for (let i = 0; i < 64; i++) if (s.b[i] !== "." && isW(s.b[i]) === whiteToMove(s)) n += legal(s, i).length; return n; };

/* grade the move from position i to i+1; A holds the scored positions */
export function grade(g, A, i){
  const a = A[i], z = A[i+1]; if (!a?.[0] || !z?.[0]) return null;
  const s = g.pos[i], m = g.moves[i], own = x => whiteToMove(s) ? chance(x) : 1 - chance(x);
  const u = a[0].uci, best = {f:sqIndex(u), t:sqIndex(u.slice(2)), p:u[4] || ""};
  const isBest = best.f === m.f && best.t === m.t && (best.p || "q") === (m.p || "q");
  const before = own(a[0]), after = own(z[0]), loss = isBest ? 0 : Math.max(0, before - after);
  const prev = i > 0 && A[i-1]?.[0] ? chance(A[i-1][0]) - chance(a[0]) : 0;
  const gift = whiteToMove(s) ? -prev : prev;       // what the opponent just gave away
  const retake = i > 0 && g.moves[i-1].t === m.t && g.pos[i-1].b[m.t] !== ".";
  let k;
  if (inBook(g, i)) k = "book";
  else if (options(s) === 1) k = "forced";
  else if (loss <= .02 && after >= .5 && before < .97 && sacrifice(s, g.pos[i+1], m)) k = "brilliant";
  else if (isBest) k = a[1] && !retake && after >= .4 && before - own(a[1]) >= .15 ? "great" : "best";
  else if (loss > .1 && gift > .1 && after >= .4) k = "miss";
  else k = loss <= .02 ? "excellent" : loss <= .05 ? "good" : loss <= .1 ? "inaccuracy" : loss <= .2 ? "mistake" : "blunder";
  return {k, best, isBest, loss, acc:Math.max(0, Math.min(100, 103.1668 * Math.exp(-4.354 * loss) - 3.1669))};
}
