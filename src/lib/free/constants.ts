/**
 * Zinq Free personal addresses (safe to import in browser code). A free
 * account gets one working address on the domain it picks; the same name on
 * the other domain is held for it (alias type "reserved": nobody else can
 * take it, but mail to it is refused and it can't be sent from). A paid
 * upgrade turns the held name into a normal alias into the same inbox.
 */
export const FREE_DOMAINS = ["zinqmail.app", "zinq.im"] as const;
export type FreeDomain = (typeof FREE_DOMAINS)[number];

export const FREE_ORG_ID = "org-zinq-free";

/** Alias type for a name held for a free user on the other free domain. */
export const RESERVED_ALIAS_TYPE = "reserved";

export function isFreeDomain(domain: string): domain is FreeDomain {
  return (FREE_DOMAINS as readonly string[]).includes(domain.toLowerCase());
}
