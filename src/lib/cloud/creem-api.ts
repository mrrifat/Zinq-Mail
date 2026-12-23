/** Plain calls to the Creem API. Plans live in creem.ts, extra storage in storage-addon.ts. */

export function getCreemApiBase(): string {
  const key = process.env.CREEM_API_KEY || "";
  if (
    process.env.CREEM_TEST_MODE === "true" ||
    key.startsWith("creem_test_")
  ) {
    return "https://test-api.creem.io";
  }
  return (process.env.CREEM_API_BASE || "https://api.creem.io").replace(/\/+$/, "");
}

export async function creemPost<T>(path: string, body: unknown): Promise<T> {
  const apiKey = process.env.CREEM_API_KEY?.trim();
  if (!apiKey) throw new Error("CREEM_API_KEY is not configured");
  const res = await fetch(`${getCreemApiBase()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Creem ${path} failed (${res.status}): ${text.slice(0, 160)}`);
  }
  return (await res.json()) as T;
}

export async function creemGet<T>(path: string): Promise<T> {
  const apiKey = process.env.CREEM_API_KEY?.trim();
  if (!apiKey) throw new Error("CREEM_API_KEY is not configured");
  const res = await fetch(`${getCreemApiBase()}${path}`, {
    headers: { "x-api-key": apiKey },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Creem GET ${path.split("?")[0]} failed (${res.status})`);
  return (await res.json()) as T;
}

/** Cancel a subscription now, so nothing more is charged (account or org deletion). */
export async function cancelCreemSubscription(subscriptionId: string): Promise<void> {
  await creemPost(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {});
}
