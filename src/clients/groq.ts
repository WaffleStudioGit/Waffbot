import { WAFFBOT_SYSTEM_PROMPT } from "../persona.js";

export type GroqMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type GroqClient = {
  chat(userMessage: string): Promise<string>;
};

export type GroqClientOptions = {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
};

const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

export function createGroqClient(options: GroqClientOptions): GroqClient {
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async chat(userMessage: string): Promise<string> {
      const messages: GroqMessage[] = [
        { role: "system", content: WAFFBOT_SYSTEM_PROMPT },
        { role: "user", content: userMessage },
      ];

      const response = await fetchImpl(GROQ_CHAT_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: options.model,
          messages,
          temperature: 0.6,
          max_tokens: 220,
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Groq API error ${response.status}: ${body.slice(0, 400)}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new Error("Groq API returned an empty reply");
      }
      return content;
    },
  };
}
