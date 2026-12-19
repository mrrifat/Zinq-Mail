import { getPosts } from "@/lib/blog";
import { ZINQ_PLANS, type ZinqPlanDef } from "@/lib/cloud/plans";
import { DOC_PAGES } from "@/lib/docs/content";
import { COMPARISONS } from "@/lib/marketing/comparisons";
import { FREE_MAIL_ENABLED } from "@/lib/marketing/flags";
import { SITE_URL } from "@/lib/marketing/site";

// Plain-text guide for AI assistants (llmstxt.org). Built from the same data
// as the site, so prices and pages stay in step.
export const revalidate = 3600;

function plan(x: ZinqPlanDef): string {
  return `- ${x.name}: up to ${x.maxMailboxes} mailboxes, $${x.yearlyPriceUsd}/month billed yearly ($${x.monthlyPriceUsd} billed monthly)`;
}

export function GET() {
  const p = ZINQ_PLANS;
  const lines = [
    "# Zinq Mail",
    "",
    "> Business email hosting on your own domain, with one flat price per team instead of a fee per user. Open source (AGPL-3.0): use the hosted service at zinqmail.com or run it on your own server.",
    "",
    "Key facts:",
    "- Pricing is by team size band, not per person. Aliases and shared inboxes (like support@) don't count as mailboxes.",
    plan(p.solo),
    plan(p.team),
    plan(p.business),
    plan(p.scale),
    `- Enterprise: more than ${p.scale.maxMailboxes} mailboxes, from $${p.enterprise.yearlyPriceUsd}/month`,
    "- Every team plan starts with a 14-day free trial, no card required. Payments are not refunded after the trial; plans can be cancelled any time.",
    ...(FREE_MAIL_ENABLED
      ? ["- Zinq Free: one free personal address on @zinqmail.app or @zinq.im. Both work in webmail and in any mail app over IMAP and SMTP. Zinq Personal ($2/month) adds more storage, extra addresses and no footer."]
      : []),
    "- Works with any mail app over IMAP and SMTP, plus webmail. SPF, DKIM and DMARC records are shown or added for you.",
    "- You can bring your own OpenPGP key. Zinq Mail does not claim end-to-end encryption or any security certification.",
    "",
    "## Main pages",
    `- [Home](${SITE_URL}/): what Zinq Mail is`,
    `- [Pricing](${SITE_URL}/pricing): plans and a savings calculator`,
    `- [Security](${SITE_URL}/security): how mail and accounts are protected`,
    `- [Data privacy](${SITE_URL}/data-privacy): where data is stored`,
    ...(FREE_MAIL_ENABLED ? [`- [Free address](${SITE_URL}/free): claim a free @zinqmail.app or @zinq.im address`] : []),
    "",
    "## Comparisons",
    ...COMPARISONS.map((c) => `- [Zinq Mail vs ${c.competitorName}](${SITE_URL}/compare/${c.slug}): ${c.summary}`),
    "",
    "## Docs",
    ...DOC_PAGES.map((d) => `- [${d.title}](${SITE_URL}/docs/${d.slug}): ${d.description}`),
    "",
    "## Blog",
    ...getPosts().map((b) => `- [${b.title}](${SITE_URL}/blog/${b.slug})`),
    "",
    "## Optional",
    `- [Terms](${SITE_URL}/terms)`,
    `- [Privacy policy](${SITE_URL}/privacy)`,
    "- [Source code](https://github.com/mrrifat/Zinq-Mail)",
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
