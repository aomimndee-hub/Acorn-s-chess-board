/* Game review: Stockfish scores every position, then each move is graded by how much
   winning chance it gave away (the same idea, and the same cut-offs, chess.com describes).
   What chess.com leaves unsaid was set by comparing with its verdicts on 2,049 moves of real games. */
import {START, VAL, isW, whiteToMove, legal, mv, fen, sqIndex, sqName, gen, attacked, inCheck} from "./rules.js";
import {named} from "./book.js";

/* in the order chess.com lists them; the pictures are map/rate-<key>.webp */
export const GRADE = {
  brilliant:{name:"Brilliant", text:"is brilliant"}, great:{name:"Great", text:"is a great move"}, best:{name:"Best", text:"is the best move"},
  excellent:{name:"Excellent", text:"is excellent"}, good:{name:"Good", text:"is good"}, book:{name:"Book", text:"is a book move"}, forced:{name:"Forced", text:"is forced"},
  tricky:{name:"Tricky", text:"is a tricky move"}, inaccuracy:{name:"Inaccuracy", text:"is an inaccuracy"}, mistake:{name:"Mistake", text:"is a mistake"},
  miss:{name:"Miss", text:"misses a chance"}, blunder:{name:"Blunder", text:"is a blunder"}
};

/* main lines of common openings, for the bots */
const BOOK = `e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6|e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4|e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6|e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5
e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5|e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5|e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6|e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5|e4 e5 Nf3 Nc6 Nc3 Nf6|e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5|e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6
e4 e5 Bc4 Nf6 d3|e4 e5 Bc4 Nc6|e4 e5 Bc4 Bc5|e4 e5 Nc3 Nf6 f4 d5|e4 e5 f4 exf4 Nf3 g5|e4 e5 d4 exd4 Qxd4 Nc6
e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6|e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5|e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6|e4 c5 Nf3 Nc6 Bb5 g6|e4 c5 c3 Nf6 e5 Nd5|e4 c5 Nc3 Nc6 g3 g6
e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7|e4 e6 d4 d5 Nc3 Bb4 e5 c5|e4 e6 d4 d5 e5 c5 c3 Nc6|e4 e6 d4 d5 exd5 exd5|e4 e6 d4 d5 Nd2 Nf6
e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5|e4 c6 d4 d5 e5 Bf5|e4 c6 d4 d5 exd5 cxd5|e4 d5 exd5 Qxd5 Nc3 Qa5|e4 d5 exd5 Nf6|e4 d6 d4 Nf6 Nc3 g6|e4 g6 d4 Bg7|e4 Nf6 e5 Nd5 d4 d6
d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O|d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5|d4 d5 c4 e6 Nf3 Nf6|d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4|d4 d5 c4 c6 Nf3 Nf6 Nc3 e6|d4 d5 c4 dxc4 Nf3 Nf6 e3 e6|d4 d5 Bf4 Nf6 e3 c5|d4 d5 Nf3 Nf6 c4 e6|d4 d5 Nf3 Nf6 Bf4
d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O|d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5|d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O|d4 Nf6 c4 e6 Nf3 b6 g3|d4 Nf6 c4 e6 g3 d5|d4 Nf6 c4 c5 d5 e6|d4 Nf6 Bf4|d4 Nf6 Nf3 g6|d4 f5 g3 Nf6
c4 e5 Nc3 Nf6|c4 c5 Nc3 Nc6|c4 Nf6 Nc3 e6|c4 e6|Nf3 d5 g3 Nf6 Bg2|Nf3 d5 c4|Nf3 Nf6 c4 g6|b3 e5 Bb2|f4 d5 Nf3`.split(/[|\n]/).map(l => l + " ");
const standard = g => g.pos[0].b === START && g.pos[0].t === "w";
export const mainLine = (g, i) => standard(g) && BOOK.some(l => l.startsWith(g.san.slice(0, i+1).join(" ") + " "));
/* a book move is one on the way to any named opening */
export const inBook = (g, i) => standard(g) && i < 40 && g.pos.slice(1, i+2).every(named);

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
  const id = [f, go, count, fresh].join("|");      // a search that builds on earlier ones may end differently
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
/* the same, for the labels: steeper, so a lost piece costs about what it does on chess.com */
const points = l => { const x = l.cp / 100; return l.mate !== undefined ? (l.mate > 0 ? 1 : 0) : 1 / (1 + Math.exp(-0.5 * Math.sign(x) * Math.abs(x) ** 1.2)); };
export const score = l => l.mate !== undefined ? (l.text || (l.mate < 0 ? "-M" : "M") + Math.abs(l.mate)) : (l.cp > 0 ? "+" : "") + (l.cp / PAWN).toFixed(1);

export function scorePosition(g, i, quick){
  if (i === g.pos.length - 1 && g.over) return Promise.resolve([g.over.mate ? {mate:g.over.win === "w" ? 1 : -1, text:"Mate"} : {cp:0}]);
  return analyse(fenOf(g, i), quick);
}

/* can the side to move take on t with the piece on i? */
function takes(s, i, t){
  const me = whiteToMove(s); if (!gen(s.b, i, -1, true).includes(t)) return false;
  const c = mv(s, i, t); return !attacked(c.b, c.b.indexOf(me ? "K" : "k"), !me);
}
/* does the move leave a piece that can be won for good? A bishop or knight for two pawns counts */
export function sacrifice(s, n, {f, t}){
  const p = s.b[f].toLowerCase(); if (p === "p" || p === "k") return false;
  const won = s.b[t] === "." ? 0 : VAL[s.b[t].toLowerCase()];
  for (let i = 0; i < 64; i++) {
    if (n.b[i] === "." || isW(n.b[i]) !== whiteToMove(n) || !takes(n, i, t)) continue;
    const c = mv(n, i, t);
    let back = 0;
    for (let j = 0; j < 64; j++) if (c.b[j] !== "." && isW(c.b[j]) === whiteToMove(c) && takes(c, j, t)) { back = VAL[n.b[i].toLowerCase()]; break; }
    if (VAL[p] - won - back >= 1) return true;
  }
  return false;
}
/* what the side to move can win with one capture, allowing for one recapture */
function grab(s){
  const me = whiteToMove(s); let top = 0;
  for (let i = 0; i < 64; i++) if (s.b[i] !== "." && isW(s.b[i]) === me) for (const t of gen(s.b, i, s.e, true)) {
    if (s.b[t] === "." || isW(s.b[t]) === me) continue;
    const v = VAL[s.b[t].toLowerCase()]; if (v <= top || !takes(s, i, t)) continue;
    const c = mv(s, i, t); top = Math.max(top, attacked(c.b, t, !me) ? v - VAL[s.b[i].toLowerCase()] : v);
  }
  return top;
}
/* what the other side wins by taking the piece on q, after my best capture in return */
function loses(n, q, won = 0){
  const foe = whiteToMove(n), v = VAL[n.b[q].toLowerCase()] - won;
  if (v < 2 || !attacked(n.b, q, foe)) return false;
  for (let i = 0; i < 64; i++) if (n.b[i] !== "." && isW(n.b[i]) === foe && takes(n, i, q) && v - grab(mv(n, i, q)) >= 2) return true;
  return false;
}
/* does the move leave another piece to be taken, that could have been kept? */
function leaves(s, n, m, risk){
  if (inCheck(s)) return false;
  const won = s.b[m.t] === "." ? 0 : VAL[s.b[m.t].toLowerCase()];
  for (const q of risk) if (q !== m.t && loses(n, q, won) && (s.b[q] !== n.b[q] || kept(s, q))) return true;
  return false;
}
/* was the piece on q safe before the move, or did it have somewhere to go? */
const safe = new WeakMap();
function kept(s, q){
  const known = safe.get(s) || safe.set(s, {}).get(s);
  return known[q] ??= !loses({...s, t:whiteToMove(s) ? "b" : "w", e:-1}, q)
    || legal(s, q).some(t => !loses(mv(s, q, t), t, s.b[t] === "." ? 0 : VAL[s.b[t].toLowerCase()]));
}
/* a piece given up, moved or left behind. Promoting doesn't count */
export function gives(s, n, m){
  if (m.p) return false;
  const foe = whiteToMove(n), hit = new Set();      // most moves leave nothing worth taking under attack, and this is quick to see
  for (let i = 0; i < 64; i++) if (n.b[i] !== "." && isW(n.b[i]) === foe) for (const q of gen(n.b, i, -1, true)) hit.add(q);
  const risk = [...hit].filter(q => n.b[q] !== "." && isW(n.b[q]) !== foe && !"pk".includes(n.b[q].toLowerCase()));
  return (risk.includes(m.t) && sacrifice(s, n, m)) || (risk.some(q => q !== m.t) && leaves(s, n, m, risk));
}
/* is the side to move (w: white?) completely winning on this line? That is five pawns on today's scale */
export const winning = (l, w) => l.mate !== undefined ? l.mate > 0 === w : (w ? l.cp : -l.cp) >= 5 * PAWN;
/* brilliant moves need a game that isn't won anyway: a is the scored position, w is true for white, u the move */
export const open = (a, w, u) => { const other = a[0].uci.slice(0, 4) === u.slice(0, 4) ? a[1] : a[0]; return !other || !winning(other, w); };
/* how much winning chance a brilliant move may cost */
export const SLACK = .03;

const options = s => { let n = 0; for (let i = 0; i < 64; i++) if (s.b[i] !== "." && isW(s.b[i]) === whiteToMove(s)) n += legal(s, i).length; return n; };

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
  const a = A[i], z = A[i+1][0], s = g.pos[i], m = g.moves[i], w = whiteToMove(s), side = f => l => w ? f(l) : 1 - f(l), own = side(chance), pts = side(points);
  const u = a[0].uci, best = {f:sqIndex(u), t:sqIndex(u.slice(2)), p:u[4] || ""};
  const isBest = best.f === m.f && best.t === m.t && (best.p || "q") === (m.p || "q");
  const loss = isBest ? 0 : Math.max(0, own(a[0]) - own(z));
  const label = () => {
    if (inBook(g, i)) return "book";
    if (options(s) === 1) return "forced";
    const offer = gives(s, g.pos[i+1], m);
    if (loss <= SLACK && own(z) >= .5 && open(a, w, sqName(m.f) + sqName(m.t)) && offer) return "brilliant";
    const had = pts(a[0]), cost = isBest ? 0 : Math.max(0, had - pts(z));
    const gift = i > 0 && A[i-1]?.[0] ? had - pts(A[i-1][0]) : 0;                     // what the opponent just gave away
    const retake = i > 0 && g.moves[i-1].t === m.t && g.pos[i-1].b[m.t] !== ".";
    const mate = l => l.mate === undefined ? 0 : w ? l.mate : -l.mate, could = mate(a[0]), now = mate(z);
    if (isBest) return a[1] && had >= .5 && had - pts(a[1]) >= .1 && (!retake || gift > .2) ? "great" : "best";
    if (could > 0 && now <= 0) return could <= 3 || cost > .08 ? "miss" : "good";    // let a mate go
    if (cost > .08 && gift > .15 && had >= .4) return "miss";
    if (could >= 0 && now < 0 && had < .1) return now >= -3 ? "mistake" : "good";    // lost already, and now mated as well
    if (cost > .02 && cost <= .1 && offer && pts(z) >= .4) return "tricky";          // a sacrifice that doesn't quite work
    if (had < .1 && !could && !now && (w ? a[0].cp - z.cp : z.cp - a[0].cp) > 400) return "mistake";
    return cost <= .02 ? "excellent" : cost <= .05 ? "good" : cost <= .1 ? "inaccuracy" : cost <= .2 ? "mistake" : "blunder";
  };
  return {k:label(), best, isBest, loss, acc:Math.max(0, Math.min(100, 103.1668 * Math.exp(-4.354 * loss) - 3.1669))};
}
