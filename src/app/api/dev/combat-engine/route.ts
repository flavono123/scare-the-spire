import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** The game's own combat engine for the combat lab: { op: "run" | "solve", setup, actions | maxActions }. */
export async function POST(request: Request) {
  // NODE_ENV is inlined at build time: production keeps neither the bridge nor the harness spawn.
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ message: "Not found" }, { status: 404 });
  }
  const { callGameEngine } = await import("@/lib/combat-sim/game-engine");
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (body.op !== "run" && body.op !== "solve") {
      return NextResponse.json({ ok: false, error: "op must be run or solve" }, { status: 400 });
    }
    return NextResponse.json(await callGameEngine(body));
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 502 });
  }
}
