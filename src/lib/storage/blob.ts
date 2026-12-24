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
  /** Where the files are, so two regions set to the same bucket count as one store. */
  readonly location?: string;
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

/**
 * Server-side encryption to request on uploads. Backblaze B2 supports SSE-B2
 * (AES-256) through the S3 header, so we always ask for it there; other S3
 * stores opt in with ZINQ_S3_SSE=AES256 (some, like MinIO without KMS, reject it).
 * ZINQ_S3_SSE=off turns it off everywhere.
 */
export function s3EncryptionParams(endpoint?: string): { ServerSideEncryption?: "AES256" } {
  const mode = (process.env.ZINQ_S3_SSE || "").trim().toLowerCase();
  if (mode === "off") return {};
  if (mode === "aes256" || /backblazeb2\.com/i.test(endpoint || "")) {
    return { ServerSideEncryption: "AES256" };
  }
  return {};
}

export class S3BlobStorage implements BlobStorage {
  readonly driver = "s3" as const;
  readonly location: string;
  private readonly client: S3Client;
  private readonly sse: { ServerSideEncryption?: "AES256" };

  constructor(
    private readonly bucket: string,
    options: {
      endpoint?: string;
      region?: string;
      accessKeyId?: string;
      secretAccessKey?: string;
    }
  ) {
    this.location = `${(options.endpoint || "").replace(/\/+$/, "")}|${bucket}`;
    this.sse = s3EncryptionParams(options.endpoint);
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
        ...this.sse,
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

export type DataRegion = "us" | "eu";

export const DATA_REGIONS: Record<
  DataRegion,
  { id: DataRegion; label: string; b2Region: string; defaultEndpoint: string }
> = {
  us: {
    id: "us",
    label: "United States (Backblaze B2 US)",
    b2Region: "us-west-004",
    defaultEndpoint: "https://s3.us-west-004.backblazeb2.com",
  },
  eu: {
    id: "eu",
    label: "European Union (Backblaze B2 EU — GDPR)",
    b2Region: "eu-central-003",
    defaultEndpoint: "https://s3.eu-central-003.backblazeb2.com",
  },
};

export function normalizeDataRegion(raw?: string | null): DataRegion {
  return (raw || "").trim().toLowerCase() === "eu" ? "eu" : "us";
}

export function resolveS3RegionConfig(region: DataRegion) {
  if (region === "eu") {
    const bucket = process.env.ZINQ_S3_BUCKET_EU || process.env.ZINQ_S3_BUCKET;
    if (!bucket) return null;
    return {
      bucket,
      endpoint:
        process.env.ZINQ_S3_ENDPOINT_EU ||
        process.env.ZINQ_S3_ENDPOINT ||
        DATA_REGIONS.eu.defaultEndpoint,
      region:
        process.env.ZINQ_S3_REGION_EU ||
        process.env.ZINQ_S3_REGION ||
        DATA_REGIONS.eu.b2Region,
      accessKeyId:
        process.env.ZINQ_S3_ACCESS_KEY_ID_EU || process.env.ZINQ_S3_ACCESS_KEY_ID,
      secretAccessKey:
        process.env.ZINQ_S3_SECRET_ACCESS_KEY_EU ||
        process.env.ZINQ_S3_SECRET_ACCESS_KEY,
    };
  }

  const bucket = process.env.ZINQ_S3_BUCKET_US || process.env.ZINQ_S3_BUCKET;
  if (!bucket) return null;
  return {
    bucket,
    endpoint:
      process.env.ZINQ_S3_ENDPOINT_US ||
      process.env.ZINQ_S3_ENDPOINT ||
      DATA_REGIONS.us.defaultEndpoint,
    region:
      process.env.ZINQ_S3_REGION_US ||
      process.env.ZINQ_S3_REGION ||
      DATA_REGIONS.us.b2Region,
    accessKeyId:
      process.env.ZINQ_S3_ACCESS_KEY_ID_US || process.env.ZINQ_S3_ACCESS_KEY_ID,
    secretAccessKey:
      process.env.ZINQ_S3_SECRET_ACCESS_KEY_US ||
      process.env.ZINQ_S3_SECRET_ACCESS_KEY,
  };
}

const globalForBlob = globalThis as unknown as {
  __zinqBlob?: BlobStorage;
  __zinqBlobByRegion?: Partial<Record<DataRegion, BlobStorage>>;
  __zinqBlobReader?: BlobStorage;
};

/**
 * Files are written to the storage of the owning organisation's region, but
 * many readers (downloads, IMAP, retries, deletes) only know the key. This
 * wraps the default storage so reads fall back to the regional stores and
 * deletes clear every copy. Writes still go to the default store.
 */
class FallbackBlobStorage implements BlobStorage {
  constructor(private readonly primary: BlobStorage, private readonly others: () => BlobStorage[]) {}
  get driver() {
    return this.primary.driver;
  }
  put(key: string, data: Buffer, contentType?: string) {
    return this.primary.put(key, data, contentType);
  }
  /** The other stores, without any that is the same bucket as one already listed. */
  private distinctOthers(): BlobStorage[] {
    const seen = [this.primary];
    for (const store of this.others()) {
      if (!seen.some((s) => s === store || (s.location && s.location === store.location))) seen.push(store);
    }
    return seen.slice(1);
  }
  async get(key: string): Promise<Buffer | null> {
    const first = await this.primary.get(key);
    if (first) return first;
    for (const store of this.distinctOthers()) {
      const found = await store.get(key).catch(() => null);
      if (found) return found;
    }
    return null;
  }
  async delete(key: string): Promise<void> {
    const stores = [this.primary, ...this.distinctOthers()];
    await Promise.all(stores.map((s) => s.delete(key).catch(() => undefined)));
  }
}

export function getBlobStorage(region?: DataRegion): BlobStorage {
  if (!region) {
    globalForBlob.__zinqBlobReader ??= new FallbackBlobStorage(getDefaultBlobStorage(), () => [
      getBlobStorage("us"),
      getBlobStorage("eu"),
    ]);
    return globalForBlob.__zinqBlobReader;
  }
  return getRegionalBlobStorage(region);
}

function getDefaultBlobStorage(): BlobStorage {
  {
    if (globalForBlob.__zinqBlob) {
      return globalForBlob.__zinqBlob;
    }
    const bucket = process.env.ZINQ_S3_BUCKET || process.env.ZINQ_S3_BUCKET_US;
    if (bucket) {
      globalForBlob.__zinqBlob = new S3BlobStorage(bucket, {
        endpoint: process.env.ZINQ_S3_ENDPOINT || process.env.ZINQ_S3_ENDPOINT_US,
        region: process.env.ZINQ_S3_REGION || process.env.ZINQ_S3_REGION_US || "auto",
        accessKeyId:
          process.env.ZINQ_S3_ACCESS_KEY_ID || process.env.ZINQ_S3_ACCESS_KEY_ID_US,
        secretAccessKey:
          process.env.ZINQ_S3_SECRET_ACCESS_KEY ||
          process.env.ZINQ_S3_SECRET_ACCESS_KEY_US,
      });
    } else {
      const dir =
        process.env.ZINQ_STORAGE_DIR || path.join(process.cwd(), "data", "storage");
      globalForBlob.__zinqBlob = new LocalBlobStorage(dir);
    }
    return globalForBlob.__zinqBlob;
  }
}

function getRegionalBlobStorage(region: DataRegion): BlobStorage {
  const normalized = normalizeDataRegion(region);
  globalForBlob.__zinqBlobByRegion ??= {};
  const cached = globalForBlob.__zinqBlobByRegion[normalized];
  if (cached) return cached;

  const s3Cfg = resolveS3RegionConfig(normalized);
  const instance: BlobStorage = s3Cfg
    ? new S3BlobStorage(s3Cfg.bucket, {
        endpoint: s3Cfg.endpoint,
        region: s3Cfg.region,
        accessKeyId: s3Cfg.accessKeyId,
        secretAccessKey: s3Cfg.secretAccessKey,
      })
    : new LocalBlobStorage(
        path.join(
          process.env.ZINQ_STORAGE_DIR || path.join(process.cwd(), "data", "storage"),
          `region-${normalized}`
        )
      );

  globalForBlob.__zinqBlobByRegion[normalized] = instance;
  return instance;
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
