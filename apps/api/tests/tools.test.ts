import { describe, expect, it } from "vitest";
import { toolsForAgent, toToolDefinitions } from "../src/agents/tools/index.js";

describe("tools", () => {
  it("propose_tasks hanya untuk PM", () => {
    expect(toolsForAgent("pm").map((t) => t.name)).toContain("propose_tasks");
    expect(toolsForAgent("developer").map((t) => t.name)).not.toContain("propose_tasks");
  });

  it("menghasilkan JSON Schema yang valid untuk function calling", () => {
    const defs = toToolDefinitions(toolsForAgent("pm"));
    const propose = defs.find((d) => d.name === "propose_tasks")!;
    expect(propose.parameters).toMatchObject({ type: "object", properties: { tasks: { type: "array" } } });
    expect(propose.parameters).not.toHaveProperty("$schema");
  });
});
