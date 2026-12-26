import { getTranslations } from "next-intl/server";
import en from "../../messages/en.json";

export type ErrorKey = keyof typeof en.errors;
export type ErrorT = (key: ErrorKey, values?: Record<string, string | number>) => string;

const fallback: ErrorT = (key, values) => {
  let msg: string = en.errors[key] ?? String(key);
  if (values) {
    for (const [k, v] of Object.entries(values)) {
      msg = msg.replaceAll(`{${k}}`, String(v));
    }
  }
  return msg;
};

/**
 * Returns next-intl's `getTranslations("errors")` for the current request.
 * Falls back to English only when called outside a Next.js request context
 * (for example, direct route handler calls in unit tests).
 */
export async function getErrorT(): Promise<ErrorT> {
  try {
    return (await getTranslations("errors")) as unknown as ErrorT;
  } catch {
    return fallback;
  }
}

const EXACT_ERROR_KEYS: Partial<Record<string, ErrorKey>> = {
  "Address requests are for organisation mailboxes": "addressRequestsAreForOrg",
  "Use letters, numbers, dots, dashes or underscores": "useLettersNumbersDotsDashes",
  "Domain not found": "domainNotFound",
  "Request not found": "requestNotFound",
  "This request was already decided": "requestAlreadyDecided",
  "That person no longer has an active mailbox here": "personNoLongerActiveMailbox",
  "That domain is no longer part of this organisation": "domainNoLongerInOrg",
  "Your mailbox has no domain.": "mailboxHasNoDomain",
  "Could not make an address. Please try again.": "couldNotMakeAddress",
  "Address not found": "addressNotFound",
  "The file is empty": "fileIsEmpty",
  "Files can be up to 2 GB": "filesUpTo2Gb",
  "Not enough storage left for this file": "notEnoughStorageForFile",
  "Upload is not finished": "uploadNotFinished",
  "Type the domain you own, for example yourcompany.com.": "typeDomainYouOwn",
  "Mailbox sharing is part of business plans.": "mailboxSharingBusinessPlans",
  "No one with that address in your organisation.": "noOneWithThatAddressInOrg",
  "Quarantined message not found": "quarantinedMessageNotFound",
  "Message payload is no longer available": "messagePayloadUnavailable",
  "No unsubscribe link found": "noUnsubscribeLinkFound",
  "Blocked unsafe URL": "blockedUnsafeUrl",
  "Message not found": "messageNotFound",
  "Conversation not found": "conversationNotFound",
  "You have read-only access to this shared inbox.": "readOnlySharedInbox",
  "That time was just taken. Please pick another.": "bookingTimeTaken",
  "This page has had a lot of bookings today. Please try again tomorrow.": "bookingDailyLimit",
  "That meeting type was not found.": "meetingTypeNotFound",
  "Keep at least one meeting type.": "keepAtLeastOneMeetingType",
  "This booking was cancelled.": "bookingAlreadyCancelled",
  "This meeting has already started.": "meetingAlreadyStarted",
  "This booking page is no longer taking bookings. Reply to your confirmation email instead.": "bookingPageClosed",
  "Aliases come with Zinq Personal.": "aliasesComeWithPersonal",
  "Use 3-32 letters, numbers, dots, dashes or underscores.": "aliasNameInvalid",
  "That name is reserved.": "nameIsReserved",
  "That name is taken.": "nameIsTaken",
  "Domain not ready.": "domainNotReady",
  "Enter a valid domain name such as mail.example.com.": "enterValidDomainName",
  "That free domain is already added.": "freeDomainAlreadyAdded",
  "That domain belongs to an organisation.": "domainBelongsToOrg",
  "Free domain not found.": "freeDomainNotFound",
  "Keep at least one free domain open for sign-ups.": "keepOneFreeDomainOpen",
  "Open sign-ups on this domain before making it the default.": "openSignUpsBeforeDefault",
  "Built-in free domains cannot be removed. You can pause sign-ups instead.": "builtinFreeDomainNoRemove",
  "This domain still has mailboxes. Pause sign-ups instead.": "domainStillHasMailboxes",
  "This domain still has active aliases. Pause sign-ups instead.": "domainStillHasAliases",
  "Image is too large (max 300 KB)": "imageTooLarge300Kb",
  "BIMI SVG must be under 64 KB": "bimiSvgUnder64Kb",
  "File must be a valid SVG starting with <svg>": "invalidSvgFile",
  "SVG contains disallowed scripts or event handlers": "svgDisallowedScripts",
  "Give the task a name.": "giveTheTaskAName",
  "Task not found": "taskNotFound",
  "Only organization admins can manage shared labels": "onlyAdminsManageSharedLabels",
  "Shared label already exists": "sharedLabelAlreadyExists",
  "Shared label not found": "sharedLabelNotFound",
  "Shared label name already exists": "sharedLabelNameAlreadyExists",
  "Organisation not found": "organisationNotFound",
  "That password is not right.": "passwordNotRight",
  "Security policies are for business organisations.": "securityPoliciesForBusinessOrgs",
};

/**
 * Translates an error string returned by a pure `src/lib/*` helper.
 * Leaves unknown messages untouched so nothing is silently dropped.
 */
export function translateErrorText(tErr: ErrorT, message: string): string {
  const exact = EXACT_ERROR_KEYS[message];
  if (exact) return tErr(exact);

  let m: RegExpMatchArray | null;
  if ((m = message.match(/^(.+) is already in use$/))) {
    return tErr("addressAlreadyInUse", { address: m[1] });
  }
  if ((m = message.match(/^(.+) has already been requested$/))) {
    return tErr("addressAlreadyRequested", { address: m[1] });
  }
  if ((m = message.match(/^You already have (\d+) requests waiting for your admin$/))) {
    return tErr("tooManyPendingRequests", { count: Number(m[1]) });
  }
  if ((m = message.match(/^You can have up to (\d+) throwaway addresses\. Remove one first\.$/))) {
    return tErr("maxThrowawayAddresses", { count: Number(m[1]) });
  }
  if ((m = message.match(/^You can make (\d+) throwaway addresses a day\. Try again tomorrow\.$/))) {
    return tErr("maxThrowawayPerDay", { count: Number(m[1]) });
  }
  if ((m = message.match(/^Add the ending too, for example (.+)\.com\.$/))) {
    return tErr("addDomainEnding", { domain: m[1] });
  }
  if ((m = message.match(/^(.+) belongs to (.+)\. Add a domain your business owns, like yourcompany\.com\.$/))) {
    return tErr("domainBelongsToProvider", { domain: m[1], owner: m[2] });
  }
  if ((m = message.match(/^You can have up to (\d+) aliases\.$/))) {
    return tErr("maxAliases", { count: Number(m[1]) });
  }
  if ((m = message.match(/^You have (\d+) open tasks\. Finish or delete some first\.$/))) {
    return tErr("maxOpenTasks", { count: Number(m[1]) });
  }
  if ((m = message.match(/^You can pin up to (\d+) conversations\. Unpin one first\.$/))) {
    return tErr("maxPinnedThreads", { count: Number(m[1]) });
  }
  if ((m = message.match(/^You can mute up to (\d+) conversations\. Unmute one first\.$/))) {
    return tErr("maxMutedThreads", { count: Number(m[1]) });
  }
  if ((m = message.match(/^Too many attempts\. Retry in (\d+)s\.$/))) {
    return tErr("tooManyAttemptsRetryIn", { seconds: Number(m[1]) });
  }
  if ((m = message.match(/^Too many attempts\. Try again in (\d+)s\.$/))) {
    return tErr("tooManyAttemptsTryAgainIn", { seconds: Number(m[1]) });
  }
  return message;
}
