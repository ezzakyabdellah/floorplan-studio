/**
 * Headless CLI over the domain layer.
 *
 *   npm run plan -- audit plan.txt
 *   npm run plan -- describe plan.txt
 *   npm run plan -- convert plan.json text        (or: convert plan.txt json)
 *   npm run plan -- spec
 *
 * Pass "-" as the file to read stdin. Exit code is 1 on errors, and 2 when `audit` finds failing checks.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { runAgentTool } from "../src/domain/floorplan/agentTools";

const [command, file, target] = process.argv.slice(2);
const commands: Record<string, string> = { spec: "plan_spec", audit: "audit_plan", describe: "describe_plan", convert: "convert_plan" };

if (!command || !commands[command] || (command !== "spec" && !file)) {
  console.error("Usage: plan <spec|audit|describe|convert> [file|-] [text|json]");
  process.exit(1);
}

const plan = command === "spec" ? "" : readFileSync(file === "-" ? 0 : file, "utf8");
const result = runAgentTool(commands[command], { plan, to: target }, randomUUID);
(result.isError ? console.error : console.log)(result.text);
if (result.isError) process.exit(1);
if (command === "audit" && (JSON.parse(result.text) as { failCount: number }).failCount > 0) process.exit(2);
