import { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { redeemSsoTicket } from "@/lib/security/sso-login";

/** Last step of a company sign-in that began at the company's own address. */
export async function GET(req: NextRequest) {
  return redeemSsoTicket(getDb(), req);
}
