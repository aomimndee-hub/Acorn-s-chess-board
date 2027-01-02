/* Players made of code. A bot sits at a table like anyone else, with an id that starts with "bot:".
   Its moves are made by the app of the person playing against it. */
import {isW, VAL, enc, replay, legal, mv, whiteToMove, sqIndex, sqName} from "./rules.js";
import {search, scorePosition, fenOf, chance, grade, gives, open, winning, inBook, mainLine, SLACK} from "./review.js";
import {TABLES, key, other, readTable, startOf} from "./table.js";

/* slip: how often it plays without looking. eyes: how many of the best moves it considers. book: how well it knows the openings. heat: how far from the best move it may stray, in winning chance */
export const BOTS = {
  acorn:{name:"Acorn", elo:"100–300", bio:"Still learning how the pieces move", depth:1, slip:.45, heat:.16},
  fuyu:{name:"Fuyu", elo:"400–800", bio:"Takes what you leave hanging, but slips up", depth:3, slip:.14, heat:.07, steady:true, book:.6},
  xacorn:{name:"XAcorn", elo:"1200–2000", bio:"Sees tactics coming and rarely gives anything away", depth:7, slip:0, heat:.09, steady:true, eyes:5, book:1},
  fih:{name:"BrilliantFih", elo:"Brilliant or nothing", bio:"Hunts for a brilliant sacrifice on every move", hunts:true, give:.14, eager:.8, close:.5, far:.7, wide:30, replies:7, calm:.8}
};
export const seatFor = id => ({i:"bot:" + id, n:BOTS[id].name});
export const botOf = seat => seat?.i.startsWith("bot:") ? BOTS[seat.i.slice(4)] || null : null;
export const faceOf = seat => `map/bot-${seat.i.slice(4)}.webp`;

/* the same dice for the same position, so two open copies of the app usually make the same move */
function dice(text){
  let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function draw(list, weight, roll){
  const w = list.map(weight); let x = roll() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) if ((x -= w[i]) <= 0) return list[i];
  return list.at(-1);
}
function allMoves(s){
  const out = [];
  for (let f = 0; f < 64; f++) if (s.b[f] !== "." && isW(s.b[f]) === whiteToMove(s)) for (const t of legal(s, f))
    out.push({f, t, p:s.b[f].toLowerCase() === "p" && (t>>3) % 7 === 0 ? "q" : ""});
  return out;
}
const fromUci = u => ({f:sqIndex(u), t:sqIndex(u.slice(2)), p:u[4] || ""});
const uci = m => sqName(m.f) + sqName(m.t) + m.p;
const after = (g, m) => replay(g.m + enc(m.f, m.t, m.p), g.start, g);

/* how much a bot likes a line: its winning chance, faster mates first, and no drifting into a draw when ahead */
function worth(g, l){
  const w = whiteToMove(g.pos.at(-1)) ? 1 : -1, n = after(g, fromUci(l.uci));
  if (n.over?.draw) return .5;
  const won = l.mate !== undefined ? (l.mate * w > 0 ? 1.1 - Math.min(50, Math.abs(l.mate)) / 500 : -.1 + Math.min(50, Math.abs(l.mate)) / 500)
    : (w > 0 ? chance(l) : 1 - chance(l)) + Math.max(-.05, Math.min(.05, l.cp * w / 100000));
  return n.keys.filter(k => k === n.keys.at(-1)).length > 1 && won > .6 ? won - .1 : won;
}

async function strong(g, {depth, slip, heat, steady, eyes = 40, book = 0}, roll){
  const s = g.pos.at(-1), all = allMoves(s);
  if (all.length === 1) return all[0];
  if (roll() < book) { const known = all.filter(m => mainLine(after(g, m), g.moves.length)); if (known.length) return draw(known, () => 1, roll); }
  if (roll() < slip) return draw(all, m => s.b[m.t] === "." ? 1 : 1 + VAL[s.b[m.t].toLowerCase()], roll);   // eyes on whatever can be taken
  const few = depth > 1 && [...s.b].filter(c => c !== ".").length < 12 ? 3 : 0;     // look further in the endgame, or it never finds the mate
  const lines = (await search(fenOf(g, g.pos.length - 1), {go:"depth " + (depth + few), count:Math.min(eyes, all.length)})).filter(Boolean);
  const liked = lines.map(l => ({m:fromUci(l.uci), v:worth(g, l)})), top = Math.max(...liked.map(x => x.v));
  const stray = steady ? heat * Math.max(.1, 4 * top * (1 - top)) : heat;           // no playing around in a won game
  return draw(liked, x => Math.exp((x.v - top) / stray), roll).m;
}

/* try every sound sacrifice and play one that really would be rated brilliant. Otherwise set one up.
   give: how much winning chance it may spend on the set-up. eager: what a likely brilliant move is worth to it.
   close: what a sacrifice that almost works counts for, next to one that does. far: what a chance one turn later counts for.
   calm: how good it likes its game to be. In a won game nothing is brilliant any more */
async function hunt(g, {give, eager, close, far, wide, replies, calm}, roll){
  const began = Date.now();
  const i = g.pos.length - 1, s = g.pos[i], w = whiteToMove(s), all = allMoves(s), own = l => w ? chance(l) : 1 - chance(l);
  const offersIn = z => allMoves(z).filter(m => gives(z, mv(z, m.f, m.t, m.p), m));
  const among = moves => " searchmoves " + moves.map(uci).join(" ");
  if (all.length === 1) return all[0];
  const scores = []; scores[i] = await scorePosition(g, i, true); if (i) scores[i-1] = await scorePosition(g, i-1, true);
  const best = own(scores[i][0]);
  const at = n => fenOf(n, n.pos.length - 1);
  /* the replies the opponent is likely to choose, each with its weight and the sacrifices it would allow */
  async function outlook(n, count = replies, look = 6, test = 8){
    if (n.over) return [];
    const lines = (await search(at(n), {go:"depth " + look, count, fresh:false})).filter(Boolean), good = Math.min(...lines.map(own));
    return Promise.all(lines.map(async l => {
      const q = after(n, fromUci(l.uci)), x = {q, p:.08 + Math.exp((good - own(l)) / .12), f:at(q), offers:q.over || inBook(q, q.moves.length - 1) ? [] : offersIn(q.pos.at(-1))};
      x.ok = x.offers.length ? await sound(x, test) : 0;
      return x;
    }));
  }
  /* one turn further: what the best set-up after the likeliest replies would promise */
  async function further(next){
    const likely = [...next].sort((a, b) => b.p - a.p).slice(0, 4).filter(r => !r.q.over);
    return mean(await Promise.all(likely.map(async r => {
      const mine = (await search(r.f, {go:"depth 5", count:5, fresh:false})).filter(Boolean), top = Math.max(...mine.map(own));
      const some = mine.filter(l => own(l) >= top - give && own(l) >= .5 && !winning(l, w));
      return {p:r.p, v:Math.max(0, ...await Promise.all(some.map(async l => promise(await outlook(after(r.q, fromUci(l.uci)), 4, 3, 5)))))};
    })));
  }
  /* 1 when a sacrifice would be brilliant there, and a little when it comes close, so there is a direction to go in */
  async function sound(x, depth){
    const fresh = depth > 10, [bold] = await search(x.f, {go:"depth " + depth + among(x.offers), count:1, fresh});
    if (!bold || own(bold) < .4) return 0;
    const all = await search(x.f, {go:"depth " + depth, count:2, fresh}), gap = own(all[0]) - own(bold);
    if (!open(all, w, bold.uci)) return 0;
    return gap <= SLACK && own(bold) >= .5 ? 1 : close * Math.max(0, 1 - gap / .15);
  }
  /* the chance that a brilliant move is there next turn */
  const mean = list => list.reduce((a, x) => a + x.v * x.p, 0) / (list.reduce((a, x) => a + x.p, 0) || 1);
  const promise = list => mean(list.map(x => ({p:x.p, v:x.ok})));
  /* a won game has no brilliant moves left, so it would rather keep the other side in it */
  const room = c => c > calm ? (calm - c) * 2 : c < .55 ? (c - .55) * 2 : 0;
  /* the moves with the best prospects, in order */
  async function choose(list){
    const c = await Promise.all(list.map(async x => ({...x, next:await outlook(x.n), later:0, rest:room(x.c) - (inBook(x.n, i) ? .02 : 0) + roll() * .004})));
    const value = x => eager * (promise(x.next) + far * x.later) + x.rest, sort = () => c.sort((a, b) => value(b) - value(a));
    sort(); c.length = Math.min(6, c.length);
    await Promise.all(c.map(async x => { x.next = await outlook(x.n, 60); }));         // now every reply, as people don't always find the good ones
    if (Date.now() - began < 5000) await Promise.all(c.map(async x => { x.later = await further(x.next); }));   // not on a slow device
    for (let tries = 0;; tries++) {                // look deeper at the favourite, until one stays the favourite
      const x = sort()[0]; if (x.sure || tries > 5) return c;
      await Promise.all(x.next.filter(r => r.ok === 1).map(async r => { r.ok = await sound(r, 11); }));
      x.sure = true;
    }
  }
  const bold = best >= .48 && !(scores[i][1] && winning(scores[i][1], w)) ? offersIn(s) : [];
  if (bold.length) {
    const near = (await search(fenOf(g, i), {go:"depth 9" + among(bold), count:bold.length})).filter(l => l && own(l) >= best - .14).slice(0, 24);
    /* rated brilliant right away, and after the longer look a review takes */
    const rate = async (list, quick) => {
      const A = quick ? scores : []; if (!quick) { A[i] = await scorePosition(g, i); A[i-1] = scores[i-1]; }
      return Promise.all(list.map(async x => { const B = [...A]; B[i+1] = await scorePosition(x.n, i+1, quick); return {...x, c:own(B[i+1][0]), r:grade(x.n, B, i)}; }));
    };
    const shiny = x => x.r?.k === "brilliant";
    const hits = (await rate(near.map(l => { const m = fromUci(l.uci); return {m, n:after(g, m)}; }), true)).filter(shiny).sort((a, b) => a.r.loss - b.r.loss).slice(0, 12);
    if (hits.length) {                             // of several brilliant moves, the one that promises more of them
      const order = hits.length > 1 ? await choose(hits) : hits;
      for (let k = 0; k < order.length; k += 2) { const real = (await rate(order.slice(k, k + 2), false)).find(shiny); if (real) return real.m; }
      return order[0].m;
    }
  }
  const lines = (await search(fenOf(g, i), {go:"depth 9", count:best > calm ? all.length : Math.min(wide, all.length)})).filter(Boolean).map(l => { const m = fromUci(l.uci); return {m, n:after(g, m), v:worth(g, l), c:own(l), won:winning(l, w)}; });
  const top = lines.reduce((a, x) => x.v > a.v ? x : a);
  /* mate in three at most, or the game has gone on long enough: finish it. When far ahead it gives some of that back, to have a game again */
  const spend = top.c > calm ? Math.max(give, top.c - .6) + (top.v > 1 ? .1 : 0) : give, left = lines.filter(x => !x.won && x.v >= top.v - spend && x.c >= Math.min(.5, top.c - .02));
  if (top.v > 1.094 || g.moves.length > 120) return top.m;
  if (left.length) return (await choose(left))[0].m;
  const even = lines.filter(x => x.c >= .55);      // it wins whatever it does: take the slowest way
  return even.length ? even.reduce((a, x) => x.c < a.c ? x : a).m : top.m;
}
export async function pickMove(g, bot, salt = ""){
  const roll = dice(g.m + bot.name + salt);
  return bot.hunts ? hunt(g, bot, roll) : strong(g, bot, roll);
}

/* Plays for the bots at the tables this app looks after.
   read(n): table n's record. write(n, record): save it. mine(seat): is the person in this seat the one using this app? */
export function makeBots({tables = TABLES, read, write, mine}){
  const busy = new Map();                          // table -> the position being thought about
  const mark = t => t.r + "|" + t.m + "|" + (t.x || "") + "|" + t.w?.i + "|" + t.b?.i;
  async function play(n, t, g, bot, go){
    const began = Date.now(), still = () => busy.get(n) === go && mark(read(n)) === go;
    let m;
    try { m = await pickMove(g, bot, t.r); }
    catch (e) { console.warn("Bot:", e); const all = allMoves(g.pos.at(-1)); m = all[Math.random() * all.length | 0]; }   // no engine: still play something
    await new Promise(r => setTimeout(r, Math.max(150, 900 + Math.random() * 700 - (Date.now() - began))));
    if (!still()) return;
    await write(n, {...t, m:g.m + enc(m.f, m.t, m.p), r:t.r + 1});
  }
  return function look(){
    for (let n = 1; n <= tables; n++) {
      const t = read(n), bw = botOf(t.w), bb = botOf(t.b), go = mark(t);
      if ((!bw && !bb) || t.x || busy.get(n) === go) { if (!bw && !bb) busy.delete(n); continue; }
      const g = replay(t.m, startOf(t)), c = g.pos.at(-1).t, bot = botOf(t[c]), foe = t[other(c)];
      busy.set(n, go);
      if (!bot || g.over || botOf(foe) || !mine(foe)) continue;
      play(n, t, g, bot, go).catch(e => {          // the room didn't take it: try again in a while
        console.warn("Bot:", e); setTimeout(() => { if (busy.get(n) === go) busy.delete(n); look(); }, 3000);
      });
    }
  };
}
/* in the background page of everyone in the room */
export function runBots(sdk){
  const OBR = sdk.default;
  OBR.onReady(async () => {
    try {
      const me = await OBR.player.getId(); let md = await OBR.room.getMetadata();
      const look = makeBots({read:n => readTable(md, n), write:(n, t) => OBR.room.setMetadata({[key(n)]:t}), mine:s => s?.i === me});
      OBR.room.onMetadataChange(m => { md = m; look(); });
      look();
    } catch (e) { console.warn("Bots:", e); }
  });
}
