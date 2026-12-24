import type { DatabaseSync } from "node:sqlite";
import { sendWebPushToUser } from "../push";
import { getUserPreferences } from "../settings/preferences";
import { shouldNotifyFor } from "./doorbell";

/**
 * Phone and desktop alert for new mail in the inbox, following the person's
 * choice (all mail, Important only, or Doorbell senders only). Never throws.
 */
export function pushNewMail(
  db: DatabaseSync,
  userId: string,
  msg: { id: string; fromEmail: string; fromName: string; subject: string }
): void {
  try {
    const prefs = getUserPreferences(db, userId);
    const scope = prefs.notifyScope;
    const labels =
      scope === "important"
        ? (db
            .prepare(
              "SELECT l.name FROM message_labels ml JOIN labels l ON l.id = ml.label_id WHERE ml.message_id = ?"
            )
            .all(msg.id) as Array<{ name: string }>)
        : [];
    if (!shouldNotifyFor(scope, prefs.doorbellSenders, { from_email: msg.fromEmail, labels })) return;
    void sendWebPushToUser(userId, {
      title: msg.fromName || msg.fromEmail,
      body: msg.subject || "(No subject)",
      url: "/",
      tag: `msg-${msg.id}`,
    })
      .then(({ results }) => {
        for (const r of results) if (!r.ok) console.warn(`[Zinq Push] new-mail alert not delivered via ${r.service}: ${r.reason}`);
      })
      .catch((err) => console.warn("[Zinq Push] new-mail alert failed:", err));
  } catch (err) {
    console.warn("[Zinq Push] new-mail alert skipped:", err);
  }
}
