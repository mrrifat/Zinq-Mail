import { FREE_ORG_ID } from "../free/constants";
import { LABEL_PALETTE } from "./palette";

export type LabelAccountType = "personal" | "organization";

export interface DefaultLabelPreset {
  name: string;
  color: string;
}

const colorById = (id: string) =>
  LABEL_PALETTE.find((p) => p.id === id)?.dot || LABEL_PALETTE[0].dot;

/**
 * Starter labels for personal mailboxes (at most 3 neutral/essential ones).
 */
export const PERSONAL_DEFAULT_LABELS: readonly DefaultLabelPreset[] = [
  { name: "Important", color: colorById("red") },
  { name: "Receipts", color: colorById("amber") },
  { name: "Follow up", color: colorById("indigo") },
];

/**
 * Starter labels for organization mailboxes (at most 3).
 */
export const ORGANIZATION_DEFAULT_LABELS: readonly DefaultLabelPreset[] = [
  { name: "Important", color: colorById("red") },
  { name: "Clients", color: colorById("blue") },
  { name: "Follow up", color: colorById("indigo") },
];

/**
 * Optional one-click suggestions shown in Settings > Labels ("Add suggested labels").
 */
export const SUGGESTED_PERSONAL_LABELS: readonly DefaultLabelPreset[] = [
  { name: "Personal", color: colorById("emerald") },
  { name: "Finance", color: colorById("teal") },
  { name: "Travel", color: colorById("cyan") },
  { name: "Newsletters", color: colorById("violet") },
  { name: "Action Required", color: colorById("rose") },
];

export const SUGGESTED_ORGANIZATION_LABELS: readonly DefaultLabelPreset[] = [
  { name: "Action Required", color: colorById("rose") },
  { name: "Projects", color: colorById("violet") },
  { name: "Team", color: colorById("emerald") },
  { name: "Invoices", color: colorById("amber") },
  { name: "Waiting", color: colorById("slate") },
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

export function getSuggestedLabelsForAccountType(
  accountType: LabelAccountType
): readonly DefaultLabelPreset[] {
  return accountType === "personal"
    ? SUGGESTED_PERSONAL_LABELS
    : SUGGESTED_ORGANIZATION_LABELS;
}
