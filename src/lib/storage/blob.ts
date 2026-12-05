import fs from "node:fs/promises";
import path from "node:path";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import type { DbAdapter } from "./db-adapter";

export interface BlobStorage {
  readonly driver: "local" | "s3";
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

export class LocalBlobStorage implements BlobStorage {
  readonly driver = "local" as const;

  constructor(private readonly rootDir: string) {}

  private resolveSafePath(key: string): string {
    const cleanKey = key.replace(/^\/+/, "");
    const resolved = path.resolve(this.rootDir, cleanKey);
    const rootResolved = path.resolve(this.rootDir);
    if (
      resolved !== rootResolved &&
      !resolved.startsWith(rootResolved + path.sep)
    ) {
      throw new Error("Invalid storage key");
    }
    return resolved;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const filePath = this.resolveSafePath(key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, data);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      const filePath = this.resolveSafePath(key);
      return await fs.readFile(filePath);
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      const filePath = this.resolveSafePath(key);
      await fs.unlink(filePath);
    } catch {
      // ignore missing file
    }
  }
}

export class S3BlobStorage implements BlobStorage {
  readonly driver = "s3" as const;
  private readonly client: S3Client;

  constructor(
    private readonly bucket: string,
    options: {
      endpoint?: string;
      region?: string;
      accessKeyId?: string;
      secretAccessKey?: string;
    }
  ) {
    this.client = new S3Client({
      region: options.region || "auto",
      endpoint: options.endpoint || undefined,
      forcePathStyle: Boolean(options.endpoint),
      credentials:
        options.accessKeyId && options.secretAccessKey
          ? {
              accessKeyId: options.accessKeyId,
              secretAccessKey: options.secretAccessKey,
            }
          : undefined,
    });
  }

  async put(key: string, data: Buffer, contentType?: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentType || "application/octet-stream",
      })
    );
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
      if (!res.Body) return null;
      const bytes = await res.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
    } catch {
      // ignore
    }
  }
}

const globalForBlob = globalThis as unknown as {
  __zinqBlob?: BlobStorage;
};

export function getBlobStorage(): BlobStorage {
  if (globalForBlob.__zinqBlob) {
    return globalForBlob.__zinqBlob;
  }

  const bucket = process.env.ZINQ_S3_BUCKET;
  if (bucket) {
    globalForBlob.__zinqBlob = new S3BlobStorage(bucket, {
      endpoint: process.env.ZINQ_S3_ENDPOINT,
      region: process.env.ZINQ_S3_REGION || "auto",
      accessKeyId: process.env.ZINQ_S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.ZINQ_S3_SECRET_ACCESS_KEY,
    });
  } else {
    const dir =
      process.env.ZINQ_STORAGE_DIR || path.join(process.cwd(), "data", "storage");
    globalForBlob.__zinqBlob = new LocalBlobStorage(dir);
  }

  return globalForBlob.__zinqBlob;
}

export async function migrateBase64Attachments(
  db: DbAdapter,
  storage: BlobStorage
): Promise<number> {
  const legacyRows = db.queryAll<{
    id: string;
    message_id: string;
    content_type: string;
    content_base64: string;
  }>(
    "SELECT id, message_id, content_type, content_base64 FROM attachments WHERE storage_key = '' AND content_base64 != ''"
  );

  let migrated = 0;
  for (const row of legacyRows) {
    const key = `attachments/${row.message_id}/${row.id}`;
    const buffer = Buffer.from(row.content_base64, "base64");
    await storage.put(key, buffer, row.content_type);
    db.execute(
      "UPDATE attachments SET storage_key = ?, content_base64 = '' WHERE id = ?",
      key,
      row.id
    );
    migrated += 1;
  }

  return migrated;
}
