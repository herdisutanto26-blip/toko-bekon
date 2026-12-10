import fs from "fs";
import { fileURLToPath } from "url";
import path from "path";

function unescapeCopy(value) {
  if (value === "\\N") return null;
  return value.replace(/\\(b|f|n|r|t|v|\\)/g, (_, c) => ({
    b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\\": "\\",
  })[c]);
}

export function parseCopy(name) {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const text = fs.readFileSync(path.join(dir, `${name}.sql`), "utf8");
  const header = text.match(/COPY \w+ \(([^)]+)\) FROM stdin;/);
  if (!header) throw new Error(`COPY header missing in ${name}`);
  const cols = header[1].split(", ").map((s) => s.trim());
  const marker = "FROM stdin;\n";
  const start = text.indexOf(marker);
  if (start < 0) throw new Error(`stdin missing in ${name}`);
  let body = text.slice(start + marker.length);
  const end = body.search(/\r?\n\\\.\r?\n/);
  if (end >= 0) body = body.slice(0, end);
  const rows = [];
  if (!body.trim()) return rows;
  for (const line of body.split("\n")) {
    if (!line || line === "\\.") continue;
    const parts = line.replace(/\r$/, "").split("\t").map(unescapeCopy);
    const row = {};
    cols.forEach((col, i) => { row[col] = parts[i] ?? null; });
    rows.push(row);
  }
  return rows;
}
