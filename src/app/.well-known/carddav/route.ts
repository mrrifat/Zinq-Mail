import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  return NextResponse.redirect(new URL("/api/dav/addressbooks/", req.url), 301);
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: "OPTIONS, GET, PROPFIND, REPORT, PUT, DELETE",
      DAV: "1, 2, calendar-access, addressbook",
    },
  });
}
