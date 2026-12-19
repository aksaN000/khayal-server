import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const withPayments = process.argv.includes("--payments");
const suites = readdirSync(new URL(".", import.meta.url))
  .filter((file) => file.endsWith("-test.mjs"))
  .filter((file) => withPayments || file !== "pay-test.mjs")
  .sort();

// Suites that reach an outside service run only when its key is set, so a bare checkout (or CI without secrets) still passes.
const NEEDS = {
  "rubai-test.mjs": "GEMINI_API_KEY",
  "order-test.mjs": "STRIPE_SECRET_KEY",
  "pay-test.mjs": "STRIPE_SECRET_KEY",
  "extras-test.mjs": "STRIPE_SECRET_KEY",
  "studio-test.mjs": "STRIPE_SECRET_KEY",
  "demo-reset-test.mjs": "STRIPE_SECRET_KEY",
};
const env = Object.fromEntries(readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));

let failed = 0;
for (const suite of suites) {
  if (NEEDS[suite] && !env[NEEDS[suite]]) {
    console.log(`skip  ${suite.padEnd(22)} needs ${NEEDS[suite]}`);
    continue;
  }
  const result = spawnSync(process.execPath, [fileURLToPath(new URL(suite, import.meta.url))], { encoding: "utf8" });
  const output = `${result.stdout}${result.stderr}`;
  const line = output.trim().split("\n").at(-1) ?? "";
  const ok = result.status === 0 && /\b0 failed/.test(output);
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${suite.padEnd(22)} ${line}`);
  if (!ok) console.log(output.split("\n").filter((l) => l.startsWith("FAIL") || /Error/.test(l)).slice(0, 8).join("\n"));
}
console.log(failed ? `\n${failed} suite(s) failed` : "\nAll suites passed");
process.exit(failed ? 1 : 0);
