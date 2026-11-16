function fallbackTitles(narrationOnlyText: string): string[] {
  const firstLine = narrationOnlyText.split("\n")[0]?.trim() || "ប្រវត្តិដ៏គួរឱ្យចាប់អារម្មណ៍";
  const hook = firstLine.length > 60 ? `${firstLine.slice(0, 57)}...` : firstLine;
  return [hook, `${hook} (ត្រូវដឹង!)`, `រឿងពិតអំពី ${hook}`];
}

/**
 * Three YouTube title ideas for the finished video. Tries the local Ollama
 * model (same pattern as /api/ai-generate) with a short timeout, and falls
 * back to a simple template built from the script's hook line.
 */
export async function generateTitleIdeas(narrationOnlyText: string): Promise<string[]> {
  try {
    const response = await fetch("http://127.0.0.1:11434/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "llama3",
        prompt: `Script:\n${narrationOnlyText}\n\nWrite 3 short, punchy Khmer YouTube titles for this video. Output strictly as a JSON array of 3 strings, nothing else.`,
        stream: false,
        format: "json",
      }),
      signal: AbortSignal.timeout(4500),
    });
    if (response.ok) {
      const data = await response.json();
      const parsed = JSON.parse(data.response);
      if (Array.isArray(parsed) && parsed.length >= 3 && parsed.every((t) => typeof t === "string")) {
        return parsed.slice(0, 3);
      }
    }
  } catch {
    // Ollama not reachable; use the deterministic fallback below.
  }
  return fallbackTitles(narrationOnlyText);
}
