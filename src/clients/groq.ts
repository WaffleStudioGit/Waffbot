import { WAFFBOT_SYSTEM_PROMPT } from "../persona.js";

export type GroqRole = "system" | "user" | "assistant" | "tool";

export type GroqToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
};

export type GroqMessage = {
  role: GroqRole;
  content: string | null;
  tool_calls?: GroqToolCall[];
  tool_call_id?: string;
  name?: string;
};

export type GroqToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type GroqToolExecutor = (
  name: string,
  args: Record<string, unknown>,
) => Promise<string>;

export type GroqChatOptions = {
  tools?: GroqToolDefinition[];
  executeTool?: GroqToolExecutor;
  maxToolRounds?: number;
};

export type GroqClient = {
  chat(userMessage: string, options?: GroqChatOptions): Promise<string>;
};

export type GroqClientOptions = {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
};

const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

type GroqChoiceMessage = {
  role?: string;
  content?: string | null;
  tool_calls?: GroqToolCall[];
};

type GroqCompletionResponse = {
  choices?: Array<{
    message?: GroqChoiceMessage;
    finish_reason?: string;
  }>;
};

function parseToolArgs(raw: string): Record<string, unknown> {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch (error) {
    throw new Error(
      `Groq tool arguments were not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function createGroqClient(options: GroqClientOptions): GroqClient {
  if (!options.apiKey?.trim()) {
    throw new Error("GROQ_API_KEY is required to create the Groq client");
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const model = options.model.trim() || "llama-3.3-70b-versatile";

  async function complete(messages: GroqMessage[], tools?: GroqToolDefinition[]) {
    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: 0.6,
      max_tokens: 400,
    };
    if (tools && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = "auto";
    }

    const response = await fetchImpl(GROQ_CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Groq API error ${response.status}: ${text.slice(0, 400)}`);
    }

    return (await response.json()) as GroqCompletionResponse;
  }

  return {
    async chat(userMessage: string, chatOptions: GroqChatOptions = {}): Promise<string> {
      const messages: GroqMessage[] = [
        { role: "system", content: WAFFBOT_SYSTEM_PROMPT },
        { role: "user", content: userMessage },
      ];

      const tools = chatOptions.tools;
      const executeTool = chatOptions.executeTool;
      const maxRounds = chatOptions.maxToolRounds ?? 4;

      for (let round = 0; round <= maxRounds; round += 1) {
        const data = await complete(messages, tools);
        const choice = data.choices?.[0];
        const message = choice?.message;
        if (!message) {
          throw new Error("Groq API returned no choices");
        }

        const toolCalls = message.tool_calls ?? [];
        if (toolCalls.length === 0) {
          const content = message.content?.trim();
          if (!content) {
            throw new Error("Groq API returned an empty reply");
          }
          return content;
        }

        if (!executeTool) {
          throw new Error(
            "Groq requested tool calls but no executeTool handler was provided",
          );
        }

        messages.push({
          role: "assistant",
          content: message.content ?? null,
          tool_calls: toolCalls,
        });

        for (const call of toolCalls) {
          const args = parseToolArgs(call.function.arguments);
          let toolContent: string;
          try {
            toolContent = await executeTool(call.function.name, args);
          } catch (error) {
            toolContent = JSON.stringify({
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            name: call.function.name,
            content: toolContent,
          });
        }
      }

      throw new Error(`Groq tool loop exceeded ${maxRounds} rounds`);
    },
  };
}
