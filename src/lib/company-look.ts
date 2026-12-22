import { companyColours, companyCssVars } from "./company-colour";

/**
 * The company's colour on this device. The organisation's choice is copied to
 * localStorage so pages can paint in it straight away (appearance-boot.ts);
 * the inbox, Settings and Admin refresh the copy from /api/auth/me.
 * Everyone gets the company colour until they pick another one themselves.
 */

/** Sent by /api/auth/me when the organisation has branding and its plan includes it. */
export interface CompanyBranding {
  orgId: string;
  name: string;
  accent: string;
  logoUrl: string;
  logoDarkUrl: string;
}

export const COMPANY_KEY = "zinq_company";
/** Holds the id of the organisation whose colour this person chose not to use. */
export const OWN_COLOUR_KEY = "zinq_own_colour";

interface StoredCompany {
  org: string;
  name: string;
  accent: string;
  vars: Record<string, string>;
}

export function storedCompany(): StoredCompany | null {
  if (typeof window === "undefined") return null;
  try {
    const value = JSON.parse(localStorage.getItem(COMPANY_KEY) || "null") as StoredCompany | null;
    return value?.org && value.accent && value.vars ? value : null;
  } catch {
    return null;
  }
}

export function companyColourOn(): boolean {
  const company = storedCompany();
  return Boolean(company) && localStorage.getItem(OWN_COLOUR_KEY) !== company!.org;
}

/** Remembers whether this person uses the company colour or one of their own. */
export function setCompanyColourOn(on: boolean) {
  const company = storedCompany();
  if (!company) return;
  if (on) localStorage.removeItem(OWN_COLOUR_KEY);
  else localStorage.setItem(OWN_COLOUR_KEY, company.org);
}

/** Saves the latest branding on this device, or forgets it. The caller re-applies the theme. */
export function storeCompany(branding: CompanyBranding | null | undefined) {
  if (typeof window === "undefined") return;
  if (!branding?.accent) {
    localStorage.removeItem(COMPANY_KEY);
    return;
  }
  const value: StoredCompany = {
    org: branding.orgId,
    name: branding.name,
    accent: branding.accent,
    vars: companyCssVars(branding.accent),
  };
  localStorage.setItem(COMPANY_KEY, JSON.stringify(value));
}

/** Link colour inside an email, or null when the person isn't using the company colour. */
export function companyLinkColour(onDarkSurface: boolean): string | null {
  if (!companyColourOn()) return null;
  const colours = companyColours(storedCompany()!.accent);
  return onDarkSurface ? colours.dark.ink : colours.light.ink;
}
