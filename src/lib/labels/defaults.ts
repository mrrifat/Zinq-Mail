import { FREE_ORG_ID } from "../free/constants";

export type LabelAccountType = "personal" | "organization";

export interface DefaultLabelPreset {
  name: string;
  color: string;
}

/**
 * Pre-configured labels for personal mailboxes (Zinq Free / Zinq Personal),
 * modeled after personal webmail conventions (life admin, finances, travel, triage).
 */
export const PERSONAL_DEFAULT_LABELS: readonly DefaultLabelPreset[] = [
  { name: "Important", color: "#ef4444" },
  { name: "Personal", color: "#10b981" },
  { name: "Finance", color: "#0d9488" },
  { name: "Receipts", color: "#f59e0b" },
  { name: "Travel", color: "#3b82f6" },
  { name: "Newsletters", color: "#8b5cf6" },
];

/**
 * Pre-configured labels for organization mailboxes (custom-domain teams & businesses),
 * modeled after business/workspace email conventions (triage, clients, projects, billing).
 */
export const ORGANIZATION_DEFAULT_LABELS: readonly DefaultLabelPreset[] = [
  { name: "Action Required", color: "#ef4444" },
  { name: "Clients", color: "#3b82f6" },
  { name: "Projects", color: "#8b5cf6" },
  { name: "Team", color: "#10b981" },
  { name: "Invoices", color: "#f59e0b" },
  { name: "Waiting", color: "#64748b" },
];

export function getLabelAccountTypeForOrg(
  orgId?: string | null
): LabelAccountType {
  return orgId === FREE_ORG_ID ? "personal" : "organization";
}

export function getDefaultLabelsForAccountType(
  accountType: LabelAccountType
): readonly DefaultLabelPreset[] {
  return accountType === "personal"
    ? PERSONAL_DEFAULT_LABELS
    : ORGANIZATION_DEFAULT_LABELS;
}
