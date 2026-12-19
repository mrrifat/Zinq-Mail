import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// OpenAI apps directory domain verification. Set ZINQ_OPENAI_APPS_CHALLENGE to the
// token shown in the OpenAI platform; the route returns it as plain text.
export async function GET() {
  const token = (process.env.ZINQ_OPENAI_APPS_CHALLENGE || "").trim();
  if (!token) {
    return new NextResponse("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new NextResponse(token, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
