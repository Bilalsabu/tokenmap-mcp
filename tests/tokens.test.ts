import { describe, expect, it } from "vitest";
import { estimateTokens, truncateToTokenBudget } from "../src/tokens.js";

describe("tokens", () => {
  it("estimates zero tokens for empty string", () => {
    expect(estimateTokens("")).toBe(0);
  });

  it("estimates more tokens for punctuation-dense code", () => {
    const prose = "this is a simple sentence with plain words only";
    const code = "const fn = (a: number, b: number): number => a + b;";
    expect(estimateTokens(code)).toBeGreaterThan(estimateTokens(prose));
  });

  it("keeps full text when within budget", () => {
    const text = "export const version = '1.0.0';";
    const result = truncateToTokenBudget(text, 500);
    expect(result.truncated).toBe(false);
    expect(result.text).toBe(text);
    expect(result.tokens).toBeGreaterThan(0);
  });

  it("truncates on line boundaries when exceeding budget", () => {
    const lines = Array.from(
      { length: 40 },
      (_, i) => `export function fn${i}() { return ${i}; }`,
    ).join("\n");
    const result = truncateToTokenBudget(lines, 50);
    expect(result.truncated).toBe(true);
    expect(result.tokens).toBeLessThanOrEqual(50);
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.text.length).toBeLessThan(lines.length);
  });

  it("handles zero budget and single huge line safely", () => {
    expect(truncateToTokenBudget("hello", 0)).toEqual({
      text: "",
      tokens: 0,
      truncated: true,
    });
    const huge = "x".repeat(500);
    const result = truncateToTokenBudget(huge, 20);
    expect(result.truncated).toBe(true);
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.text.length).toBeLessThan(huge.length);
  });
});
