import { describe, expect, it } from "vitest";

import type { CdpConnection } from "../src/cdpConnection.js";
import {
  executePageTool,
  normalizeCallResult,
  normalizePageTool,
  toolListSignature,
} from "../src/pageModelContext.js";

// 生成した式を実際に評価し、Chrome 159 と同じく object 以外の引数を拒否するページを再現する。
function connectionToPage(toolName: string): { cdp: CdpConnection; receivedInputs: unknown[] } {
  const receivedInputs: unknown[] = [];
  const document = {
    modelContext: {
      getTools: async () => [{ name: toolName }],
      executeTool: async (_tool: unknown, input: unknown) => {
        if (input === null || typeof input !== "object") {
          throw new TypeError("parameter 2 is not of type 'object'.");
        }
        receivedInputs.push(input);
        return "ok";
      },
    },
  };
  const cdp = {
    evaluate: (expression: string) =>
      new Function("document", `return ${expression}`)(document) as Promise<unknown>,
  } as unknown as CdpConnection;
  return { cdp, receivedInputs };
}

describe("executePageTool", () => {
  it.each([
    ["no arguments", {}],
    ["nested values", { clue: { word: "海", count: 2 }, targets: ["a", "b"] }],
    ["characters that need escaping", { text: '"quoted" \\ `x`\n\u2028' }],
  ])("passes arguments to the page as an object: %s", async (_label, args) => {
    // Given
    const { cdp, receivedInputs } = connectionToPage("give_clue");

    // When
    const result = await executePageTool(cdp, "give_clue", args);

    // Then
    expect(receivedInputs).toEqual([args]);
    expect(result).toEqual({ content: [{ type: "text", text: "ok" }] });
  });

  it("fails explicitly when the tool is not on the page", async () => {
    const { cdp } = connectionToPage("give_clue");

    await expect(executePageTool(cdp, "select_card", {})).rejects.toThrow(
      "tool not found on page: select_card",
    );
  });
});

describe("normalizePageTool", () => {
  it("passes through an object inputSchema (spec shape)", () => {
    const schema = { type: "object", properties: {} };
    expect(normalizePageTool({ name: "t", description: "", inputSchema: schema }).inputSchema).toBe(
      schema,
    );
  });

  it("fills an explicit empty schema when the page omits inputSchema", () => {
    expect(normalizePageTool({ name: "t", description: "" }).inputSchema).toEqual({
      type: "object",
      properties: {},
    });
  });

  it("throws explicitly for nameless or malformed tools", () => {
    expect(() => normalizePageTool({ description: "no name" })).toThrow();
    expect(() => normalizePageTool("not an object")).toThrow();
    expect(() => normalizePageTool({ name: "t", inputSchema: '{"type":"object"}' })).toThrow();
  });
});

describe("normalizeCallResult", () => {
  it("parses a CallToolResult JSON string (native executeTool shape)", () => {
    const result = normalizeCallResult('{"content":[{"type":"text","text":"ok"}]}');

    expect(result).toEqual({ content: [{ type: "text", text: "ok" }] });
  });

  it("wraps plain text (registerWebMcp shim shape) into text content", () => {
    const result = normalizeCallResult("current state:\n{...}");

    expect(result).toEqual({ content: [{ type: "text", text: "current state:\n{...}" }] });
  });

  it("passes through an object that already has a content array", () => {
    const value = { content: [{ type: "text", text: "x" }], isError: true };
    expect(normalizeCallResult(value)).toBe(value);
  });

  it("wraps other JSON values into text content", () => {
    expect(normalizeCallResult('{"answer":42}')).toEqual({
      content: [{ type: "text", text: '{"answer":42}' }],
    });
  });
});

describe("toolListSignature", () => {
  it("is order-insensitive over tool names", () => {
    expect(toolListSignature([{ name: "b" }, { name: "a" }])).toBe(
      toolListSignature([{ name: "a" }, { name: "b" }]),
    );
  });

  it("changes when the tool set changes", () => {
    expect(toolListSignature([{ name: "a" }])).not.toBe(
      toolListSignature([{ name: "a" }, { name: "b" }]),
    );
  });
});
