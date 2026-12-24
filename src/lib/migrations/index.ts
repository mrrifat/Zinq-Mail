import type { DbAdapter } from "../storage/db-adapter";

export interface Migration {
  version: number;
  name: string;
  up(db: DbAdapter): void;
}

function hasColumn(db: DbAdapter, table: string, column: string): boolean {
  const cols = db.queryAll<{ name: string }>(`PRAGMA table_info(${table})`);
  return cols.some((c) => c.name === column);
}

function addColumnIfMissing(
  db: DbAdapter,
  table: string,
  column: string,
  definition: string
) {
  if (!hasColumn(db, table, column)) {
    db.execRaw(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "001_initial_schema",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS domains (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          dkim_selector TEXT NOT NULL DEFAULT 'zinq',
          dkim_public_key TEXT NOT NULL,
          dkim_private_key TEXT NOT NULL,
          verified INTEGER NOT NULL DEFAULT 0,
          catch_all_user_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          domain_id TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          signature TEXT NOT NULL DEFAULT '',
          avatar_color TEXT NOT NULL DEFAULT '#4f46e5',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (domain_id) REFERENCES domains(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS labels (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          color TEXT NOT NULL DEFAULT '#6366f1',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, name),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          thread_id TEXT NOT NULL,
          folder TEXT NOT NULL DEFAULT 'inbox',
          from_email TEXT NOT NULL,
          from_name TEXT NOT NULL DEFAULT '',
          to_emails TEXT NOT NULL DEFAULT '[]',
          cc_emails TEXT NOT NULL DEFAULT '[]',
          bcc_emails TEXT NOT NULL DEFAULT '[]',
          subject TEXT NOT NULL DEFAULT '(No subject)',
          snippet TEXT NOT NULL DEFAULT '',
          text_body TEXT NOT NULL DEFAULT '',
          html_body TEXT NOT NULL DEFAULT '',
          is_read INTEGER NOT NULL DEFAULT 0,
          is_starred INTEGER NOT NULL DEFAULT 0,
          message_id_header TEXT NOT NULL DEFAULT '',
          in_reply_to TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS message_labels (
          message_id TEXT NOT NULL,
          label_id TEXT NOT NULL,
          PRIMARY KEY (message_id, label_id),
          FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
          FOREIGN KEY (label_id) REFERENCES labels(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS attachments (
          id TEXT PRIMARY KEY,
          message_id TEXT NOT NULL,
          filename TEXT NOT NULL,
          content_type TEXT NOT NULL,
          size INTEGER NOT NULL,
          content_base64 TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_messages_user_folder ON messages(user_id, folder, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id);
      `);
    },
  },
  {
    version: 2,
    name: "002_phase0_security_storage",
    up(db) {
      addColumnIfMissing(db, "users", "totp_secret", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(
        db,
        "users",
        "totp_enabled",
        "INTEGER NOT NULL DEFAULT 0"
      );

      addColumnIfMissing(
        db,
        "messages",
        "raw_storage_key",
        "TEXT NOT NULL DEFAULT ''"
      );
      addColumnIfMissing(
        db,
        "messages",
        "auth_spf",
        "TEXT NOT NULL DEFAULT 'none'"
      );
      addColumnIfMissing(
        db,
        "messages",
        "auth_dkim",
        "TEXT NOT NULL DEFAULT 'none'"
      );
      addColumnIfMissing(
        db,
        "messages",
        "auth_dmarc",
        "TEXT NOT NULL DEFAULT 'none'"
      );
      addColumnIfMissing(
        db,
        "messages",
        "spam_score",
        "REAL NOT NULL DEFAULT 0"
      );
      addColumnIfMissing(
        db,
        "messages",
        "spam_reasons",
        "TEXT NOT NULL DEFAULT '[]'"
      );

      addColumnIfMissing(
        db,
        "attachments",
        "storage_key",
        "TEXT NOT NULL DEFAULT ''"
      );

      db.execRaw(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          user_agent TEXT NOT NULL DEFAULT '',
          ip TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
          revoked_at TEXT,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      `);
    },
  },
  {
    version: 3,
    name: "003_organisations_and_routing",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS organisations (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          default_quota_bytes INTEGER NOT NULL DEFAULT 5368709120,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS aliases (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          domain_id TEXT NOT NULL,
          address TEXT NOT NULL UNIQUE,
          type TEXT NOT NULL DEFAULT 'alias',
          targets TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE CASCADE,
          FOREIGN KEY (domain_id) REFERENCES domains(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS shared_inbox_members (
          alias_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          PRIMARY KEY (alias_id, user_id),
          FOREIGN KEY (alias_id) REFERENCES aliases(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS auto_reply_log (
          user_id TEXT NOT NULL,
          sender_email TEXT NOT NULL,
          replied_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, sender_email)
        );
      `);

      addColumnIfMissing(db, "domains", "org_id", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "users", "org_id", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(
        db,
        "users",
        "status",
        "TEXT NOT NULL DEFAULT 'active'"
      );
      addColumnIfMissing(
        db,
        "users",
        "storage_quota_bytes",
        "INTEGER NOT NULL DEFAULT 5368709120"
      );
      addColumnIfMissing(
        db,
        "users",
        "storage_used_bytes",
        "INTEGER NOT NULL DEFAULT 0"
      );
      addColumnIfMissing(
        db,
        "users",
        "forward_to",
        "TEXT NOT NULL DEFAULT ''"
      );
      addColumnIfMissing(
        db,
        "users",
        "auto_reply_enabled",
        "INTEGER NOT NULL DEFAULT 0"
      );
      addColumnIfMissing(
        db,
        "users",
        "auto_reply_subject",
        "TEXT NOT NULL DEFAULT ''"
      );
      addColumnIfMissing(
        db,
        "users",
        "auto_reply_body",
        "TEXT NOT NULL DEFAULT ''"
      );
      addColumnIfMissing(
        db,
        "messages",
        "shared_alias_id",
        "TEXT NOT NULL DEFAULT ''"
      );

      // Ensure a default organisation exists and backfill existing domains/users
      let org = db.queryOne<{ id: string }>(
        "SELECT id FROM organisations ORDER BY created_at ASC LIMIT 1"
      );
      if (!org) {
        const orgId = "org-default";
        db.execute(
          "INSERT INTO organisations (id, name, slug) VALUES (?, 'Primary Organisation', 'primary')",
          orgId
        );
        org = { id: orgId };
      }

      db.execute(
        "UPDATE domains SET org_id = ? WHERE org_id = ''",
        org.id
      );
      db.execute("UPDATE users SET org_id = ? WHERE org_id = ''", org.id);
      // Promote legacy 'user' to 'member' and first 'admin' to 'owner'
      db.execute("UPDATE users SET role = 'member' WHERE role = 'user'");
      const firstAdmin = db.queryOne<{ id: string }>(
        "SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1"
      );
      if (firstAdmin) {
        db.execute(
          "UPDATE users SET role = 'owner' WHERE id = ?",
          firstAdmin.id
        );
      }
    },
  },
  {
    version: 4,
    name: "004_imap_and_app_passwords",
    up(db) {
      addColumnIfMissing(db, "messages", "imap_uid", "INTEGER NOT NULL DEFAULT 0");
      addColumnIfMissing(db, "messages", "is_deleted", "INTEGER NOT NULL DEFAULT 0");
      addColumnIfMissing(db, "messages", "is_answered", "INTEGER NOT NULL DEFAULT 0");

      db.execRaw(`
        CREATE INDEX IF NOT EXISTS idx_messages_imap
          ON messages(user_id, folder, imap_uid);

        CREATE TABLE IF NOT EXISTS imap_mailboxes (
          user_id TEXT NOT NULL,
          folder TEXT NOT NULL,
          uidvalidity INTEGER NOT NULL,
          next_uid INTEGER NOT NULL DEFAULT 1,
          highest_modseq INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (user_id, folder),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS app_passwords (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          token_hash TEXT NOT NULL,
          prefix TEXT NOT NULL DEFAULT '',
          last_used_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_app_passwords_user ON app_passwords(user_id);
      `);

      // Backfill IMAP UIDs for existing messages
      const existing = db.queryAll<{ id: string; user_id: string; folder: string }>(
        "SELECT id, user_id, folder FROM messages WHERE imap_uid = 0 ORDER BY user_id, folder, created_at ASC, id ASC"
      );
      const counters = new Map<string, number>();
      const baseValidity = Math.floor(Date.now() / 1000);

      for (const row of existing) {
        const key = `${row.user_id}\0${row.folder}`;
        const nextUid = (counters.get(key) || 0) + 1;
        counters.set(key, nextUid);
        db.execute("UPDATE messages SET imap_uid = ? WHERE id = ?", nextUid, row.id);
      }

      for (const [key, lastUid] of counters.entries()) {
        const [userId, folder] = key.split("\0");
        db.execute(
          `INSERT OR IGNORE INTO imap_mailboxes (user_id, folder, uidvalidity, next_uid, highest_modseq)
           VALUES (?, ?, ?, ?, 1)`,
          userId,
          folder,
          baseValidity,
          lastUid + 1
        );
      }
    },
  },
  {
    version: 5,
    name: "005_migration_jobs",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS migration_jobs (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          provider TEXT NOT NULL DEFAULT 'imap',
          host TEXT NOT NULL DEFAULT '',
          port INTEGER NOT NULL DEFAULT 993,
          secure INTEGER NOT NULL DEFAULT 1,
          username TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'pending',
          total_folders INTEGER NOT NULL DEFAULT 0,
          completed_folders INTEGER NOT NULL DEFAULT 0,
          total_messages INTEGER NOT NULL DEFAULT 0,
          imported_messages INTEGER NOT NULL DEFAULT 0,
          skipped_messages INTEGER NOT NULL DEFAULT 0,
          failed_messages INTEGER NOT NULL DEFAULT 0,
          last_error TEXT NOT NULL DEFAULT '',
          cursor_state TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_migration_jobs_org ON migration_jobs(org_id, created_at DESC);
      `);
    },
  },
  {
    version: 6,
    name: "006_cloud_and_free_plans",
    up(db) {
      addColumnIfMissing(db, "organisations", "plan_id", "TEXT NOT NULL DEFAULT 'business'");
      addColumnIfMissing(db, "organisations", "billing_cycle", "TEXT NOT NULL DEFAULT 'yearly'");
      addColumnIfMissing(db, "organisations", "billing_status", "TEXT NOT NULL DEFAULT 'trialing'");
      addColumnIfMissing(db, "organisations", "trial_ends_at", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "organisations", "pooled_quota_bytes", "INTEGER NOT NULL DEFAULT 805306368000");
      addColumnIfMissing(db, "organisations", "max_mailboxes", "INTEGER NOT NULL DEFAULT 50");
      addColumnIfMissing(db, "organisations", "max_domains", "INTEGER NOT NULL DEFAULT -1");
      addColumnIfMissing(db, "organisations", "status", "TEXT NOT NULL DEFAULT 'active'");

      db.execRaw(`
        CREATE TABLE IF NOT EXISTS outbound_send_log (
          user_id TEXT NOT NULL,
          sent_date TEXT NOT NULL,
          count INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (user_id, sent_date),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
      `);
    },
  },
  {
    version: 7,
    name: "007_enterprise_ee",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          actor_id TEXT NOT NULL DEFAULT '',
          actor_email TEXT NOT NULL DEFAULT '',
          action TEXT NOT NULL,
          target TEXT NOT NULL DEFAULT '',
          metadata TEXT NOT NULL DEFAULT '{}',
          ip TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_audit_logs_org ON audit_logs(org_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS sso_configs (
          org_id TEXT PRIMARY KEY,
          provider TEXT NOT NULL DEFAULT 'oidc',
          issuer_url TEXT NOT NULL DEFAULT '',
          client_id TEXT NOT NULL DEFAULT '',
          client_secret TEXT NOT NULL DEFAULT '',
          sso_login_url TEXT NOT NULL DEFAULT '',
          certificate_pem TEXT NOT NULL DEFAULT '',
          enforce_sso INTEGER NOT NULL DEFAULT 0,
          enabled INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS retention_policies (
          org_id TEXT PRIMARY KEY,
          retain_days INTEGER NOT NULL DEFAULT 365,
          legal_hold_enabled INTEGER NOT NULL DEFAULT 0,
          legal_hold_emails TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE CASCADE
        );
      `);
    },
  },
  {
    version: 8,
    name: "008_suppressions_and_ratelimits",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS suppressions (
          email TEXT PRIMARY KEY,
          reason TEXT NOT NULL DEFAULT 'bounce',
          source TEXT NOT NULL DEFAULT 'mailgun',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS rate_limits (
          key TEXT PRIMARY KEY,
          count INTEGER NOT NULL DEFAULT 0,
          reset_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 9,
    name: "009_user_settings_rules_lists",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS user_preferences (
          user_id TEXT PRIMARY KEY,
          preferences_json TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS mail_rules (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          sort_order INTEGER NOT NULL DEFAULT 0,
          match_mode TEXT NOT NULL DEFAULT 'all',
          conditions_json TEXT NOT NULL DEFAULT '[]',
          actions_json TEXT NOT NULL DEFAULT '[]',
          stop_processing INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_mail_rules_user ON mail_rules(user_id, sort_order);

        CREATE TABLE IF NOT EXISTS sender_lists (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          list_type TEXT NOT NULL,
          entry TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, list_type, entry),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_sender_lists_user ON sender_lists(user_id, list_type);
      `);
    },
  },
  {
    version: 10,
    name: "010_outbound_queue",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS outbound_queue (
          id TEXT PRIMARY KEY,
          sent_message_id TEXT NOT NULL,
          sender_user_id TEXT NOT NULL,
          from_email TEXT NOT NULL,
          from_name TEXT NOT NULL DEFAULT '',
          recipient TEXT NOT NULL,
          to_emails TEXT NOT NULL DEFAULT '[]',
          cc_emails TEXT NOT NULL DEFAULT '[]',
          subject TEXT NOT NULL DEFAULT '(No subject)',
          text_body TEXT NOT NULL DEFAULT '',
          html_body TEXT NOT NULL DEFAULT '',
          message_id_header TEXT NOT NULL DEFAULT '',
          in_reply_to TEXT NOT NULL DEFAULT '',
          attachments_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 8,
          last_error TEXT NOT NULL DEFAULT '',
          last_smtp_code INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TEXT NOT NULL DEFAULT (datetime('now')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_outbound_queue_due
          ON outbound_queue(status, next_attempt_at);
      `);
    },
  },
  {
    version: 11,
    name: "011_productivity_contacts_dmarc_pwa",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS contacts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          email TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT '',
          company TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          is_favorite INTEGER NOT NULL DEFAULT 0,
          last_contacted_at TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, email),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_contacts_user ON contacts(user_id, name, email);

        CREATE TABLE IF NOT EXISTS scheduled_messages (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          from_email TEXT NOT NULL,
          from_name TEXT NOT NULL DEFAULT '',
          to_emails TEXT NOT NULL DEFAULT '[]',
          cc_emails TEXT NOT NULL DEFAULT '[]',
          bcc_emails TEXT NOT NULL DEFAULT '[]',
          subject TEXT NOT NULL DEFAULT '(No subject)',
          text_body TEXT NOT NULL DEFAULT '',
          html_body TEXT NOT NULL DEFAULT '',
          in_reply_to TEXT NOT NULL DEFAULT '',
          thread_id TEXT NOT NULL DEFAULT '',
          attachments_json TEXT NOT NULL DEFAULT '[]',
          send_at TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'scheduled',
          status TEXT NOT NULL DEFAULT 'pending',
          error TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_scheduled_due ON scheduled_messages(status, send_at);

        CREATE TABLE IF NOT EXISTS email_templates (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          subject TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT 'general',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_email_templates_user ON email_templates(user_id);

        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          user_agent TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_push_sub_user ON push_subscriptions(user_id);

        CREATE TABLE IF NOT EXISTS dmarc_reports (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          domain TEXT NOT NULL,
          report_id TEXT NOT NULL,
          reporter_org TEXT NOT NULL DEFAULT '',
          reporter_email TEXT NOT NULL DEFAULT '',
          date_begin TEXT NOT NULL,
          date_end TEXT NOT NULL,
          policy_p TEXT NOT NULL DEFAULT 'none',
          policy_sp TEXT NOT NULL DEFAULT '',
          policy_pct INTEGER NOT NULL DEFAULT 100,
          total_count INTEGER NOT NULL DEFAULT 0,
          pass_count INTEGER NOT NULL DEFAULT 0,
          fail_count INTEGER NOT NULL DEFAULT 0,
          raw_xml TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(org_id, reporter_org, report_id)
        );
        CREATE INDEX IF NOT EXISTS idx_dmarc_reports_org ON dmarc_reports(org_id, date_end DESC);

        CREATE TABLE IF NOT EXISTS dmarc_report_records (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL,
          source_ip TEXT NOT NULL,
          count INTEGER NOT NULL DEFAULT 1,
          disposition TEXT NOT NULL DEFAULT 'none',
          dkim_result TEXT NOT NULL DEFAULT 'none',
          spf_result TEXT NOT NULL DEFAULT 'none',
          header_from TEXT NOT NULL DEFAULT '',
          dkim_domain TEXT NOT NULL DEFAULT '',
          spf_domain TEXT NOT NULL DEFAULT '',
          FOREIGN KEY (report_id) REFERENCES dmarc_reports(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_dmarc_records_report ON dmarc_report_records(report_id);
      `);

      addColumnIfMissing(db, "messages", "snoozed_until", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "messages", "remind_at", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "messages", "reminder_note", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "messages", "reminder_triggered", "INTEGER NOT NULL DEFAULT 0");

      // FTS5 is SQLite-only; on Postgres a failed statement would abort the migration transaction.
      if (db.driver !== "postgres") try {
        db.execRaw(`
          CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
            message_id UNINDEXED,
            user_id UNINDEXED,
            subject,
            from_email,
            from_name,
            to_emails,
            text_body
          );

          CREATE TRIGGER IF NOT EXISTS trg_messages_fts_insert AFTER INSERT ON messages BEGIN
            INSERT INTO messages_fts(message_id, user_id, subject, from_email, from_name, to_emails, text_body)
            VALUES (NEW.id, NEW.user_id, NEW.subject, NEW.from_email, NEW.from_name, NEW.to_emails, NEW.text_body);
          END;

          CREATE TRIGGER IF NOT EXISTS trg_messages_fts_update AFTER UPDATE OF subject, from_email, from_name, to_emails, text_body ON messages BEGIN
            DELETE FROM messages_fts WHERE message_id = OLD.id;
            INSERT INTO messages_fts(message_id, user_id, subject, from_email, from_name, to_emails, text_body)
            VALUES (NEW.id, NEW.user_id, NEW.subject, NEW.from_email, NEW.from_name, NEW.to_emails, NEW.text_body);
          END;

          CREATE TRIGGER IF NOT EXISTS trg_messages_fts_delete AFTER DELETE ON messages BEGIN
            DELETE FROM messages_fts WHERE message_id = OLD.id;
          END;

          INSERT INTO messages_fts(message_id, user_id, subject, from_email, from_name, to_emails, text_body)
          SELECT id, user_id, subject, from_email, from_name, to_emails, text_body
          FROM messages
          WHERE id NOT IN (SELECT message_id FROM messages_fts);
        `);
      } catch (err) {
        console.warn("[Migration 011] FTS5 setup skipped:", err);
      }
    },
  },
  {
    version: 12,
    name: "012_platform_ops_pg_queue_ips_abuse_status",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS worker_jobs (
          id TEXT PRIMARY KEY,
          queue TEXT NOT NULL DEFAULT 'default',
          job_type TEXT NOT NULL,
          payload_json TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'pending',
          priority INTEGER NOT NULL DEFAULT 0,
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 5,
          run_at TEXT NOT NULL DEFAULT (datetime('now')),
          locked_by TEXT NOT NULL DEFAULT '',
          locked_at TEXT NOT NULL DEFAULT '',
          last_error TEXT NOT NULL DEFAULT '',
          result_json TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_worker_jobs_claim
          ON worker_jobs(status, queue, priority DESC, run_at ASC);

        CREATE TABLE IF NOT EXISTS sending_ips (
          id TEXT PRIMARY KEY,
          ip_address TEXT NOT NULL UNIQUE,
          pool TEXT NOT NULL DEFAULT 'paid',
          status TEXT NOT NULL DEFAULT 'warming',
          warmup_stage INTEGER NOT NULL DEFAULT 1,
          warmup_started_at TEXT NOT NULL DEFAULT (datetime('now')),
          daily_limit INTEGER NOT NULL DEFAULT 50,
          sent_today INTEGER NOT NULL DEFAULT 0,
          last_sent_date TEXT NOT NULL DEFAULT '',
          ptr_hostname TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_sending_ips_pool ON sending_ips(pool, status);

        CREATE TABLE IF NOT EXISTS billing_alerts (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          alert_type TEXT NOT NULL,
          threshold_pct INTEGER NOT NULL DEFAULT 80,
          current_value INTEGER NOT NULL DEFAULT 0,
          limit_value INTEGER NOT NULL DEFAULT 0,
          message TEXT NOT NULL DEFAULT '',
          acknowledged INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(org_id, alert_type)
        );
        CREATE INDEX IF NOT EXISTS idx_billing_alerts_org ON billing_alerts(org_id, acknowledged);

        CREATE TABLE IF NOT EXISTS abuse_cases (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL DEFAULT '',
          user_id TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          reason TEXT NOT NULL,
          severity TEXT NOT NULL DEFAULT 'medium',
          evidence_json TEXT NOT NULL DEFAULT '{}',
          status TEXT NOT NULL DEFAULT 'open',
          resolved_by TEXT NOT NULL DEFAULT '',
          resolved_at TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_abuse_cases_status ON abuse_cases(status, severity, created_at DESC);

        CREATE TABLE IF NOT EXISTS uptime_checks (
          id TEXT PRIMARY KEY,
          component TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'operational',
          latency_ms INTEGER NOT NULL DEFAULT 0,
          detail TEXT NOT NULL DEFAULT '',
          checked_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_uptime_checks_comp ON uptime_checks(component, checked_at DESC);

        CREATE TABLE IF NOT EXISTS error_events (
          id TEXT PRIMARY KEY,
          source TEXT NOT NULL DEFAULT 'server',
          level TEXT NOT NULL DEFAULT 'error',
          message TEXT NOT NULL,
          stack TEXT NOT NULL DEFAULT '',
          context_json TEXT NOT NULL DEFAULT '{}',
          sentry_event_id TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_error_events_created ON error_events(created_at DESC);
      `);
    },
  },
  {
    version: 13,
    name: "013_platform_staff",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS platform_staff (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL UNIQUE,
          staff_role TEXT NOT NULL DEFAULT 'support',
          added_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_platform_staff_email ON platform_staff(email);
      `);
    },
  },
  {
    version: 14,
    name: "014_caldav_ai_pgp_i18n_api",
    up(db) {
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS calendars (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT 'Personal',
          color TEXT NOT NULL DEFAULT '#4f46e5',
          timezone TEXT NOT NULL DEFAULT 'UTC',
          ctag TEXT NOT NULL DEFAULT '1',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_calendars_user ON calendars(user_id);

        CREATE TABLE IF NOT EXISTS calendar_events (
          id TEXT PRIMARY KEY,
          calendar_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          uid TEXT NOT NULL,
          summary TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          location TEXT NOT NULL DEFAULT '',
          start_at TEXT NOT NULL,
          end_at TEXT NOT NULL,
          all_day INTEGER NOT NULL DEFAULT 0,
          rrule TEXT NOT NULL DEFAULT '',
          ics_raw TEXT NOT NULL DEFAULT '',
          etag TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(calendar_id, uid),
          FOREIGN KEY (calendar_id) REFERENCES calendars(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_cal_events_user ON calendar_events(user_id, start_at);

        CREATE TABLE IF NOT EXISTS pgp_keys (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          email TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          public_key_armored TEXT NOT NULL,
          private_key_encrypted TEXT NOT NULL DEFAULT '',
          is_primary INTEGER NOT NULL DEFAULT 1,
          wkd_published INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, fingerprint),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_pgp_keys_email ON pgp_keys(email);

        CREATE TABLE IF NOT EXISTS api_keys (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          org_id TEXT NOT NULL DEFAULT '',
          name TEXT NOT NULL,
          key_prefix TEXT NOT NULL,
          key_hash TEXT NOT NULL UNIQUE,
          scopes_json TEXT NOT NULL DEFAULT '["mail:read","mail:send","contacts:read","contacts:write","calendar:write"]',
          last_used_at TEXT NOT NULL DEFAULT '',
          revoked_at TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);

        CREATE TABLE IF NOT EXISTS webhook_endpoints (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          org_id TEXT NOT NULL DEFAULT '',
          url TEXT NOT NULL,
          secret TEXT NOT NULL,
          events_json TEXT NOT NULL DEFAULT '["message.received","message.sent"]',
          enabled INTEGER NOT NULL DEFAULT 1,
          last_status INTEGER NOT NULL DEFAULT 0,
          last_triggered_at TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_webhooks_user ON webhook_endpoints(user_id);

        CREATE TABLE IF NOT EXISTS webhook_deliveries (
          id TEXT PRIMARY KEY,
          webhook_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          payload_json TEXT NOT NULL DEFAULT '{}',
          status_code INTEGER NOT NULL DEFAULT 0,
          response_body TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (webhook_id) REFERENCES webhook_endpoints(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_webhook_deliv_wh ON webhook_deliveries(webhook_id, created_at DESC);
      `);

      addColumnIfMissing(db, "messages", "priority_score", "REAL NOT NULL DEFAULT 0");
      addColumnIfMissing(db, "messages", "is_newsletter", "INTEGER NOT NULL DEFAULT 0");
      addColumnIfMissing(db, "messages", "unsubscribe_url", "TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 15,
    name: "015_enterprise_scim_dlp_regions_gdpr",
    up(db) {
      addColumnIfMissing(db, "organisations", "data_region", "TEXT NOT NULL DEFAULT 'us'");
      addColumnIfMissing(db, "organisations", "gdpr_dpa_accepted_at", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "organisations", "soc2_controls_json", "TEXT NOT NULL DEFAULT '{}'");
      addColumnIfMissing(db, "users", "scim_external_id", "TEXT NOT NULL DEFAULT ''");

      db.execRaw(`
        CREATE TABLE IF NOT EXISTS scim_tokens (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT 'Directory Sync',
          token_hash TEXT NOT NULL UNIQUE,
          last_used_at TEXT NOT NULL DEFAULT '',
          revoked_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_scim_tokens_org ON scim_tokens(org_id);

        CREATE TABLE IF NOT EXISTS dlp_rules (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          name TEXT NOT NULL,
          pattern_type TEXT NOT NULL DEFAULT 'builtin',
          pattern TEXT NOT NULL,
          action TEXT NOT NULL DEFAULT 'block',
          enabled INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_dlp_rules_org ON dlp_rules(org_id, enabled);

        CREATE TABLE IF NOT EXISTS gdpr_requests (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          user_id TEXT NOT NULL DEFAULT '',
          user_email TEXT NOT NULL,
          request_type TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'completed',
          requested_by TEXT NOT NULL DEFAULT '',
          completed_at TEXT NOT NULL DEFAULT (datetime('now')),
          summary_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (org_id) REFERENCES organisations(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_gdpr_requests_org ON gdpr_requests(org_id, created_at DESC);
      `);
    },
  },
  {
    version: 16,
    name: "016_creem_billing_and_translation",
    up(db) {
      addColumnIfMissing(db, "organisations", "creem_customer_id", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "organisations", "creem_subscription_id", "TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 17,
    name: "017_attachments_and_pg_search_indexes",
    up(db) {
      db.execRaw("CREATE INDEX IF NOT EXISTS idx_attachments_message ON attachments(message_id);");
      if (db.driver === "postgres") {
        db.execRaw(`
          CREATE INDEX IF NOT EXISTS idx_messages_pg_fts ON messages
          USING GIN (
            to_tsvector(
              'english',
              COALESCE(subject, '') || ' ' ||
              COALESCE(from_email, '') || ' ' ||
              COALESCE(from_name, '') || ' ' ||
              COALESCE(to_emails, '') || ' ' ||
              COALESCE(text_body, '')
            )
          );
        `);
      }
    },
  },
  {
    version: 18,
    name: "018_message_tracker_count",
    up(db) {
      // How many trackers Zinq removed from a received email, for the inbox shield.
      addColumnIfMissing(db, "messages", "tracker_count", "INTEGER NOT NULL DEFAULT 0");
    },
  },
  {
    version: 19,
    name: "019_message_reply_to",
    up(db) {
      // The Reply-To address of a received email, so Reply goes where the sender asked.
      addColumnIfMissing(db, "messages", "reply_to", "TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 20,
    name: "020_message_references",
    up(db) {
      // The References header, so replies carry the whole conversation chain.
      addColumnIfMissing(db, "messages", "references_header", "TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 21,
    name: "021_scheduled_protected_notice",
    up(db) {
      // A password-protected email waiting to send keeps the notice outside people get.
      addColumnIfMissing(db, "scheduled_messages", "protected_token", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "scheduled_messages", "protected_text", "TEXT NOT NULL DEFAULT ''");
      addColumnIfMissing(db, "scheduled_messages", "protected_html", "TEXT NOT NULL DEFAULT ''");
    },
  },
  {
    version: 22,
    name: "022_sso_requests_and_auto_delete",
    up(db) {
      // SAML sign-ins waiting for the company's answer. Each one can be used once.
      db.execRaw(`
        CREATE TABLE IF NOT EXISTS sso_requests (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          value TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        );
      `);
      // Off for every existing policy: saved retention days never deleted
      // mail before, so an owner has to turn deleting on.
      addColumnIfMissing(db, "retention_policies", "auto_delete", "INTEGER NOT NULL DEFAULT 0");
    },
  },
];

export function runMigrations(db: DbAdapter): number[] {
  db.execRaw(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set(
    db
      .queryAll<{ version: number }>("SELECT version FROM schema_migrations")
      .map((r) => r.version)
  );

  const newlyApplied: number[] = [];
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.transaction(() => {
      migration.up(db);
      db.execute(
        "INSERT INTO schema_migrations (version, name) VALUES (?, ?)",
        migration.version,
        migration.name
      );
    });
    newlyApplied.push(migration.version);
  }

  return newlyApplied;
}
