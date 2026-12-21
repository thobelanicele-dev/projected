// Runs FxInsites on this computer for a demo: `npm run demo`.
//
// It uses its own local database and none of the real keys. Next.js never
// replaces a setting that already has a value, even an empty one, so setting
// each one here means the real values in the .env files are never used.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = (name) => path.join(root, "node_modules", ".bin", name);
const APP_PORT = 3100;
const DB_PORT = 5545;

// Every setting in the example file (it holds names only), plus two the app
// also reads that aren't listed there.
const names = [...readFileSync(path.join(root, ".env.local.example"), "utf8").matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(
  (match) => match[1]
);
const blank = Object.fromEntries([...names, "FMP_API_KEY", "DATABASE_SSL_STRICT"].map((name) => [name, ""]));

const env = {
  ...process.env,
  ...blank,
  DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`,
  APP_URL: `http://localhost:${APP_PORT}`,
};

const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  process.exitCode = code;
}
function start(command, args) {
  const child = spawn(command, args, { cwd: root, env, stdio: ["ignore", "pipe", "inherit"] });
  child.stdout.pipe(process.stdout);
  child.on("error", (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on("exit", (code) => stop(code ?? 0));
  children.push(child);
  return child;
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const database = start(bin("pglite-server"), ["--db=.local-db-demo", `--port=${DB_PORT}`, "--max-connections=20"]);
let started = false;
database.stdout.on("data", (text) => {
  if (started || !/listening/i.test(String(text))) return;
  started = true;
  console.log(`\nDemo mode: test database only, no real keys. Open http://localhost:${APP_PORT}\n`);
  start(bin("next"), ["dev", "-p", String(APP_PORT)]);
});
