/* The board on the map. Runs in the background page of every player.
   Only the wooden board is a shared item. Each player's app draws the pieces on it as local
   items from the game in the room, so nobody can shove a piece around outside the rules. */
import {isW, enc, replay, legal, whiteToMove, inCheck} from "./rules.js";
import {botOf, faceOf} from "./bots.js";
import {makeCoach} from "./coach.js";
import {GRADE} from "./review.js";
import {BOARD, coachOn, key, SIDE, other, readTable, startOf, whoOf, overOf, resultOf} from "./table.js";

const TAG = "com.acorn.chess/part", TOOL = "com.acorn.chess/tool", MODE = "com.acorn.chess/play", MOVING = "com.acorn.chess/moving";
const url = f => new URL("../map/" + f, import.meta.url).href;
const SIZE = 1120, SQ = 128;                       // board.webp: eight 128px squares inside a 48px frame

export const boardsOf = items => items.filter(i => i.metadata?.[BOARD] && i.type === "IMAGE");
export async function placeBoard(sdk, table){
  const OBR = sdk.default, v = OBR.viewport;
  const mid = await v.inverseTransformPoint({x:await v.getWidth()/2, y:await v.getHeight()/2});
  const at = await OBR.scene.grid.snapPosition(mid, 1, true, false).catch(() => mid);
  await OBR.scene.items.addItems([sdk.buildImage({url:url("board.webp"), mime:"image/webp", width:SIZE, height:SIZE}, {dpi:SQ, offset:{x:SIZE/2, y:SIZE/2}})
    .name(`Acorn's chess board, table ${table}`).position(at).layer("PROP").metadata({[BOARD]:{t:table}}).build()]);
}

export function runMap(sdk){
  const OBR = sdk.default, local = OBR.scene.local;
  let me = {id:"", name:""}, md = {}, dpi = 150, ready = false, writing = 0, boards = [];
  let sel = null, drag = null, press = null, promo = null, tool = false;
  let grab = null, active = false, mayMove = false;   // board being moved, chess tool in hand, allowed to change props
  const shown = new Map();                         // spec id -> the local item we last sent
  const warn = e => console.warn("Chess on the map:", e);

  /* ---------- geometry ---------- */
  const unit = B => ({x:dpi * SQ / B.item.grid.dpi * B.item.scale.x, y:dpi * SQ / B.item.grid.dpi * B.item.scale.y});
  const turnBy = (x, y, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return {x:x*c - y*s, y:x*s + y*c}; };
  const spot = (B, x, y) => {                      // x and y in squares from the middle of the board
    const u = unit(B), d = turnBy(x * u.x, y * u.y, B.item.rotation), p = B.item.position;
    return {x:p.x + d.x, y:p.y + d.y};
  };
  const inside = (B, p) => { const u = unit(B), d = turnBy(p.x - B.item.position.x, p.y - B.item.position.y, -B.item.rotation); return {x:d.x / u.x, y:d.y / u.y}; };
  const centre = (B, i) => spot(B, (i&7) - 3.5, (i>>3) - 3.5);
  function hit(p){
    for (const B of [...boards].reverse()) {
      const d = inside(B, p), f = Math.floor(d.x + 4), r = Math.floor(d.y + 4);
      if (f >= 0 && f < 8 && r >= 0 && r < 8) return {B, i:r*8 + f};
    }
    return null;
  }

  /* handles: round grips under the board to move and turn it, one on each corner to resize it */
  const EDGE = SIZE / 2 / SQ, GRIPS = [["move", -.45, EDGE + .5], ["turn", .45, EDGE + .5], ...[[-1,-1],[1,-1],[-1,1],[1,1]].map(([x, y]) => ["size", x * EDGE, y * EDGE])];
  const canShift = B => active && mayMove && !B.item.locked;
  function grip(p){
    for (const B of [...boards].reverse()) {
      if (!canShift(B)) continue;
      const d = inside(B, p), g = GRIPS.find(([, x, y]) => Math.hypot(d.x - x, d.y - y) < .4), far = Math.max(Math.abs(d.x), Math.abs(d.y));
      if (g) return {B, kind:g[0]};
      if (far >= 4 && far <= EDGE) return {B, kind:"move"};        // the wooden frame
    }
    return null;
  }

  /* ---------- the game on a board ---------- */
  const live = B => B.G.pos.at(-1);
  const holds = (B, c) => B.T[c]?.i === me.id;
  const canMove = B => !overOf(B.T, B.G) && holds(B, live(B).t);
  /* every piece keeps its id from move to move, so a move is one item sliding */
  function identify(B){
    const b = live(B).b, was = B.men || [], now = Array(64).fill(null), spare = [];
    was.forEach((m, i) => { if (!m) return; if (m.p === b[i]) now[i] = m; else spare.push(m); });
    for (let i = 0; i < 64; i++) if (b[i] !== "." && !now[i]) {
      const k = spare.findIndex(m => m.p === b[i]);
      now[i] = k >= 0 ? spare.splice(k, 1)[0] : {id:crypto.randomUUID(), p:b[i]};
    }
    B.men = now;
  }
  function refresh(B){                             // read this board's table again
    const nt = readTable(md, B.table), s = JSON.stringify(nt);
    if (s === B.seen) return false;
    const sat = B.T && ["w","b"].some(c => nt[c]?.i === me.id && B.T[c]?.i !== me.id);
    B.seen = s; B.T = nt; B.G = replay(nt.m, startOf(nt), B.G);
    identify(B);
    if (sel?.B === B) sel = null;
    if (promo?.B === B) promo = null;
    if (sat) OBR.tool.activateTool(TOOL).catch(warn);
    return true;
  }
  function move(B, f, t, pr){
    if (!canMove(B) || !legal(live(B), f).includes(t)) return draw();
    const nt = {...B.T, m:B.G.m + enc(f, t, pr), r:B.T.r + 1};
    md = {...md, [key(B.table)]:nt};
    boards.filter(o => o.table === B.table).forEach(refresh);
    draw();
    writing++;
    OBR.room.setMetadata({[key(B.table)]:nt}).catch(async e => {
      warn(e); md = await OBR.room.getMetadata(); boards.forEach(refresh); draw();
      OBR.notification.show("That move didn't reach the room. Try again", "ERROR");
    }).finally(() => { writing--; });
  }

  /* ---------- drawing ---------- */
  const image = (f, w, h, d, ox, oy) => ({image:{url:url(f), mime:"image/webp", width:w, height:h}, grid:{dpi:d, offset:{x:ox, y:oy}}});
  const man = p => image((isW(p) ? "w" : "b") + p.toLowerCase() + ".webp", 240, 312, 240, 120, 192);
  const tile = f => image(f + ".webp", SQ, SQ, SQ, SQ/2, SQ/2);
  function wanted(){
    const out = new Map(), rating = coachOn(md);
    for (const B of boards) {
      const s = live(B), o = overOf(B.T, B.G), k = B.item.grid.dpi / SQ, sc = {x:Math.abs(B.item.scale.x) / k, y:Math.abs(B.item.scale.y) / k};
      const put = (id, pic, i, z, layer, rotation = B.item.rotation) => out.set(id, {B, pic, position:typeof i === "number" ? centre(B, i) : i, rotation, scale:sc, zIndex:z, layer});
      const mark = (n, f, i, z = 1) => put(`${B.id}/${n}`, tile(f), i, z, "MOUNT");
      (s.last || []).forEach((i, n) => mark("last" + n, "last", i));
      const king = s.b.indexOf(whiteToMove(s) ? "K" : "k"), down = o?.mate ? king : o?.resign ? s.b.indexOf(o.resign === "w" ? "K" : "k") : -1;
      if (inCheck(s)) mark("check", "check", king, 2);
      if (sel?.B === B) {
        mark("sel", "sel", sel.i, 3);
        sel.to.forEach(t => mark("to" + t, s.b[t] === "." ? "move" : "take", t, 4));
      }
      B.men.forEach((m, i) => { if (m) put(m.id, man(m.p), i, 100 + (B.item.position.y > centre(B, 0).y ? i>>3 : 7 - (i>>3)), "CHARACTER", i === down ? 82 : 0); });
      if (promo?.B === B) promo.at.forEach((i, n) => {
        put(`${B.id}/ptile${n}`, tile("choice"), i, 500, "CHARACTER");
        put(`${B.id}/pick${n}`, man(isW(s.b[promo.f]) ? "QRNB"[n] : "qrnb"[n]), i, 501, "CHARACTER", 0);
      });
      B.coach.watch(rating ? B.G : null);
      const n = B.G.moves.length, g = B.coach.grade(n - 1);
      if (g) {                                     // on the upper right corner of the square, whichever way the board is turned
        const p = centre(B, s.last[1]), z = unit(B);
        put(`${B.id}/rate${n}`, image(`rate-${g.k}.webp`, 96, 96, 224, 48, 48), {x:p.x + .38 * Math.abs(z.x), y:p.y - .38 * Math.abs(z.y)}, 400, "CHARACTER", 0);
      }
      for (const side of "wb") if (botOf(B.T[side]))       // a bot's portrait sits beside the board, at its own end
        put(`${B.id}/face-${side}`, image("../" + faceOf(B.T[side]), 192, 192, 170, 96, 96), spot(B, EDGE + .75, side === "w" ? 3.2 : -3.2), 90, "CHARACTER", 0);
      if (canShift(B)) GRIPS.forEach(([n, x, y], k) => put(`${B.id}/grip${k}`, image(`grip-${n}.webp`, 128, 128, 210, 64, 64), spot(B, x, y), 600, "CHARACTER", n === "size" ? B.item.rotation + (x * y > 0 ? 0 : 90) : 0));
      const c = s.t, half = SIZE / 2 / SQ, u = unit(B), a = B.item.rotation * Math.PI / 180;
      let top = B.item.position.y - half * (Math.abs(u.x * Math.sin(a)) + Math.abs(u.y * Math.cos(a)));
      if (canShift(B)) GRIPS.slice(0, 2).forEach(([, x, y]) => { top = Math.min(top, spot(B, x, y).y - .35 * Math.abs(u.y)); });   // clear of the grips when they are on top
      out.set(`${B.id}/label`, {B, text:o ? resultOf(B.T, B.G) : (holds(B, c) && !holds(B, other(c)) ? "Your turn" : !B.T[c] ? `Waiting for someone to play ${SIDE[c]}` : botOf(B.T[c]) ? `${whoOf(B.T, c)} is thinking` : `${whoOf(B.T, c)} to move`) + (inCheck(s) ? ". Check!" : "") + (g && !o ? `. ${B.G.san[n-1]} ${GRADE[g.k].text}` : ""),
        position:{x:B.item.position.x, y:top - 6}, rotation:0, scale:{x:1, y:1}, zIndex:1, layer:"TEXT"});
    }
    return out;
  }
  const build = s => (s.text !== undefined
    ? sdk.buildLabel().plainText(s.text).backgroundColor("#33241a").backgroundOpacity(.92).cornerRadius(10).fillColor("#ffe9a0").fontSize(20).fontWeight(700).padding(10).pointerDirection("DOWN").pointerHeight(0).pointerWidth(0).maxViewScale(1.2)
    : sdk.buildImage(s.pic.image, s.pic.grid))
    .id(crypto.randomUUID()).name("Chess").position(s.position).rotation(s.rotation).scale(s.scale).zIndex(s.zIndex).layer(s.layer)
    .locked(true).disableHit(true).disableAutoZIndex(true).metadata({[TAG]:true}).build();
  const PLACE = ["position", "rotation", "scale", "zIndex"];
  /* a loose item was last moved by a preview, so its numbers must go out even if they look unchanged */
  const base = o => o.loose ? {...o.item, position:null, rotation:NaN, scale:null, zIndex:NaN} : o.item;
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const far = (a, b) => a.x !== b.x || a.y !== b.y;

  let queued = false, chain = Promise.resolve();
  function draw(){                                 // one drawing at a time, always of the latest state
    if (queued) return; queued = true;
    chain = chain.then(async () => { queued = false; if (ready) await paint(); }).catch(warn);
  }
  async function paint(){
    const want = wanted(), add = [], change = [], gone = [];
    for (const [id, s] of want) {
      const it = shown.get(id), src = s.text ?? s.pic.image.url;
      if (!it || it.src !== src) { if (it) gone.push(id); add.push([id, s, src]); }
      else if (it.loose || drag?.id !== id && PLACE.some(k => JSON.stringify(it.item[k]) !== JSON.stringify(s[k]))) change.push([id, s]);
    }
    for (const id of shown.keys()) if (!want.has(id)) gone.push(id);
    const slide = change.filter(([id, s]) => s.layer === "CHARACTER" && far(shown.get(id).at, s.position));
    if (slide.length && slide.length <= 2 && !slide.some(([, s]) => s.B.moved)) {
      const items = slide.map(([id]) => shown.get(id).item), from = slide.map(([id]) => shown.get(id).at);
      for (let k = 1; k <= 7; k++) {
        const e = 1 - (1 - k/7) ** 3;
        await local.updateItems(items, d => d.forEach((x, n) => {
          const to = slide[n][1].position;
          x.position = {x:from[n].x + (to.x - from[n].x) * e, y:from[n].y + (to.y - from[n].y) * e};
        }), true);
        await pause(22);
      }
    }
    boards.forEach(B => { B.moved = false; });
    if (change.length) {
      await local.updateItems(change.map(([id]) => base(shown.get(id))), d => d.forEach((x, n) => PLACE.forEach(k => { x[k] = change[n][1][k]; })));
      for (const [id, s] of change) { const o = shown.get(id); o.item = {...o.item, ...Object.fromEntries(PLACE.map(k => [k, s[k]]))}; o.at = s.position; o.loose = false; }
    }
    const old = gone.map(id => shown.get(id).item.id); gone.forEach(id => shown.delete(id));
    if (add.length) {
      const items = add.map(([, s]) => build(s));
      await local.addItems(items);
      add.forEach(([id, s, src], n) => shown.set(id, {item:items[n], src, at:s.position}));
    }
    if (old.length) await local.deleteItems(old);
  }

  /* ---------- moving the board itself ---------- */
  const shape = i => ({position:{...i.position}, rotation:i.rotation, scale:{...i.scale}});
  function preview(B){                             // pieces follow the board while it is on the move
    if (B.busy) { B.again = true; return; }
    B.busy = true;
    (async () => {
      do {
        B.again = false;
        const now = [...wanted()].filter(([id, s]) => s.B === B && shown.has(id)), items = now.map(([id]) => shown.get(id));
        items.forEach((o, n) => { o.loose = true; o.at = now[n][1].position; });
        if (items.length) await local.updateItems(items.map(base), d => d.forEach((x, n) => PLACE.forEach(k => { x[k] = now[n][1][k]; })), true);
      } while (B.again);
    })().catch(warn).finally(() => { B.busy = false; if (!B.over) settle(B); });
  }
  const settle = B => { B.moved = true; draw(); };
  const tell = data => OBR.broadcast.sendMessage(MOVING, data, {destination:"REMOTE"}).catch(() => {});
  function startShift(g, p){
    const B = g.B; sel = null; promo = null;
    grab = {...g, p, from:shape(B.item), timer:0, live:null, done:false};
    const mine = grab;
    draw();
    OBR.interaction.startItemInteraction(B.real).then(live => { if (mine.done) live[1](); else { mine.live = live; } }).catch(warn);
  }
  function shift(p, free){
    const {B, kind, from, p:a} = grab, c = from.position, to = {position:{...c}, rotation:from.rotation, scale:{...from.scale}};
    if (kind === "move") to.position = {x:c.x + p.x - a.x, y:c.y + p.y - a.y};
    else if (kind === "turn") {
      const deg = from.rotation + (Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(a.y - c.y, a.x - c.x)) * 180 / Math.PI;
      to.rotation = (((free ? deg : Math.round(deg / 15) * 15) % 360) + 360) % 360;
    } else {
      const was = Math.abs(from.scale.x) || 1, near = v => { const q = Math.round(v * 4) / 4; return !free && q && Math.abs(v - q) < .05 ? q : v; };
      const k = Math.min(5, Math.max(.2, near(was * Math.hypot(p.x - c.x, p.y - c.y) / (Math.hypot(a.x - c.x, a.y - c.y) || 1)))) / was;
      to.scale = {x:from.scale.x * k, y:from.scale.y * k};
    }
    place(B, to);
    grab.live?.[0](d => { Object.assign(d, shape(to)); });
    const mine = grab;                             // at most one message every 60 ms, and always the last one
    mine.to = to;
    mine.timer ||= setTimeout(() => { mine.timer = 0; if (!mine.done) tell({id:B.id, to:mine.to}); }, 60);
  }
  function place(B, to){ B.over = to; B.item = {...B.real, ...to}; preview(B); }
  function unplace(B){ B.over = null; B.item = B.real; if (!B.busy) settle(B); }
  async function endShift(p, free){
    const g = grab; if (!g) return;
    if (p) shift(p, free);
    grab = null; g.done = true;
    const B = g.B, to = B.over;
    try {
      if (p && to) {
        if (g.kind === "move" && !free) to.position = await OBR.scene.grid.snapPosition(to.position, 1, true, false).catch(() => to.position);
        await save(B, to);
      }
    } catch (e) { warn(e); OBR.notification.show("Couldn't move the board", "ERROR"); }
    g.live?.[1](); tell({id:B.id});
    unplace(B);
  }
  async function save(B, to){
    await OBR.scene.items.updateItems([B.id], d => { for (const x of d) Object.assign(x, shape(to)); });
    B.real = {...B.real, ...shape(to)};
  }
  function heard({data}){                          // someone else is moving a board
    const B = boards.find(o => o.id === data?.id); if (!B || grab?.B === B) return;
    clearTimeout(B.quiet);
    if (!data.to) return unplace(B);
    place(B, data.to);
    B.quiet = setTimeout(() => unplace(B), 8000);  // they left half way
  }
  async function permit(){
    const now = await OBR.player.getRole() === "GM" || await OBR.player.hasPermission("PROP_UPDATE");
    if (now !== mayMove) { mayMove = now; draw(); }
  }

  /* ---------- the chess tool: tap or drag ---------- */
  let told = 0;
  function refuse(B){
    if (Date.now() - told < 2500) return; told = Date.now();
    const T = B.T, mine = holds(B, "w") || holds(B, "b"), o = overOf(T, B.G);
    if (!o && !mine && (!T.w || !T.b)) { OBR.notification.show(`Take a seat at table ${B.table} to play`, "INFO"); OBR.action.open(); }
    else OBR.notification.show(o ? resultOf(T, B.G) : mine ? `It's ${whoOf(T, live(B).t)}'s turn` : "You're watching this game", "INFO");
  }
  const own = h => h && canMove(h.B) && live(h.B).b[h.i] !== "." && isW(live(h.B).b[h.i]) === whiteToMove(live(h.B));
  const pick = h => { sel = {B:h.B, i:h.i, to:legal(live(h.B), h.i)}; };
  function go(B, f, t){
    sel = null;
    if (live(B).b[f].toLowerCase() !== "p" || (t>>3) % 7) return move(B, f, t);
    const d = t < 8 ? 8 : -8;                       // choose from four squares running back from the last rank
    promo = {B, f, t, at:[0,1,2,3].map(n => t + d*n)};
    draw();
  }
  function tap(p){
    const h = hit(p);
    if (promo) {
      const {B, f, t, at} = promo, n = h?.B === B ? at.indexOf(h.i) : -1; promo = null;
      return n >= 0 ? move(B, f, t, "qrnb"[n]) : draw();
    }
    const g = grip(p);
    if (g) {                                       // tapping the turn grip is a quarter turn
      if (g.kind === "turn") save(g.B, {...shape(g.B.real), rotation:(Math.round(g.B.real.rotation / 90) * 90 + 90) % 360}).then(() => unplace(g.B)).catch(warn);
      return;
    }
    if (!h) { sel = null; return draw(); }
    if (sel?.B === h.B && sel.to.includes(h.i)) return go(h.B, sel.i, h.i);
    if (own(h) && !(sel?.B === h.B && sel.i === h.i)) pick(h);
    else { sel = null; if (!canMove(h.B) && live(h.B).b[h.i] !== ".") refuse(h.B); }
    draw();
  }
  let flying = false;
  async function follow(p){                        // the held piece keeps up with the pointer, skipping steps if it must
    if (!drag) return;
    drag.at = p; if (flying) return; flying = true;
    try {
      while (drag && drag.at !== drag.sent) {
        const d = drag, o = shown.get(d.id); if (!o) break;
        d.sent = d.at; o.at = d.at;
        await local.updateItems([o.item], x => { x[0].position = {...d.sent}; x[0].zIndex = 900; }, true);
      }
    } catch (e) { warn(e); }
    flying = false;
  }
  function drop(p){
    const d = drag; drag = null; if (!d) return;
    const o = shown.get(d.id), h = p && hit(p);
    if (o) { o.at = d.sent || o.at; o.item = {...o.item, position:{...o.at}, zIndex:900}; }   // so the next drawing settles it on a square
    if (h?.B === d.B && canMove(d.B) && legal(live(d.B), d.i).includes(h.i)) go(d.B, d.i, h.i);
    else { sel = null; draw(); }
  }
  async function setTool(on){
    if (on === tool) return; tool = on;
    if (!on) { active = false; await OBR.tool.removeMode(MODE); return OBR.tool.remove(TOOL); }
    const icons = [{icon:url("tool.svg"), label:"Play chess"}];
    await OBR.tool.create({id:TOOL, icons, defaultMode:MODE});
    await OBR.tool.createMode({
      id:MODE, icons:[{...icons[0], filter:{activeTools:[TOOL]}}], cursors:[{cursor:"grabbing", filter:{dragging:true}}, {cursor:"pointer"}],
      onToolDown:(_, e) => { press = e.pointerPosition; },
      onToolClick:(_, e) => { tap(e.pointerPosition); return false; },
      onToolDoubleClick:() => false,
      onToolDragStart:(_, e) => {
        const a = press || e.pointerPosition, g = grip(a);
        if (g) { startShift(g, a); return shift(e.pointerPosition, e.altKey); }
        const h = hit(a); if (promo || !h) return;
        if (!own(h)) { if (live(h.B).b[h.i] !== ".") refuse(h.B); return; }
        pick(h); drag = {B:h.B, i:h.i, id:h.B.men[h.i].id}; draw(); follow(e.pointerPosition);
      },
      onToolDragMove:(_, e) => { if (grab) shift(e.pointerPosition, e.altKey); else follow(e.pointerPosition); },
      onToolDragEnd:(_, e) => { if (grab) endShift(e.pointerPosition, e.altKey); else drop(e.pointerPosition); },
      onToolDragCancel:() => { if (grab) endShift(null); else drop(null); },
      onActivate:() => { active = true; draw(); },
      onDeactivate:() => { active = false; endShift(null); drop(null); sel = null; promo = null; draw(); }
    });
  }

  /* ---------- keeping up with the scene and the room ---------- */
  const PARTS = i => JSON.stringify([i.position, i.rotation, i.scale, i.grid.dpi]);
  function takeItems(items, starting){
    const next = boardsOf(items), before = new Map(boards.map(B => [B.id, B]));
    let dirty = next.length !== boards.length, mine = false;
    boards = next.map(item => {
      let B = before.get(item.id);
      const table = Math.min(6, Math.max(1, item.metadata[BOARD].t | 0));
      if (!B) { B = {id:item.id, item, real:item, over:null, table, coach:makeCoach(draw, 1)}; refresh(B); dirty = true; if (!starting && item.createdUserId === me.id) mine = true; }
      else {
        if (PARTS(item) !== PARTS(B.real) && grab?.B !== B) B.over = null;   // the real thing has arrived
        if (!B.over && (PARTS(item) !== PARTS(B.item) || item.locked !== B.item.locked)) { B.moved = true; dirty = true; }
      }
      B.real = item; B.item = B.over ? {...item, ...B.over} : item;
      return B;
    });
    if (sel && !boards.includes(sel.B)) sel = null;
    if (promo && !boards.includes(promo.B)) promo = null;
    if (drag && !boards.includes(drag.B)) drag = null;
    if (grab && !boards.includes(grab.B)) { grab.done = true; grab.live?.[1](); grab = null; }
    setTool(boards.length > 0).then(() => { if (mine) return OBR.tool.activateTool(TOOL); }).catch(warn);
    if (dirty) draw();
  }
  async function enter(){
    const left = await local.getItems(i => i.metadata?.[TAG]);      // from before this page was reloaded
    if (left.length) await local.deleteItems(left.map(i => i.id));
    shown.clear(); boards = [];
    dpi = await OBR.scene.grid.getDpi();
    ready = true;
    takeItems(await OBR.scene.items.getItems(), true);
  }
  const leave = () => { ready = false; boards = []; shown.clear(); sel = drag = promo = grab = null; setTool(false).catch(warn); };

  OBR.onReady(async () => {
    try {
      [me.id, me.name, md] = await Promise.all([OBR.player.getId(), OBR.player.getName(), OBR.room.getMetadata()]);
      OBR.room.onMetadataChange(m => {
        const old = md, rated = coachOn(md); md = {...m};
        if (writing) for (const B of boards) { const k = key(B.table); if ((+m[k]?.r || 0) < B.T.r) md[k] = old[k]; }   // our own move is still on its way
        if (boards.map(refresh).some(Boolean) || rated !== coachOn(md)) draw();
      });
      OBR.broadcast.onMessage(MOVING, heard);
      OBR.player.onChange(() => permit().catch(warn)); OBR.room.onPermissionsChange(() => permit().catch(warn));
      await permit();
      OBR.scene.items.onChange(items => { if (ready) takeItems(items); });
      OBR.scene.grid.onChange(g => { if (ready && g.dpi !== dpi) { dpi = g.dpi; boards.forEach(B => { B.moved = true; }); draw(); } });
      OBR.scene.onReadyChange(r => r ? enter().catch(warn) : leave());
      if (await OBR.scene.isReady()) await enter();
    } catch (e) { warn(e); }
  });
}
