import type { DatabaseSync } from "node:sqlite";
import { isSharedInboxMember } from "./shared-collab";
import { getSharedInboxMemberRole } from "./shared-inbox-settings";

/**
 * Who may change or delete a stored message.
 *
 * - Personal mail: only the mailbox it is stored under.
 * - Shared-inbox mail: only a current member of that shared inbox without
 *   read-only access. The `user_id` a shared message is stored under (the
 *   member it happened to be delivered to) gives no rights on its own, so a
 *   person who has left the shared inbox can no longer change or delete it.
 *
 * Returns the message's storage owner (`user_id`) so storage accounting and
 * legal-hold checks still use the mailbox that holds the bytes.
 */
export type WritableMessage = {
  id: string;
  user_id: string;
  shared_alias_id: string;
  folder: string;
  raw_storage_key: string | null;
  from_email: string;
};

export function findWritableMessage(
  db: DatabaseSync,
  messageId: string,
  userId: string
):
  | { ok: true; msg: WritableMessage }
  | { ok: false; status: 403 | 404; error: string } {
  const msg = db
    .prepare(
      `SELECT id, user_id, COALESCE(shared_alias_id, '') AS shared_alias_id,
              folder, raw_storage_key, from_email
       FROM messages WHERE id = ?`
    )
    .get(messageId) as WritableMessage | undefined;
  if (!msg) return { ok: false, status: 404, error: "Message not found" };

  if (!msg.shared_alias_id) {
    if (msg.user_id !== userId) {
      return { ok: false, status: 404, error: "Message not found" };
    }
    return { ok: true, msg };
  }

  if (!isSharedInboxMember(db, msg.shared_alias_id, userId)) {
    return { ok: false, status: 404, error: "Message not found" };
  }
  if (getSharedInboxMemberRole(db, msg.shared_alias_id, userId) === "readonly") {
    return {
      ok: false,
      status: 403,
      error: "You have read-only access to this shared inbox.",
    };
  }
  return { ok: true, msg };
}
