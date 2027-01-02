/* Writes js/book.js: every position on the way to a named opening.
   The names come from https://github.com/lichess-org/chess-openings (CC0). Usage: node tools/make-book.mjs <folder with a.tsv to e.tsv> */
import {readFileSync, writeFileSync} from "node:fs";
import {first, legal, mv, san, isW, whiteToMove} from "../js/rules.js";
import {tag} from "../js/book.js";

function play(s, want){
  want = want.replace(/[+#]/g, "");
  for (let f = 0; f < 64; f++) if (s.b[f] !== "." && isW(s.b[f]) === whiteToMove(s)) for (const t of legal(s, f))
    if (san(s, f, t, "").replace(/[+#]/g, "") === want) return mv(s, f, t, "");
  throw new Error("can't play " + want);
}
/* chess.com doesn't count these as book */
const LEFT_OUT = ["e4 e5 Qh5", "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5"];
const tags = new Set(), known = new Map();         // known: the lines share their first moves
for (const file of "abcde") for (const row of readFileSync(`${process.argv[2]}/${file}.tsv`, "utf8").trim().split("\n").slice(1)) {
  let s = first(), line = "";
  for (const move of row.split("\t")[2].replace(/\d+\.\s*/g, "").trim().split(/\s+/)) {
    line += (line && " ") + move; if (LEFT_OUT.includes(line)) break;
    if (!known.has(line)) known.set(line, play(s, move));
    s = known.get(line); tags.add(tag(s));
  }
}
const path = new URL("../js/book.js", import.meta.url);
writeFileSync(path, readFileSync(path, "utf8").replace(/const TAGS = ".*";/, `const TAGS = "${[...tags].sort().join("")}";`));
console.log(known.size, "moves,", tags.size, "positions");
