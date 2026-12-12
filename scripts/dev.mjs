// One local session: Postgres, the gateway, and the iOS Simulator.
// Ctrl+C stops the gateway and the Expo process. Postgres keeps running.
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const running = [];
let stopping = false;

function prefix(label, stream) {
  let pending = "";
  return (chunk) => {
    pending += chunk.toString();
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) stream.write(`[${label}] ${line}\n`);
  };
}

function start(label, command, args) {
  const child = spawn(command, args, {
    cwd: root,
    env: process.env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", prefix(label, process.stdout));
  child.stderr.on("data", prefix(label, process.stderr));
  const done = new Promise((resolveExit) => {
    child.on("error", (error) => resolveExit({ code: 1, error }));
    child.on("exit", (code, signal) => resolveExit({ code: code ?? 1, signal }));
  });
  const proc = { label, child, done };
  running.push(proc);
  return proc;
}

function signal(child, name) {
  if (child.exitCode !== null || child.pid === undefined) return;
  try {
    process.kill(-child.pid, name);
  } catch {
    try {
      child.kill(name);
    } catch {
      // already gone
    }
  }
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const proc of running) signal(proc.child, "SIGINT");
  setTimeout(() => {
    for (const proc of running) signal(proc.child, "SIGKILL");
  }, 2000).unref();
  Promise.all(running.map((proc) => proc.done)).then(() => process.exit(code));
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

function exec(command, args) {
  return new Promise((resolveExit, reject) => {
    const child = spawn(command, args, { cwd: root, env: process.env, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => resolveExit(code ?? 1));
  });
}

const db = await exec("docker", ["compose", "-f", "db/docker-compose.yml", "up", "-d", "--wait"]);
if (db !== 0) {
  console.error("Postgres did not start. Docker has to be running.");
  process.exit(db);
}

const gateway = start("gateway", "npm", ["run", "dev", "-w", "gateway"]);
const ios = start("ios", "npm", ["run", "ios", "-w", "app"]);

gateway.done.then((result) => {
  if (stopping || result.code === 0) return;
  console.error(`[gateway] exited ${result.code}`);
  stop(result.code);
});

ios.done.then((result) => {
  if (stopping || result.code === 0) return;
  console.error("[ios] exited " + result.code + ". The gateway is still running. Ctrl+C stops it.");
});
