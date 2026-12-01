import { describe, expect, it } from "vitest";
import { COMPLIANCE_CODES } from "./compliance";
import { AGENT_TOOLS, runAgentTool } from "./agentTools";
import { createDefaultScene } from "./defaultScene";
import { serializePlanText } from "./planText";
import { serializeSceneFile } from "./sceneFile";

const ids = () => "id";
const text = serializePlanText(createDefaultScene());

describe("agent tools", () => {
  it("lists spec, audit, describe and convert", () => {
    expect(AGENT_TOOLS.map((t) => t.name)).toEqual(["plan_spec", "audit_plan", "describe_plan", "convert_plan"]);
  });

  it("audits plan text and scene JSON the same way", () => {
    const fromText = runAgentTool("audit_plan", { plan: text }, ids);
    const fromJson = runAgentTool("audit_plan", { plan: serializeSceneFile(createDefaultScene()) }, ids);
    expect(fromText.isError).toBe(false);
    expect(fromText.text).toBe(fromJson.text);
    const report = JSON.parse(fromText.text);
    expect(report.allPassing).toBe(true);
    expect(report.checks.map((c: { code: string }) => c.code)).toEqual(["EGRESS_OK", "CONNECTIVITY_OK", "REACH_OK"]);
  });

  it("describes rooms", () => {
    expect(runAgentTool("describe_plan", { plan: text }, ids).text).toContain("Room 1:");
  });

  it("converts text to JSON and back", () => {
    const json = runAgentTool("convert_plan", { plan: text, to: "json" }, ids).text;
    expect(JSON.parse(json).walls).toHaveLength(4);
    expect(runAgentTool("convert_plan", { plan: json, to: "text" }, ids).text).toBe(text);
  });

  it("returns errors as results instead of throwing", () => {
    expect(runAgentTool("audit_plan", {}, ids)).toMatchObject({ isError: true });
    expect(runAgentTool("audit_plan", { plan: "wall a 0 0 1 1" }, ids)).toMatchObject({ isError: true });
    expect(runAgentTool("convert_plan", { plan: text, to: "pdf" }, ids)).toMatchObject({ isError: true });
    expect(runAgentTool("nope", {}, ids)).toMatchObject({ isError: true });
  });

  it("spec documents the grammar and every check code", () => {
    const spec = runAgentTool("plan_spec", {}, ids).text;
    expect(spec).toContain("wall <id>");
    for (const code of Object.keys(COMPLIANCE_CODES)) expect(spec).toContain(code);
  });

  it("every code an audit emits is documented", () => {
    const emitted = JSON.parse(runAgentTool("audit_plan", { plan: text }, ids).text).checks.map((c: { code: string }) => c.code);
    for (const code of emitted) expect(Object.keys(COMPLIANCE_CODES)).toContain(code);
  });
});
