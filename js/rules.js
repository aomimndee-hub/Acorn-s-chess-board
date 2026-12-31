export const START = "rnbqkbnr" + "pppppppp" + ".".repeat(32) + "PPPPPPPP" + "RNBQKBNR";
export const isW = ch => ch !== "." && ch === ch.toUpperCase();
export const VAL = {q:9,r:5,b:3,n:3,p:1,k:0};
export const first = () => ({b:START, t:"w", c:"KQkq", e:-1, last:null});

/* ---------- chess rules ---------- */
export function gen(b, i, e, atk){
  const p = b[i], w = isW(p), t = p.toLowerCase(), r = i >> 3, f = i & 7, out = [];
  const add = (r2, f2) => {
    if (r2 < 0 || r2 > 7 || f2 < 0 || f2 > 7) return false;
    const j = r2 * 8 + f2, q = b[j];
    if (q === ".") { out.push(j); return true; }
    if (isW(q) !== w) out.push(j);
    return false;
  };
  if (t === "n") {
    [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]].forEach(([a,c]) => add(r+a, f+c));
  } else if (t === "k") {
    for (let a=-1;a<=1;a++) for (let c=-1;c<=1;c++) { if (a || c) add(r+a, f+c); }
  } else if (t === "p") {
    const d = w ? -1 : 1;
    for (const c of [-1,1]) {
      const r2 = r+d, f2 = f+c;
      if (r2 < 0 || r2 > 7 || f2 < 0 || f2 > 7) continue;
      const j = r2*8+f2;
      if (atk || (b[j] !== "." && isW(b[j]) !== w) || (j === e && b[j] === ".")) out.push(j);
    }
    if (!atk) {
      const r1 = r+d;
      if (r1 >= 0 && r1 <= 7 && b[r1*8+f] === ".") {
        out.push(r1*8+f);
        if (r === (w ? 6 : 1) && b[(r+2*d)*8+f] === ".") out.push((r+2*d)*8+f);
      }
    }
  } else {
    const dirs = [];
    if (t !== "b") dirs.push([1,0],[-1,0],[0,1],[0,-1]);
    if (t !== "r") dirs.push([1,1],[1,-1],[-1,1],[-1,-1]);
    for (const [a,c] of dirs) { let k = 1; while (add(r+a*k, f+c*k)) k++; }
  }
  return out;
}
export function attacked(b, sq, byW){
  for (let i = 0; i < 64; i++) if (b[i] !== "." && isW(b[i]) === byW && gen(b, i, -1, true).includes(sq)) return true;
  return false;
}
export function mv(s, f, t, promo){
  const a = [...s.b], p = a[f], w = isW(p), lp = p.toLowerCase();
  let c = s.c, e = -1;
  if (lp === "p" && t === s.e && a[t] === "." && (f&7) !== (t&7)) a[(f>>3)*8 + (t&7)] = ".";
  if (lp === "k" && Math.abs(t-f) === 2) {
    const h = w ? 56 : 0;
    if (t > f) { a[h+5] = a[h+7]; a[h+7] = "."; } else { a[h+3] = a[h]; a[h] = "."; }
  }
  a[t] = p; a[f] = ".";
  if (lp === "p" && ((t>>3) === 0 || (t>>3) === 7)) a[t] = promo ? (w ? promo.toUpperCase() : promo.toLowerCase()) : (w ? "Q" : "q");
  if (lp === "p" && Math.abs(t-f) === 16) e = (f+t)/2;
  if (lp === "k") c = c.replace(w ? /[KQ]/g : /[kq]/g, "");
  for (const q of [f,t]) { if (q===63) c=c.replace("K",""); if (q===56) c=c.replace("Q",""); if (q===7) c=c.replace("k",""); if (q===0) c=c.replace("q",""); }
  return {b:a.join(""), t:w?"b":"w", c, e, last:[f,t]};
}
export function legal(s, i){
  const b = s.b, p = b[i], w = isW(p), m = gen(b, i, s.e, false);
  if (p.toLowerCase() === "k") {
    const h = w ? 56 : 0, R = w ? "R" : "r";
    if (i === h+4 && !attacked(b, i, !w)) {
      if (s.c.includes(w?"K":"k") && b[h+5]==="." && b[h+6]==="." && b[h+7]===R && !attacked(b,h+5,!w)) m.push(h+6);
      if (s.c.includes(w?"Q":"q") && b[h+3]==="." && b[h+2]==="." && b[h+1]==="." && b[h]===R && !attacked(b,h+3,!w)) m.push(h+2);
    }
  }
  return m.filter(j => { const n = mv(s, i, j); return !attacked(n.b, n.b.indexOf(w?"K":"k"), !w); });
}
export const whiteToMove = s => s.t === "w";
export const hasMove = s => { for (let i=0;i<64;i++) if (s.b[i] !== "." && isW(s.b[i]) === whiteToMove(s) && legal(s,i).length) return true; return false; };
export const inCheck = s => attacked(s.b, s.b.indexOf(whiteToMove(s)?"K":"k"), !whiteToMove(s));

/* ---------- notation ---------- */
export const sqName = i => "abcdefgh"[i&7] + (8-(i>>3));
export const sqIndex = n => (8-n[1])*8 + n.charCodeAt(0) - 97;
export function san(s, f, t, promo){
  const p = s.b[f], k = p.toLowerCase(), n = mv(s, f, t, promo);
  const end = inCheck(n) ? (hasMove(n) ? "+" : "#") : "";
  if (k === "k" && Math.abs(t-f) === 2) return (t > f ? "O-O" : "O-O-O") + end;
  const cap = s.b[t] !== "." || (k === "p" && (f&7) !== (t&7));
  if (k === "p") return (cap ? "abcdefgh"[f&7] + "x" : "") + sqName(t) + ((t>>3) % 7 === 0 ? "=" + (promo || "q").toUpperCase() : "") + end;
  const twins = [];
  for (let i = 0; i < 64; i++) if (i !== f && s.b[i] === p && legal(s, i).includes(t)) twins.push(i);
  let from = "";
  if (twins.length) from = !twins.some(i => (i&7) === (f&7)) ? sqName(f)[0] : !twins.some(i => (i>>3) === (f>>3)) ? sqName(f)[1] : sqName(f);
  return k.toUpperCase() + from + (cap ? "x" : "") + sqName(t) + end;
}
export function fen(s, half = 0, full = 1){
  const rows = [];
  for (let r = 0; r < 8; r++) rows.push(s.b.slice(r*8, r*8+8).replace(/\.+/g, m => m.length));
  return `${rows.join("/")} ${s.t} ${s.c || "-"} ${s.e >= 0 ? sqName(s.e) : "-"} ${half} ${full}`;
}

/* ---------- a whole game, stored as three characters per move ---------- */
const A64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export const enc = (f, t, promo) => A64[f] + A64[t] + (promo || "-");
/* same position for the threefold rule: en passant only counts when a pawn could really take */
function posKey(s){
  let ep = -1;
  if (s.e >= 0) for (let i = 0; i < 64; i++) if (s.b[i] === (s.t === "w" ? "P" : "p") && legal(s, i).includes(s.e)) ep = s.e;
  return s.b + s.t + s.c + ep;
}
function dead(b){                                   // neither side can ever mate
  const rest = [...b].map((c, i) => [c.toLowerCase(), i]).filter(([c]) => c !== "." && c !== "k");
  if (rest.length === 0) return true;
  if (rest.length === 1) return "bn".includes(rest[0][0]);
  return rest.every(([c, i]) => c === "b" && ((i>>3) + (i&7)) % 2 === ((rest[0][1]>>3) + (rest[0][1]&7)) % 2);
}
/* replay checks every move, so a broken or tampered record stops at the last legal one.
   Pass the previous result to only work out the new moves. */
export function replay(m, start, was){
  const same = was && m.startsWith(was.m) && was.start === start;
  const g = same ? {...was, pos:[...was.pos], san:[...was.san], half:[...was.half], keys:[...was.keys], moves:[...was.moves]}
    : {start, pos:[start], san:[], half:[0], keys:[posKey(start)], moves:[]};
  for (let k = g.moves.length * 3; k + 2 < m.length; k += 3) {
    const s = g.pos.at(-1), f = A64.indexOf(m[k]), t = A64.indexOf(m[k+1]), pr = m[k+2] === "-" ? "" : m[k+2];
    if (f < 0 || t < 0 || !"qrbn".includes(pr) || s.b[f] === "." || isW(s.b[f]) !== whiteToMove(s) || !legal(s, f).includes(t)) break;
    const n = mv(s, f, t, pr);
    g.san.push(san(s, f, t, pr)); g.moves.push({f, t, p:pr}); g.pos.push(n); g.keys.push(posKey(n));
    g.half.push(s.b[f].toLowerCase() === "p" || s.b[t] !== "." ? 0 : g.half.at(-1) + 1);
  }
  g.m = m.slice(0, g.moves.length * 3);
  const s = g.pos.at(-1), key = g.keys.at(-1);
  g.over = !hasMove(s) ? (inCheck(s) ? {mate:true, win:s.t === "w" ? "b" : "w"} : {draw:"Draw by stalemate"})
    : dead(s.b) ? {draw:"Draw, not enough pieces to mate"}
    : g.keys.filter(k => k === key).length >= 3 ? {draw:"Draw by repetition"}
    : g.half.at(-1) >= 100 ? {draw:"Draw by the fifty-move rule"} : null;
  return g;
}
