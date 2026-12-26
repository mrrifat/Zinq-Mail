import { getDb } from "../db";
import { getBlobStorage } from "../storage/blob";
import { folderLabel } from "./import-folders";
import { importRawEmlMessage } from "./importer";

/**
 * Copies a Microsoft 365 or Outlook.com mailbox through Microsoft Graph, with
 * read-only access. IMAP isn't used: Microsoft refuses signed-in personal
 * accounts there ("User is authenticated but not connected"), and many
 * companies switch it off.
 */

const GRAPH = "https://graph.microsoft.com/v1.0";

/** Microsoft's fixed folder names, whatever language the mailbox shows. */
const WELL_KNOWN: Record<string, string | null> = {
  inbox: "inbox",
  sentitems: "sent",
  drafts: "drafts",
  deleteditems: "trash",
  junkemail: "spam",
  archive: "archive",
  // Not mail people keep: left out, subfolders included.
  outbox: null,
  syncissues: null,
};

class GraphError extends Error {
  constructor(
    public status: number,
    public code: string
  ) {
    super(`Microsoft answered: ${code || "error"} (${status})`);
  }
}

interface GraphFolder {
  "@odata.type"?: string;
  id: string;
  displayName?: string;
  childFolderCount?: number;
  totalItemCount?: number;
}

interface GraphMessage {
  id: string;
  receivedDateTime: string;
  isRead?: boolean;
  flag?: { flagStatus?: string };
}

interface Page<T> {
  value: T[];
  "@odata.nextLink"?: string;
}

/** What `migration_jobs.cursor_state` holds for a Microsoft import. */
interface Cursor {
  /** Signed in as an admin with access, not as the mailbox itself. */
  shared: boolean;
  /** Per folder: time of the last copied message, and the messages copied at that exact time. */
  folders: Record<string, { after: string; ids: string[] }>;
}

export function readMicrosoftCursor(raw: string): Cursor {
  try {
    const data = JSON.parse(raw || "{}") as Partial<Cursor>;
    return { shared: Boolean(data.shared), folders: data.folders || {} };
  } catch {
    return { shared: false, folders: {} };
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface RunMicrosoftMigrationInput {
  jobId: string;
  /** Gives a valid access token; `true` asks for a new one. */
  getAccessToken: (renew?: boolean) => Promise<string>;
  /** Waits between attempts after a failed request, in milliseconds. */
  retryDelays?: number[];
}

/** Runs or resumes a Microsoft import from its last checkpoint. */
export async function runMicrosoftMigration(input: RunMicrosoftMigrationInput): Promise<void> {
  const db = getDb();
  const blob = getBlobStorage();
  const job = db.prepare("SELECT * FROM migration_jobs WHERE id = ?").get(input.jobId) as
    | {
        id: string;
        user_id: string;
        username: string;
        cursor_state: string;
        imported_messages: number;
        skipped_messages: number;
        failed_messages: number;
      }
    | undefined;
  if (!job) throw new Error("Migration job not found");

  const retryDelays = input.retryDelays ?? [2000, 10000, 30000, 60000];
  const cursor = readMicrosoftCursor(job.cursor_state);
  const base = cursor.shared ? `${GRAPH}/users/${encodeURIComponent(job.username)}` : `${GRAPH}/me`;

  db.prepare(
    `UPDATE migration_jobs
     SET status = 'running', last_error = '', completed_folders = 0, updated_at = datetime('now')
     WHERE id = ?`
  ).run(job.id);

  /** One request. Waits when Microsoft asks for it and retries what can recover. */
  const request = async <T>(url: string, read: (res: Response) => Promise<T>): Promise<T> => {
    let refused = false;
    let renew = false;
    for (let attempt = 0; ; attempt++) {
      let error: Error;
      let wait = retryDelays[attempt];
      // Outside the try: a sign-in that ran out can't be fixed by trying again.
      const token = await input.getAccessToken(renew);
      renew = false;
      try {
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(120000),
        });
        if (res.ok) return await read(res);
        const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
        error = new GraphError(res.status, body?.error?.code || "");
        if (res.status === 401 && !refused) {
          refused = true;
          renew = true;
          continue;
        }
        if (res.status !== 429 && res.status < 500) throw error;
        const seconds = Number(res.headers.get("retry-after"));
        if (seconds > 0 && wait !== undefined) wait = Math.min(seconds, 600) * 1000;
      } catch (err) {
        if (err instanceof GraphError) throw err;
        error = new Error("The connection to Microsoft was lost. Start the import again to continue where it stopped.");
      }
      if (wait === undefined) throw error;
      await sleep(wait);
    }
  };
  const getJson = <T>(url: string) => request<T>(url, (res) => res.json() as Promise<T>);

  async function* pages<T>(url: string): AsyncGenerator<T[]> {
    let next: string | undefined = url;
    while (next) {
      const page: Page<T> = await getJson<Page<T>>(next);
      yield page.value;
      next = page["@odata.nextLink"];
      // The token goes with every request, so never follow a link elsewhere.
      if (next && !next.startsWith("https://graph.microsoft.com/")) throw new Error("Unexpected link in Microsoft's answer");
    }
  }

  const isPaused = () =>
    (db.prepare("SELECT status FROM migration_jobs WHERE id = ?").get(job.id) as { status: string } | undefined)
      ?.status !== "running";

  /** Stops an admin from copying their own mail into someone else's mailbox by mistake. */
  const checkSignedInAccount = async () => {
    type Me = { mail?: string | null; userPrincipalName?: string; proxyAddresses?: string[] };
    const me = await getJson<Me>(`${GRAPH}/me?$select=mail,userPrincipalName,proxyAddresses`).catch((err) => {
      // Personal accounts may not know proxyAddresses.
      if (err instanceof GraphError && err.status === 400) return getJson<Me>(`${GRAPH}/me`);
      throw err;
    });
    const own = [me.mail, me.userPrincipalName, ...(me.proxyAddresses || []).map((a) => a.replace(/^smtp:/i, ""))]
      .filter((a): a is string => Boolean(a))
      .map((a) => a.toLowerCase());
    if (!own.includes(job.username.toLowerCase())) {
      throw new Error(
        `You signed in to Microsoft as ${own[0] || "another account"}, but this import is for ${job.username}. Sign in as ${job.username}, or start a new import and tick the admin box if you have full access to that mailbox.`
      );
    }
  };

  /** Every mail folder with the Zinq folder its mail goes to. */
  const listFolders = async (): Promise<{ id: string; target: string; label: string; total: number }[]> => {
    const known = new Map<string, string | null>();
    for (const [name, target] of Object.entries(WELL_KNOWN)) {
      try {
        known.set((await getJson<GraphFolder>(`${base}/mailFolders/${name}?$select=id`)).id, target);
      } catch (err) {
        // Not every mailbox has every folder, but without an inbox there is no access at all.
        if (name === "inbox" || !(err instanceof GraphError) || err.status !== 404) throw err;
      }
    }

    const found: { id: string; target: string; label: string; total: number }[] = [];
    const walk = async (url: string, inherited: string, parents: string[]) => {
      for await (const page of pages<GraphFolder>(url)) {
        for (const folder of page) {
          // Search folders only show mail that is stored somewhere else.
          if (folder["@odata.type"]?.endsWith("mailSearchFolder")) continue;
          const target = known.has(folder.id) ? known.get(folder.id)! : inherited;
          if (target === null) continue;
          const path = [...parents, folder.displayName || ""];
          // Folders people made keep their name as a label; those in the bin or spam are just that.
          const own = !known.has(folder.id) && target !== "trash" && target !== "spam";
          found.push({ id: folder.id, target, label: own ? folderLabel(path) : "", total: folder.totalItemCount || 0 });
          if (folder.childFolderCount) {
            await walk(
              `${base}/mailFolders/${encodeURIComponent(folder.id)}/childFolders?$top=100&$select=id,displayName,childFolderCount,totalItemCount`,
              // Folders people made inside the inbox are filed mail, not new mail.
              target === "inbox" ? "archive" : target,
              target === "inbox" ? [] : path
            );
          }
        }
      }
    };
    await walk(`${base}/mailFolders?$top=100&$select=id,displayName,childFolderCount,totalItemCount`, "archive", []);
    return found;
  };

  try {
    let folders: Awaited<ReturnType<typeof listFolders>>;
    try {
      if (!cursor.shared) await checkSignedInAccount();
      folders = await listFolders();
    } catch (err) {
      if (!(err instanceof GraphError) || err.status >= 500 || err.status === 429) throw err;
      throw new Error(
        `Microsoft did not open ${job.username}. ${
          cursor.shared
            ? "Check that the account you signed in with has full access to this mailbox."
            : "Check that this account has a mailbox at Microsoft."
        } ${err.message}`
      );
    }

    db.prepare(
      "UPDATE migration_jobs SET total_folders = ?, total_messages = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(folders.length, folders.reduce((sum, f) => sum + f.total, 0), job.id);

    let imported = job.imported_messages;
    let skipped = job.skipped_messages;
    let failed = job.failed_messages;

    for (const [index, folder] of folders.entries()) {
      const query = new URLSearchParams({
        $select: "id,receivedDateTime,isRead,flag",
        $orderby: "receivedDateTime asc",
        $top: "100",
      });
      const last = cursor.folders[folder.id];
      if (last) query.set("$filter", `receivedDateTime ge ${last.after}`);

      for await (const page of pages<GraphMessage>(
        `${base}/mailFolders/${encodeURIComponent(folder.id)}/messages?${query}`
      )) {
        for (const message of page) {
          const done = cursor.folders[folder.id];
          if (done?.ids.includes(message.id)) continue;
          if (isPaused()) return;

          let raw: Buffer | null = null;
          try {
            raw = await request(`${base}/messages/${encodeURIComponent(message.id)}/$value`, async (res) =>
              Buffer.from(await res.arrayBuffer())
            );
          } catch (err) {
            // Deleted or moved since the list was read; anything else stops the import at its checkpoint.
            if (!(err instanceof GraphError) || err.status !== 404) throw err;
          }

          try {
            const outcome = raw?.length
              ? await importRawEmlMessage(db, blob, {
                  userId: job.user_id,
                  folder: folder.target,
                  label: folder.label,
                  rawBuffer: raw,
                  isRead: message.isRead,
                  isStarred: message.flag?.flagStatus === "flagged",
                })
              : "skipped";
            if (outcome === "imported") imported++;
            else skipped++;
          } catch {
            failed++;
          }

          cursor.folders[folder.id] =
            done?.after === message.receivedDateTime
              ? { after: done.after, ids: [...done.ids, message.id] }
              : { after: message.receivedDateTime, ids: [message.id] };
          db.prepare(
            `UPDATE migration_jobs
             SET imported_messages = ?, skipped_messages = ?, failed_messages = ?,
                 cursor_state = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(imported, skipped, failed, JSON.stringify(cursor), job.id);
        }
      }
      db.prepare("UPDATE migration_jobs SET completed_folders = ?, updated_at = datetime('now') WHERE id = ?").run(
        index + 1,
        job.id
      );
    }

    db.prepare("UPDATE migration_jobs SET status = 'completed', updated_at = datetime('now') WHERE id = ?").run(job.id);
  } catch (err) {
    db.prepare(
      "UPDATE migration_jobs SET status = 'failed', last_error = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(err instanceof Error ? err.message : "Microsoft import failed", job.id);
  }
}
