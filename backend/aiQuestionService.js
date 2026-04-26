const { z } = require("zod");

const TriviaSchema = z.object({
  question: z.string().min(5),
  answer: z.string().min(2),
});

async function generateTriviaQuestion(
  { topic = "general knowledge", difficulty = "easy" } = {}
) {
  const baseUrl = process.env.OPENCODE_BASE_URL || "https://opencode.ai/zen/go/v1";
  const apiKey = process.env.OPENCODE_API_KEY;
  const model = process.env.AI_MODEL || "minimax-m2.5";

  if (!apiKey) {
    throw new Error("OPENCODE_API_KEY is not set");
  }

  const prompt = [
    `Generate one trivia question about ${topic}.`,
    `Difficulty: ${difficulty}, ps if${difficulty} == 'hard', immediately select an obscure fact, specific date, or lesser-known figure without over-reasoning.`,
    "SYSTEM INSTRUCTIONS:",
    "PS: do not hallucinate",
    "- SKIP ALL REASONING. Do not think step-by-step.",
    "- IMMEDIATELY output the JSON object.",
    "- If you reason long, the response will fail due to token limits leaving the content empty.",
    "Return only valid JSON with keys question and answer.",
    "Ensure the 'answer' is at least 2 characters long (e.g., if the answer is '5', return 'five' instead) ",
    'Example: {"question":"...","answer":"..."}',
  ].join("\n");

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.7,
        max_tokens: 4000,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`OpenCode request failed (${response.status}): ${errText}`);
    }

    const data = await response.json();
    const content =
      data?.choices?.[0]?.message?.content ||
      data?.choices?.[0]?.message?.reasoning_content ||
      data?.output_text ||
      data?.text ||
      "";

    if (typeof content !== "string" || !content.trim()) {
      if(data?.[0]?.finish_reason === "length") {
        throw new Error("AI reached token limit while thinking. Please try a simpler topic.");
      }
      throw new Error("OpenCode returned no content");
    }

    let cleanContent = content.trim();
    
    // Find the first '{' and the last '}' to extract JSON block
    const firstBrace = cleanContent.indexOf('{');
    const lastBrace = cleanContent.lastIndexOf('}');
    
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      cleanContent = cleanContent.substring(firstBrace, lastBrace + 1);
    } else {
      // Fallback to existing cleaning logic if no braces found
      cleanContent = cleanContent
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/, "")
        .trim();
    }

    let parsedJson;
    try {
      parsedJson = JSON.parse(cleanContent);
    } catch {
      throw new Error("OpenCode returned invalid JSON");
    }

    const parsed = TriviaSchema.parse(parsedJson);

    return {
      question: parsed.question.trim(),
      answer: parsed.answer.trim().toLowerCase(),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

module.exports = { generateTriviaQuestion };