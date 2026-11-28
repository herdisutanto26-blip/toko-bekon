import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

export const runtime = "nodejs";

const jalankan = promisify(execFile);

function ukuranSah(mm: number) {
  return Number.isInteger(mm) && ((mm >= 80 && mm <= 200 && mm % 10 === 0) || mm === 210 || mm === 297);
}

export async function POST(request: Request) {
  const host = request.headers.get("host") ?? "";
  if (!host.startsWith("localhost") && !host.startsWith("127.0.0.1")) {
    return Response.json({ ok: false }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { mm?: unknown } | null;
  const mm = Number(body?.mm);
  if (!ukuranSah(mm)) return Response.json({ ok: false }, { status: 400 });

  const exe = path.join(process.cwd(), "scripts", "kertas-nota.exe");
  try {
    const { stdout } = await jalankan(exe, [String(mm)], { windowsHide: true, timeout: 8000 });
    return Response.json({ ok: stdout.includes("ok"), hasil: stdout.trim() });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
