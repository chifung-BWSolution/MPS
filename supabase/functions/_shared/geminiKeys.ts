/** Gemini keys that can complete a generateContent call. Blank and duplicate values are dropped. */
export function geminiApiKeys(prefer: "primary" | "social" = "primary"): string[] {
  const primary = (Deno.env.get("GEMINI_API_KEY") || "").trim();
  const social = (Deno.env.get("GEMINI_SOCIAL_API_KEY") || "").trim();
  const ordered = prefer === "social" ? [social, primary] : [primary, social];
  const keys: string[] = [];
  for (const key of ordered) {
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

/** 401/403 is a rejected key. 402 is a key with no prepaid credit. Either way the next key may still answer. */
export function geminiAuthOrBillingFailure(status: number): boolean {
  return status === 401 || status === 402 || status === 403;
}
