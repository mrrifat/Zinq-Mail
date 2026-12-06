import { NextResponse } from "next/server";

export async function GET() {
  return new NextResponse("# Zinq Mail WKD Policy\n", {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
