/* The board on the map. Runs in the background page of every player.
   Only the wooden board is a shared item. Each player's app draws the pieces on it as local
   items from the game in the room, so nobody can shove a piece around outside the rules. */
import {isW, enc, replay, legal, whiteToMove, inCheck} from "./rules.js";
import {BOARD, key, SIDE, other, readTable, startOf, whoOf, overOf, resultOf} from "./table.js";

const TAG = "com.acorn.chess/part", TOOL = "com.acorn.chess/tool", MODE = "com.acorn.chess/play";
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
  const shown = new Map();                         // spec id -> the local item we last sent
  const warn = e => console.warn("Chess on the map:", e);

  /* ---------- geometry ---------- */
  const unit = B => ({x:dpi * SQ / B.item.grid.dpi * B.item.scale.x, y:dpi * SQ / B.item.grid.dpi * B.item.scale.y});
  const turnBy = (x, y, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return {x:x*c - y*s, y:x*s + y*c}; };
  function centre(B, i){
    const u = unit(B), d = turnBy(((i&7) - 3.5) * u.x, ((i>>3) - 3.5) * u.y, B.item.rotation), p = B.item.position;
    return {x:p.x + d.x, y:p.y + d.y};
  }
  function hit(p){
    for (const B of [...boards].reverse()) {
      const u = unit(B), d = turnBy(p.x - B.item.position.x, p.y - B.item.position.y, -B.item.rotation);
      const f = Math.floor(d.x / u.x + 4), r = Math.floor(d.y / u.y + 4);
      if (f >= 0 && f < 8 && r >= 0 && r < 8) return {B, i:r*8 + f};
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
    const out = new Map();
    for (const B of boards) {
      const s = live(B), o = overOf(B.T, B.G), k = B.item.grid.dpi / SQ, sc = {x:Math.abs(B.item.scale.x) / k, y:Math.abs(B.item.scale.y) / k};
      const put = (id, pic, i, z, layer, rotation = B.item.rotation) => out.set(id, {B, pic, position:centre(B, i), rotation, scale:sc, zIndex:z, layer});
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
      const c = s.t, half = SIZE / 2 / SQ, u = unit(B), a = B.item.rotation * Math.PI / 180;
      out.set(`${B.id}/label`, {B, text:o ? resultOf(B.T, B.G) : (holds(B, c) && !holds(B, other(c)) ? "Your turn" : !B.T[c] ? `Waiting for someone to play ${SIDE[c]}` : `${whoOf(B.T, c)} to move`) + (inCheck(s) ? ". Check!" : ""),
        position:{x:B.item.position.x, y:B.item.position.y - half * (Math.abs(u.x * Math.sin(a)) + Math.abs(u.y * Math.cos(a))) - 6}, rotation:0, scale:{x:1, y:1}, zIndex:1, layer:"TEXT"});
    }
    return out;
  }
  const build = s => (s.text !== undefined
    ? sdk.buildLabel().plainText(s.text).backgroundColor("#33241a").backgroundOpacity(.92).cornerRadius(10).fillColor("#ffe9a0").fontSize(20).fontWeight(700).padding(10).pointerDirection("DOWN").pointerHeight(0).pointerWidth(0).maxViewScale(1.2)
    : sdk.buildImage(s.pic.image, s.pic.grid))
    .id(crypto.randomUUID()).name("Chess").position(s.position).rotation(s.rotation).scale(s.scale).zIndex(s.zIndex).layer(s.layer)
    .locked(true).disableHit(true).disableAutoZIndex(true).metadata({[TAG]:true}).build();
  const PLACE = ["position", "rotation", "scale", "zIndex"];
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
      else if (drag?.id !== id && PLACE.some(k => JSON.stringify(it.item[k]) !== JSON.stringify(s[k]))) change.push([id, s]);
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
      await local.updateItems(change.map(([id]) => shown.get(id).item), d => d.forEach((x, n) => PLACE.forEach(k => { x[k] = change[n][1][k]; })));
      for (const [id, s] of change) { const o = shown.get(id); o.item = {...o.item, ...Object.fromEntries(PLACE.map(k => [k, s[k]]))}; o.at = s.position; }
    }
    const old = gone.map(id => shown.get(id).item.id); gone.forEach(id => shown.delete(id));
    if (add.length) {
      const items = add.map(([, s]) => build(s));
      await local.addItems(items);
      add.forEach(([id, s, src], n) => shown.set(id, {item:items[n], src, at:s.position}));
    }
    if (old.length) await local.deleteItems(old);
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
    if (!on) { await OBR.tool.removeMode(MODE); return OBR.tool.remove(TOOL); }
    const icons = [{icon:url("tool.svg"), label:"Play chess"}];
    await OBR.tool.create({id:TOOL, icons, defaultMode:MODE});
    await OBR.tool.createMode({
      id:MODE, icons:[{...icons[0], filter:{activeTools:[TOOL]}}], cursors:[{cursor:"grabbing", filter:{dragging:true}}, {cursor:"pointer"}],
      onToolDown:(_, e) => { press = e.pointerPosition; },
      onToolClick:(_, e) => { tap(e.pointerPosition); return false; },
      onToolDoubleClick:() => false,
      onToolDragStart:(_, e) => {
        const h = hit(press || e.pointerPosition); if (promo || !h) return;
        if (!own(h)) { if (live(h.B).b[h.i] !== ".") refuse(h.B); return; }
        pick(h); drag = {B:h.B, i:h.i, id:h.B.men[h.i].id}; draw(); follow(e.pointerPosition);
      },
      onToolDragMove:(_, e) => { follow(e.pointerPosition); },
      onToolDragEnd:(_, e) => drop(e.pointerPosition),
      onToolDragCancel:() => drop(null),
      onDeactivate:() => { drop(null); sel = null; promo = null; draw(); }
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
      if (!B) { B = {id:item.id, item, table}; refresh(B); dirty = true; if (!starting && item.createdUserId === me.id) mine = true; }
      else if (PARTS(item) !== PARTS(B.item)) { B.moved = true; dirty = true; }
      B.item = item;
      return B;
    });
    if (sel && !boards.includes(sel.B)) sel = null;
    if (promo && !boards.includes(promo.B)) promo = null;
    if (drag && !boards.includes(drag.B)) drag = null;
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
  const leave = () => { ready = false; boards = []; shown.clear(); sel = drag = promo = null; setTool(false).catch(warn); };

  OBR.onReady(async () => {
    try {
      [me.id, me.name, md] = await Promise.all([OBR.player.getId(), OBR.player.getName(), OBR.room.getMetadata()]);
      OBR.room.onMetadataChange(m => {
        const old = md; md = {...m};
        if (writing) for (const B of boards) { const k = key(B.table); if ((+m[k]?.r || 0) < B.T.r) md[k] = old[k]; }   // our own move is still on its way
        if (boards.map(refresh).some(Boolean)) draw();
      });
      OBR.scene.items.onChange(items => { if (ready) takeItems(items); });
      OBR.scene.grid.onChange(g => { if (ready && g.dpi !== dpi) { dpi = g.dpi; boards.forEach(B => { B.moved = true; }); draw(); } });
      OBR.scene.onReadyChange(r => r ? enter().catch(warn) : leave());
      if (await OBR.scene.isReady()) await enter();
    } catch (e) { warn(e); }
  });
}
