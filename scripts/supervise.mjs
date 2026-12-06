import { spawn } from "node:child_process";

const mode = (process.env.ZINQ_SERVICE || "all").toLowerCase();

const SERVICES = {
  web: {
    name: "web",
    command: process.execPath,
    args: ["server.js"],
  },
  mail: {
    name: "mail",
    command: "./node_modules/.bin/tsx",
    args: ["src/server/smtp.ts"],
  },
};

const selected =
  mode === "web"
    ? [SERVICES.web]
    : mode === "mail"
      ? [SERVICES.mail]
      : [SERVICES.mail, SERVICES.web];

let shuttingDown = false;
const children = new Map();

function startService(svc, attempt = 0) {
  if (shuttingDown) return;

  const startedAt = Date.now();
  console.log(`[Zinq Supervisor] Starting ${svc.name} (attempt ${attempt + 1})`);

  const child = spawn(svc.command, svc.args, {
    stdio: "inherit",
    env: process.env,
  });
  children.set(svc.name, child);

  child.on("exit", (code, signal) => {
    children.delete(svc.name);
    if (shuttingDown) return;

    const uptimeMs = Date.now() - startedAt;
    const nextAttempt = uptimeMs > 60_000 ? 0 : attempt + 1;
    const delayMs = Math.min(30_000, 1000 * 2 ** Math.min(nextAttempt, 5));

    console.error(
      `[Zinq Supervisor] ${svc.name} exited (code=${code}, signal=${signal}). Restarting in ${delayMs}ms...`
    );
    setTimeout(() => startService(svc, nextAttempt), delayMs);
  });

  child.on("error", (err) => {
    console.error(`[Zinq Supervisor] Failed to spawn ${svc.name}:`, err);
  });
}

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Zinq Supervisor] Received ${signal}, shutting down services...`);

  for (const [name, child] of children.entries()) {
    console.log(`[Zinq Supervisor] Stopping ${name}...`);
    child.kill("SIGTERM");
  }

  const forceTimer = setTimeout(() => {
    for (const child of children.values()) {
      child.kill("SIGKILL");
    }
    process.exit(0);
  }, 10_000);
  forceTimer.unref();

  const checkDone = setInterval(() => {
    if (children.size === 0) {
      clearInterval(checkDone);
      clearTimeout(forceTimer);
      process.exit(0);
    }
  }, 100);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

for (const svc of selected) {
  startService(svc);
}
