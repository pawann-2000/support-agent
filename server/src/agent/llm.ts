import { z } from "zod";
import { OPENROUTER_URL } from "../config.ts";
import type { Config } from "../config.ts";
import { HttpError } from "../http/errors.ts";

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type LlmMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: Array<{
        id: string;
        type: "function";
        function: { name: string; arguments: string };
      }>;
    }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: unknown };
}

export interface CompletionRequest {
  messages: Array<LlmMessage>;
  tools: Array<ToolSpec>;
  forceTool?: string;
  signal: AbortSignal;
  onText?: (text: string) => void;
}

export interface Completion {
  content: string;
  toolCalls: Array<ToolCall>;
  usage: { input: number; output: number };
}

export interface Llm {
  configured: boolean;
  complete(request: CompletionRequest): Promise<Completion>;
}

const ProviderError = z.object({ code: z.number().optional(), message: z.string().optional() });
type ProviderError = z.infer<typeof ProviderError>;

const ErrorBody = z.object({ error: ProviderError.optional() });

const Chunk = z.object({
  error: ProviderError.optional(),
  choices: z
    .array(
      z.object({
        delta: z
          .object({
            content: z.string().nullish(),
            tool_calls: z
              .array(
                z.object({
                  index: z.number(),
                  id: z.string().nullish(),
                  function: z
                    .object({ name: z.string().nullish(), arguments: z.string().nullish() })
                    .nullish(),
                }),
              )
              .nullish(),
          })
          .nullish(),
        error: ProviderError.optional(),
      }),
    )
    .nullish(),
  usage: z
    .object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() })
    .nullish(),
});

async function* sseData(body: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<string> {
  let buffer = "";
  for await (const text of body.pipeThrough(new TextDecoderStream())) {
    buffer += text;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.startsWith("data:")) {
        yield line.slice(5).trim();
      }
    }
  }
}

const unavailable = () =>
  new HttpError(502, "ai_unavailable", "The AI assistant could not answer. Please try again.");

export function createLlm(ai: Config["ai"]): Llm {
  const openRouter = ai.baseUrl.startsWith(OPENROUTER_URL);

  return {
    configured: ai.configured,

    async complete({ messages, tools, forceTool, signal, onText }) {
      if (!ai.configured) {
        throw new HttpError(
          503,
          "ai_not_configured",
          "The AI assistant is not configured. Set AI_API_KEY on the server.",
        );
      }

      const headers = new Headers({ "Content-Type": "application/json" });
      if (ai.apiKey) {
        headers.set("Authorization", `Bearer ${ai.apiKey}`);
      }

      let status: number;
      let error: ProviderError | undefined;
      let content = "";
      const calls = new Map<number, ToolCall>();
      const usage = { input: 0, output: 0 };
      try {
        const response = await fetch(`${ai.baseUrl}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: ai.model,
            messages,
            tools,
            tool_choice: forceTool ? { type: "function", function: { name: forceTool } } : "auto",
            stream: true,
            ...(openRouter
              ? { provider: { require_parameters: true } }
              : { stream_options: { include_usage: true } }),
          }),
          signal,
        });
        status = response.status;
        if (!response.ok || !response.body) {
          const body = ErrorBody.safeParse(await response.json().catch(() => null)).data;
          error = body?.error ?? {};
        } else {
          for await (const data of sseData(response.body)) {
            if (data === "[DONE]") {
              break;
            }
            const chunk = Chunk.parse(JSON.parse(data));
            const choice = chunk.choices?.[0];
            error = chunk.error ?? choice?.error;
            if (error) {
              break;
            }
            const text = choice?.delta?.content;
            if (text) {
              content += text;
              onText?.(text);
            }
            for (const part of choice?.delta?.tool_calls ?? []) {
              const call = calls.get(part.index) ?? { id: "", name: "", arguments: "" };
              call.id ||= part.id ?? "";
              call.name ||= part.function?.name ?? "";
              call.arguments += part.function?.arguments ?? "";
              calls.set(part.index, call);
            }
            if (chunk.usage) {
              usage.input = chunk.usage.prompt_tokens ?? 0;
              usage.output = chunk.usage.completion_tokens ?? 0;
            }
          }
        }
      } catch (error_) {
        console.error("AI request failed:", error_);
        if (error_ instanceof DOMException && error_.name === "TimeoutError") {
          throw new HttpError(
            504,
            "ai_timeout",
            "The AI assistant took too long to answer. Please try again.",
          );
        }
        throw unavailable();
      }

      const toolCalls = [...calls.values()].map((call, i) => ({
        id: call.id || `call_${i}`,
        name: call.name,
        arguments: call.arguments || "{}",
      }));
      content = content.trim();
      if (!error && (forceTool || content || toolCalls.length > 0)) {
        return { content, toolCalls, usage };
      }

      const code = error?.code ?? status;
      console.error(`AI request failed (${code}): ${error?.message ?? "no answer in response"}`);
      if (code === 429) {
        throw new HttpError(
          429,
          "ai_rate_limited",
          "The AI service is busy. Please try again in a moment.",
        );
      }
      throw unavailable();
    },
  };
}
