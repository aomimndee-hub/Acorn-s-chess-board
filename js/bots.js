/* Players made of code. A bot sits at a table like anyone else, with an id that starts with "bot:".
   Its moves are made by the app of the person playing against it. */
import {isW, VAL, enc, replay, legal, mv, whiteToMove, sqIndex, sqName} from "./rules.js";
import {search, scorePosition, fenOf, chance, grade, sacrifice, inBook} from "./review.js";
import {TABLES, key, other, readTable, startOf} from "./table.js";

/* slip: how often it plays without looking. eyes: how many of the best moves it considers. book: how well it knows the openings. heat: how far from the best move it may stray, in winning chance */
export const BOTS = {
  acorn:{name:"Acorn", elo:"100–300", bio:"Still learning how the pieces move", depth:1, slip:.45, heat:.16},
  fuyu:{name:"Fuyu", elo:"400–800", bio:"Takes what you leave hanging, but slips up", depth:3, slip:.14, heat:.07, steady:true, book:.6},
  xacorn:{name:"XAcorn", elo:"1200–2000", bio:"Sees tactics coming and rarely gives anything away", depth:7, slip:0, heat:.09, steady:true, eyes:5, book:1},
  fih:{name:"BrilliantFih", elo:"Brilliant or nothing", bio:"Hunts for a brilliant sacrifice on every move", hunts:true}
};
export const seatFor = id => ({i:"bot:" + id, n:BOTS[id].name});
export const botOf = seat => seat?.i.startsWith("bot:") ? BOTS[seat.i.slice(4)] || null : null;
export const faceOf = seat => `map/bot-${seat.i.slice(4)}.webp`;

/* the same dice for the same position, so two open copies of the app make the same move */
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
  if (roll() < book) { const known = all.filter(m => inBook(after(g, m), g.moves.length)); if (known.length) return draw(known, () => 1, roll); }
  if (roll() < slip) return draw(all, m => s.b[m.t] === "." ? 1 : 1 + VAL[s.b[m.t].toLowerCase()], roll);   // eyes on whatever can be taken
  const few = depth > 1 && [...s.b].filter(c => c !== ".").length < 12 ? 3 : 0;     // look further in the endgame, or it never finds the mate
  const lines = (await search(fenOf(g, g.pos.length - 1), {go:"depth " + (depth + few), count:Math.min(eyes, all.length)})).filter(Boolean);
  const liked = lines.map(l => ({m:fromUci(l.uci), v:worth(g, l)})), top = Math.max(...liked.map(x => x.v));
  const stray = steady ? heat * Math.max(.1, 4 * top * (1 - top)) : heat;           // no playing around in a won game
  return draw(liked, x => Math.exp((x.v - top) / stray), roll).m;
}

/* try every sound sacrifice and keep the best one that really would be rated brilliant */
async function hunt(g, roll){
  const i = g.pos.length - 1, s = g.pos[i], w = whiteToMove(s), all = allMoves(s), own = l => w ? chance(l) : 1 - chance(l);
  if (all.length === 1) return all[0];
  const scores = []; scores[i] = await scorePosition(g, i, true); if (i) scores[i-1] = await scorePosition(g, i-1, true);
  const best = own(scores[i][0]), bold = all.filter(m => sacrifice(s, mv(s, m.f, m.t, m.p), m));
  const rated = async m => { const n = after(g, m), A = [...scores]; A[i+1] = await scorePosition(n, i+1, true); return {m, g:grade(n, A, i), v:own(A[i+1][0]), draw:!!n.over?.draw}; };
  if (bold.length && best >= .48) {
    const near = (await search(fenOf(g, i), {go:"depth 9 searchmoves " + bold.map(uci).join(" "), count:bold.length})).filter(l => l && own(l) >= best - .06).slice(0, 8);
    let hit = null;
    for (const l of near) { const r = await rated(fromUci(l.uci)); if (r.g?.k === "brilliant" && (!hit || r.v > hit.v)) hit = r; }
    if (hit) return hit.m;
  }
  /* nothing to give away: a sound move that should allow a sacrifice next time, without winning too clearly
     (a won game has no brilliant moves), and out of the opening book early */
  const lines = (await search(fenOf(g, i), {go:"depth 9", count:Math.min(10, all.length)})).filter(Boolean).map(l => ({m:fromUci(l.uci), v:worth(g, l), c:own(l)}));
  const top = Math.max(...lines.map(x => x.v)), fine = lines.filter(x => x.v >= top - .045).slice(0, 8);
  if (top > 1.08 || fine.length === 1) return lines.find(x => x.v === top).m;      // a quick mate is good enough
  const taste = await Promise.all(fine.map(async x => {
    const n = after(g, x.m); let chances = 0;
    if (!n.over && x.c < .97) for (const reply of (await search(fenOf(n, i+1), {go:"depth 7", count:3})).slice(0, 3)) {
      const q = after(n, fromUci(reply.uci)), z = q.pos.at(-1); if (q.over) continue;
      const offers = allMoves(z).filter(m => sacrifice(z, mv(z, m.f, m.t, m.p), m)); if (!offers.length) continue;
      const line = (await search(fenOf(q, i+2), {go:"depth 7 searchmoves " + offers.map(uci).join(" "), count:1}))[0];
      if (line && own(line) >= own(reply) - .03 && own(line) >= .5 && own(line) < .97) chances++;
    }
    return chances * .05 + (x.c > .95 ? -.03 : 0) + (inBook(n, i) ? -.03 : 0) + (x.v - top) + roll() * .004;
  }));
  return fine[taste.indexOf(Math.max(...taste))].m;
}
export async function pickMove(g, bot, salt = ""){
  const roll = dice(g.m + bot.name + salt);
  return bot.hunts ? hunt(g, roll) : strong(g, bot, roll);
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
