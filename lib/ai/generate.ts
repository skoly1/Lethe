import { zodTextFormat } from "openai/helpers/zod";
import { z, type ZodType } from "zod";
import {
  CodexGatewayError,
  generateWithCodex,
  isCodexGatewayConfigured,
  isCodexPreferred,
} from "@/lib/codex/gateway";
import {
  buildLetheInstructions,
  type LetheTask,
} from "@/lib/lethe/persona";
import { getOpenAIClient, getOpenAIModel } from "@/lib/openai";

export type AiProvider = "chatgpt-codex" | "openai-api";

export type AiGeneration<T> = {
  output: T;
  provider: AiProvider;
  model: string;
};

export class AiProviderError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 502, code = "ai_provider_error") {
    super(message);
    this.name = "AiProviderError";
    this.status = status;
    this.code = code;
  }
}

export function hasConfiguredAiProvider() {
  return Boolean(getOpenAIClient()) || isCodexGatewayConfigured();
}

function normaliseProviderError(error: unknown): AiProviderError {
  if (error instanceof AiProviderError) return error;
  if (error instanceof CodexGatewayError) {
    if (error.code === "lethe_auth_required") {
      return new AiProviderError(
        "Sign in to use your ChatGPT connection.",
        401,
        "lethe_auth_required",
      );
    }
    if (error.status === 401 || error.code === "chatgpt_not_connected") {
      return new AiProviderError(
        "Connect your ChatGPT subscription to continue.",
        401,
        "codex_auth_required",
      );
    }
    if (error.status === 429) {
      return new AiProviderError(
        "Your ChatGPT plan has reached its current Codex usage limit.",
        429,
        "codex_usage_limit",
      );
    }
    return new AiProviderError(error.message, error.status, error.code);
  }

  const candidate = error as { status?: unknown; code?: unknown } | null;
  if (candidate?.status === 401) {
    return new AiProviderError("The configured OpenAI API key was rejected.", 401, "openai_auth_error");
  }
  if (candidate?.status === 429) {
    return new AiProviderError("The configured OpenAI API project has reached its usage limit.", 429, "openai_usage_limit");
  }
  return new AiProviderError("The AI provider could not finish the request.");
}

export async function generateLetheStructured<T>({
  task,
  taskInstructions,
  input,
  schema,
  schemaName,
  userId,
}: {
  task: LetheTask;
  taskInstructions: string;
  input: string;
  schema: ZodType<T>;
  schemaName: string;
  userId: string;
}): Promise<AiGeneration<T>> {
  const instructions = buildLetheInstructions(task, taskInstructions);
  const openai = getOpenAIClient();
  const useCodex = isCodexGatewayConfigured() && (await isCodexPreferred(userId) || !openai);

  try {
    if (useCodex) {
      const response = await generateWithCodex<unknown>({
        instructions,
        input,
        outputSchema: z.toJSONSchema(schema) as Record<string, unknown>,
        userId,
      });
      return {
        output: schema.parse(response.output),
        provider: "chatgpt-codex",
        model: response.model?.trim() || "codex-auto",
      };
    }

    if (!openai) {
      throw new AiProviderError(
        "Connect ChatGPT or configure an OpenAI API key to continue.",
        503,
        "ai_provider_unconfigured",
      );
    }

    const response = await openai.responses.parse({
      model: getOpenAIModel(),
      store: false,
      instructions,
      input: [{ role: "user", content: [{ type: "input_text", text: input }] }],
      text: { format: zodTextFormat(schema, schemaName) },
    });
    if (!response.output_parsed) throw new Error("No structured output returned");
    return {
      output: schema.parse(response.output_parsed),
      provider: "openai-api",
      model: response.model?.trim() || getOpenAIModel(),
    };
  } catch (error) {
    throw normaliseProviderError(error);
  }
}

export function getAiErrorResponse(error: unknown, fallback: string) {
  const normalised = error instanceof AiProviderError ? error : normaliseProviderError(error);
  return {
    status: normalised.status,
    body: {
      error: normalised.message || fallback,
      code: normalised.code,
    },
  };
}
