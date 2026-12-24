/**
 * For buttons and forms in the browser: a request that never throws, so a lost
 * connection ends up in the same "it failed" path as an error from the server.
 */
export async function sendRequest(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return new Response("{}", { status: 503, headers: { "Content-Type": "application/json" } });
  // A proxy can answer an error with a web page; callers expect JSON.
  if (!res.ok && !res.headers.get("content-type")?.includes("json")) {
    return new Response("{}", { status: res.status, headers: { "Content-Type": "application/json" } });
  }
  return res;
}

export const ERROR_NOTICE_EVENT = "zinq:error-notice";

/** Shows a short error at the bottom of the page (see ErrorNotice). */
export function showErrorNotice(text: string): void {
  window.dispatchEvent(new CustomEvent(ERROR_NOTICE_EVENT, { detail: text }));
}

/** True when the request failed, after telling the user why. */
export async function requestFailed(res: Response, fallback: string): Promise<boolean> {
  if (res.ok) return false;
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  showErrorNotice(typeof body?.error === "string" && body.error ? body.error : fallback);
  return true;
}
