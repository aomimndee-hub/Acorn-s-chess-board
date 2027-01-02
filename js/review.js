/* Game review: Stockfish scores every position, then each move is graded by how much
   winning chance it gave away (the same idea, and the same cut-offs, chess.com describes). */
import {START, VAL, isW, whiteToMove, legal, mv, fen, sqIndex, sqName, gen, attacked, hasMove, inCheck} from "./rules.js";

/* in the order chess.com lists them; the pictures are map/rate-<key>.webp */
export const GRADE = {
  brilliant:{name:"Brilliant", text:"is brilliant"}, great:{name:"Great", text:"is a great move"}, best:{name:"Best", text:"is the best move"},
  excellent:{name:"Excellent", text:"is excellent"}, good:{name:"Good", text:"is good"}, book:{name:"Book", text:"is a book move"}, forced:{name:"Forced", text:"is forced"},
  tricky:{name:"Tricky", text:"is a tricky move"}, inaccuracy:{name:"Inaccuracy", text:"is an inaccuracy"}, mistake:{name:"Mistake", text:"is a mistake"},
  miss:{name:"Miss", text:"misses a chance"}, blunder:{name:"Blunder", text:"is a blunder"}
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
export const inBook = (g, i) => g.pos[0].b === START && g.pos[0].t === "w" && BOOK.some(l => l.startsWith(g.san.slice(0, i+1).join(" ") + " "));

/* a few engines side by side, started when there is work for them */
export const LANES = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) >> 1));
const crew = [], jobs = [], cache = new Map(), pending = new Map();
function hire(){
  const w = new Worker("engine/stockfish.wasm.js"), e = {w, job:null, timer:0, rest:0};
  w.onmessage = m => e.job && read(e, String(m.data));
  w.onerror = () => quit(e, new Error("engine failed"));
  for (const c of ["uci", "setoption name Contempt value 0"]) w.postMessage(c);
  crew.push(e);
  return e;
}
function quit(e, why){
  clearTimeout(e.timer); clearTimeout(e.rest); e.w.terminate();
  const k = crew.indexOf(e); if (k >= 0) crew.splice(k, 1);
  const j = e.job; e.job = null; j?.fail(why);
  pump();
}
function pump(){
  while (jobs.length) {
    const e = crew.find(c => !c.job) || (crew.length < LANES ? hire() : null); if (!e) return;
    const j = e.job = jobs.shift();
    clearTimeout(e.rest);
    e.timer = setTimeout(() => quit(e, new Error("engine timeout")), 20000);
    e.w.postMessage("setoption name MultiPV value " + j.count);
    if (j.fresh) e.w.postMessage("ucinewgame");    // forget earlier searches, so everyone gets the same result
    e.w.postMessage("position fen " + j.f);
    e.w.postMessage("go " + j.go);
  }
}
function read(e, l){
  const j = e.job, m = l.match(/ multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*? pv (\S+)/);
  if (m) j.lines[m[1]-1] = m[2] === "mate" ? {mate:j.sign * m[3], uci:m[4]} : {cp:j.sign * m[3], uci:m[4]};
  if (!l.startsWith("bestmove")) return;
  clearTimeout(e.timer); e.job = null; j.ok(j.lines);
  if (crew.length > 1) e.rest = setTimeout(() => quit(e), 30000);   // spare engines give their memory back
  pump();
}
/* search a position. Scores are always from white's side: [{cp, mate, uci}] with the best line first */
export function search(f, {go, count = 2, fresh = true, soon = true}){
  const id = [f, go, count].join("|");
  if (cache.has(id)) return Promise.resolve(cache.get(id));
  if (!pending.has(id)) pending.set(id, new Promise((ok, fail) => {
    jobs[soon ? "unshift" : "push"]({f, go, count, fresh, ok, fail, lines:[], sign:f.split(" ")[1] === "w" ? 1 : -1});
    pump();
  }).then(lines => { cache.set(id, lines); return lines; }).finally(() => pending.delete(id)));
  return pending.get(id);
}
const analyse = (f, quick) => search(f, quick ? {go:"depth 11"} : {go:"depth 15 movetime 900", fresh:false, soon:false});
/* a position of a game the way engines want it */
export const fenOf = (g, i) => fen(g.pos[i], g.half[i], 1 + (i + (g.pos[0].t === "b" ? 1 : 0) >> 1));

/* white's winning chance, 0 to 1. This engine scores a pawn at about 1.6 times today's scale, hence PAWN */
const PAWN = 160;
export const chance = l => l.mate !== undefined ? (l.mate > 0 ? 1 : 0) : 1 / (1 + Math.exp(-0.368208 * l.cp / PAWN));
export const score = l => l.mate !== undefined ? (l.text || (l.mate < 0 ? "-M" : "M") + Math.abs(l.mate)) : (l.cp > 0 ? "+" : "") + (l.cp / PAWN).toFixed(1);

export function scorePosition(g, i, quick){
  if (i === g.pos.length - 1 && g.over) return Promise.resolve([g.over.mate ? {mate:g.over.win === "w" ? 1 : -1, text:"Mate"} : {cp:0}]);
  return analyse(fenOf(g, i), quick);
}

/* does the move leave a piece that can be won for good? */
export function sacrifice(s, n, {f, t}){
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
/* what the side to move can win with one capture, allowing for one recapture */
function grab(s){
  const me = whiteToMove(s); let top = 0;
  for (let i = 0; i < 64; i++) if (s.b[i] !== "." && isW(s.b[i]) === me) for (const t of gen(s.b, i, s.e, true)) {
    if (s.b[t] === "." || isW(s.b[t]) === me) continue;
    const v = VAL[s.b[t].toLowerCase()]; if (v <= top || !legal(s, i).includes(t)) continue;
    const c = mv(s, i, t); top = Math.max(top, attacked(c.b, t, !me) ? v - VAL[s.b[i].toLowerCase()] : v);
  }
  return top;
}
/* what the other side wins by taking the piece on q, after my best capture in return */
function loses(n, q, won = 0){
  const foe = whiteToMove(n), v = VAL[n.b[q].toLowerCase()] - won;
  if (v < 2 || !attacked(n.b, q, foe)) return false;
  for (let i = 0; i < 64; i++) if (n.b[i] !== "." && isW(n.b[i]) === foe && legal(n, i).includes(q) && v - grab(mv(n, i, q)) >= 2) return true;
  return false;
}
/* does the move leave another piece to be taken, that could have been kept? */
function leaves(s, n, m){
  if (inCheck(s)) return false;
  const me = whiteToMove(s), won = s.b[m.t] === "." ? 0 : VAL[s.b[m.t].toLowerCase()];
  for (let q = 0; q < 64; q++) {
    const c = n.b[q]; if (q === m.t || c === "." || isW(c) !== me || "pk".includes(c.toLowerCase()) || !loses(n, q, won)) continue;
    if (s.b[q] !== c || !loses({...s, t:me ? "b" : "w", e:-1}, q)) return true;         // the move itself puts it up for capture
    if (legal(s, q).some(t => !loses(mv(s, q, t), t, s.b[t] === "." ? 0 : VAL[s.b[t].toLowerCase()]))) return true;    // it had somewhere to go
  }
  return false;
}
/* a piece given up, moved or left behind. Promoting doesn't count */
export const gives = (s, n, m) => !m.p && (sacrifice(s, n, m) || leaves(s, n, m));
/* brilliant moves need a game that isn't won anyway: a is the scored position, own the mover's view, u the move */
export const open = (a, own, u) => { const other = a[0].uci.slice(0, 4) === u.slice(0, 4) ? a[1] : a[0]; return !other || own(other) < .97; };

const options = s => { let n = 0; for (let i = 0; i < 64; i++) if (s.b[i] !== "." && isW(s.b[i]) === whiteToMove(s)) n += legal(s, i).length; return n; };

/* could the side that just moved mate next, if the other side did nothing? */
function mateThreat(n){
  if (inCheck(n)) return false;                    // a check has to be answered, so it is not a quiet threat
  const s = {...n, t:whiteToMove(n) ? "b" : "w", e:-1};
  for (let i = 0; i < 64; i++) if (s.b[i] !== "." && isW(s.b[i]) === whiteToMove(s)) for (const t of legal(s, i)) {
    const c = mv(s, i, t); if (inCheck(c) && !hasMove(c)) return true;
  }
  return false;
}
/* does the piece on t hit two things worth having, without being up for capture itself? */
function fork(n, t){
  const foe = whiteToMove(n), worth = VAL[n.b[t].toLowerCase()];
  for (let i = 0; i < 64; i++) if (n.b[i] !== "." && isW(n.b[i]) === foe && legal(n, i).includes(t)) return false;
  return gen(n.b, t, -1, true).filter(q => {
    const p = n.b[q]; if (p === "." || isW(p) !== foe) return false;
    const v = VAL[p.toLowerCase()];
    return p.toLowerCase() === "k" || (worth && v > worth) || (v >= 3 && !attacked(n.b, q, foe));
  }).length >= 2;
}
/* chess.com's Tricky label: a good move or an inaccuracy that sets the opponent a hard problem, by a sacrifice,
   a mate threat or a fork, when the best move doesn't do the same. Stepping back doesn't count */
function tricky(s, m, best){
  const n = mv(s, m.f, m.t, m.p), b = mv(s, best.f, best.t, best.p), step = (m.t>>3) - (m.f>>3);
  if (s.b[m.t] === "." && !inCheck(n) && (whiteToMove(s) ? step > 0 : step < 0)) return false;
  return (sacrifice(s, n, m) && !sacrifice(s, b, best)) || (mateThreat(n) && !mateThreat(b)) || (fork(n, m.t) && !fork(b, best.t));
}

/* grade the move from position i to i+1; A holds the scored positions */
const graded = new WeakMap();                      // by position, because the same move is asked about on every redraw
export function grade(g, A, i){
  const a = A[i], z = A[i+1], p = A[i-1]; if (!a?.[0] || !z?.[0]) return null;
  const was = graded.get(g.pos[i+1]);
  if (was && was.a === a && was.z === z && was.p === p) return was.v;
  const v = work(g, A, i); graded.set(g.pos[i+1], {a, z, p, v});
  return v;
}
function work(g, A, i){
  const a = A[i], z = A[i+1];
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
  else if (loss <= .02 && after >= .5 && open(a, own, sqName(m.f) + sqName(m.t)) && gives(s, g.pos[i+1], m)) k = "brilliant";
  else if (isBest) k = a[1] && !retake && after >= .4 && before - own(a[1]) >= .15 ? "great" : "best";
  else if (loss > .1 && gift > .1 && after >= .4) k = "miss";
  else if (loss > .02 && loss <= .1 && !retake && tricky(s, m, best)) k = "tricky";
  else k = loss <= .02 ? "excellent" : loss <= .05 ? "good" : loss <= .1 ? "inaccuracy" : loss <= .2 ? "mistake" : "blunder";
  return {k, best, isBest, loss, acc:Math.max(0, Math.min(100, 103.1668 * Math.exp(-4.354 * loss) - 3.1669))};
}
