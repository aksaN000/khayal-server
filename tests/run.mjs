import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const withPayments = process.argv.includes("--payments");
const suites = readdirSync(new URL(".", import.meta.url))
  .filter((file) => file.endsWith("-test.mjs"))
  .filter((file) => withPayments || file !== "pay-test.mjs")
  .sort();

let failed = 0;
for (const suite of suites) {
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
