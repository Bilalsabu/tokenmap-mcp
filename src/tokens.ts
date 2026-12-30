/**
 * Lightweight deterministic token estimator for code and prose.
 *
 * Uses a calibrated character-and-symbol heuristic (~3.6 chars/token for code,
 * ~4.0 chars/token for prose) so token budgets remain predictable without
 * requiring network downloads of large tokenizer vocabularies.
 */
export function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }

  let punctuationCount = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // Punctuation/operator chars often become their own tokens in BPE.
    if (
      (code >= 33 && code <= 47) ||
      (code >= 58 && code <= 64) ||
      (code >= 91 && code <= 96) ||
      (code >= 123 && code <= 126)
    ) {
      punctuationCount++;
    }
  }

  const baseEstimate = text.length / 4;
  const punctuationBoost = punctuationCount * 0.25;
  return Math.max(1, Math.ceil(baseEstimate + punctuationBoost));
}

/**
 * Truncates text to fit within an approximate token budget on a line boundary.
 */
export function truncateToTokenBudget(
  text: string,
  budgetTokens: number,
): { text: string; tokens: number; truncated: boolean } {
  if (budgetTokens <= 0 || !text) {
    return { text: "", tokens: 0, truncated: text.length > 0 };
  }

  const fullTokens = estimateTokens(text);
  if (fullTokens <= budgetTokens) {
    return { text, tokens: fullTokens, truncated: false };
  }

  const lines = text.split("\n");
  const kept: string[] = [];
  let used = 0;

  for (const line of lines) {
    const lineTokens = estimateTokens(line + "\n");
    if (used + lineTokens > budgetTokens) {
      break;
    }
    kept.push(line);
    used += lineTokens;
  }

  if (kept.length === 0) {
    const approxChars = Math.max(16, budgetTokens * 3);
    const sliced = text.slice(0, approxChars);
    return {
      text: sliced,
      tokens: estimateTokens(sliced),
      truncated: true,
    };
  }

  return {
    text: kept.join("\n"),
    tokens: used,
    truncated: true,
  };
}
