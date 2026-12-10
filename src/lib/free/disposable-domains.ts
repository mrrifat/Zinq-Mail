/**
 * Disposable ("throwaway") email services. Sign-ups and recovery emails from
 * these are refused. Kept by hand: add a domain when abuse shows up.
 */
export const DISPOSABLE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "10minutemail.com", "10minutemail.net", "20minutemail.com", "33mail.com", "anonaddy.me",
  "burnermail.io", "byom.de", "chacuo.net", "discard.email", "discardmail.com", "dispostable.com",
  "dropmail.me", "emailondeck.com", "emailfake.com", "fakeinbox.com", "fakemail.net", "getairmail.com",
  "getnada.com", "guerrillamail.biz", "guerrillamail.com", "guerrillamail.de", "guerrillamail.info",
  "guerrillamail.net", "guerrillamail.org", "guerrillamailblock.com", "grr.la", "harakirimail.com",
  "inboxbear.com", "inboxkitten.com", "incognitomail.org", "jetable.org", "kasmail.com", "linshiyouxiang.net",
  "mail-temp.com", "mail.tm", "mailcatch.com", "maildrop.cc", "mailinator.com", "mailinator.net",
  "mailinator2.com", "mailnesia.com", "mailpoof.com", "mailsac.com", "mailtemp.net", "mintemail.com",
  "mohmal.com", "moakt.com", "mt2015.com", "mytemp.email", "nada.email", "nowmymail.com", "one-time.email",
  "sharklasers.com", "spam4.me", "spamgourmet.com", "spambox.us", "spamdecoy.net", "spamex.com",
  "temp-mail.io", "temp-mail.org", "tempail.com", "tempinbox.com", "tempmail.com", "tempmail.dev",
  "tempmail.net", "tempmail.plus", "tempmailo.com", "tempr.email", "throwawaymail.com", "tmail.ws",
  "tmailor.com", "trashmail.com", "trashmail.de", "trashmail.net", "wegwerfmail.de", "yopmail.com",
  "yopmail.fr", "yopmail.net", "zetmail.com", "emltmp.com", "minuteinbox.com", "tempmailaddress.com",
  "fakemailgenerator.com", "luxusmail.org", "1secmail.com", "1secmail.net", "1secmail.org", "esiix.com",
  "wwjmp.com", "xojxe.com", "yoggm.com", "mailto.plus", "fexpost.com", "fexbox.org", "rover.info",
  "inpwa.com", "laafd.com", "txcct.com", "dcctb.com", "vjuum.com", "qiott.com", "knmcadibav.com",
]);

export function isDisposableEmail(email: string): boolean {
  const domain = (email.split("@")[1] || "").trim().toLowerCase();
  if (!domain) return false;
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  // Subdomains of a listed service (x.mailinator.com).
  for (const d of DISPOSABLE_EMAIL_DOMAINS) if (domain.endsWith(`.${d}`)) return true;
  return false;
}
