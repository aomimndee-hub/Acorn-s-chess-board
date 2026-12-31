/* What a table looks like in the room's metadata. Shared by the popover and the board on the map. */
import {first} from "./rules.js";

export const TABLES = 6, OLD = "com.acorn.chess/state", BOARD = "com.acorn.chess/board";
export const COACH = "com.acorn.chess/coach", coachOn = md => md[COACH] === true;      // is the GM letting moves be rated?
export const key = n => `com.acorn.chess/t${n}`;
export const SIDE = {w:"XAcorn", b:"Acorn"}, other = c => c === "w" ? "b" : "w";
export const NAME = {k:"king",q:"queen",r:"rook",b:"bishop",n:"knight",p:"pawn"};
/* r revision, m moves, w/b seats {i:player id, n:name}, x side that resigned, s start position if not the usual one */
export const blank = () => ({r:0, m:"", w:null, b:null, x:null});
export const BEGIN = first();

const seatOk = s => s && typeof s.i === "string" ? {i:s.i, n:String(s.n || "Player").slice(0, 24)} : null;
export function readTable(md, n){
  const v = md[key(n)];
  if (v && typeof v.m === "string") return {r:+v.r || 0, m:v.m, w:seatOk(v.w), b:seatOk(v.b), x:v.x === "w" || v.x === "b" ? v.x : null, ...(v.s ? {s:v.s} : {})};
  const o = n === 1 && !v && md[OLD];              // game left over from before there were tables
  if (o && typeof o.b === "string" && o.b.length === 64 && o.last && !o.msg) return {...blank(), s:{b:o.b, t:o.t, c:o.c, e:o.e}};
  return blank();
}
const starts = new Map();                          // one object per start position, so replay can continue from it
export function startOf(t){
  if (!t.s) return BEGIN;
  const k = JSON.stringify(t.s);
  if (!starts.has(k)) starts.set(k, {...t.s, last:null});
  return starts.get(k);
}
export const whoOf = (T, c) => T[c]?.n || SIDE[c];
export const overOf = (T, G) => T.x ? {win:other(T.x), resign:T.x} : G.over;
export function resultOf(T, G){
  const o = overOf(T, G); if (!o) return "";
  return o.resign ? `${whoOf(T, o.resign)} resigned. ${whoOf(T, o.win)} wins` : o.mate ? `Checkmate! ${whoOf(T, o.win)} wins` : o.draw;
}
