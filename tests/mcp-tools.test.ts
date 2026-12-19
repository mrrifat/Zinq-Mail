import test from "node:test";
import assert from "node:assert/strict";
import { MCP_TOOLS } from "../src/lib/oauth/mcp-tools";

test("every MCP tool has a title, description and explicit boolean hints", () => {
  const names = new Set<string>();
  for (const tool of MCP_TOOLS) {
    assert.ok(tool.name.length > 0 && tool.name.length <= 64, `${tool.name}: name length`);
    assert.ok(!names.has(tool.name), `${tool.name}: duplicate name`);
    names.add(tool.name);
    assert.ok(tool.title, `${tool.name}: title`);
    assert.equal(tool.annotations.title, tool.title, `${tool.name}: annotation title`);
    assert.ok(tool.description.length >= 60, `${tool.name}: description too short`);
    for (const hint of ["readOnlyHint", "destructiveHint", "openWorldHint"] as const) {
      assert.equal(typeof tool.annotations[hint], "boolean", `${tool.name}: ${hint}`);
    }
    if (tool.annotations.readOnlyHint) {
      assert.equal(tool.annotations.destructiveHint, false, `${tool.name}: read-only tools are not destructive`);
    }
  }
});

test("send_email is marked as a destructive, open-world write", () => {
  const send = MCP_TOOLS.find((t) => t.name === "send_email");
  assert.ok(send);
  assert.equal(send.annotations.readOnlyHint, false);
  assert.equal(send.annotations.destructiveHint, true);
  assert.equal(send.annotations.openWorldHint, true);
});
