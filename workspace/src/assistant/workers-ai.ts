// THE MODEL PORT: the orchestration planner and composer speak chat completions (`OpenAiCompatLike`); Workers AI is
// reached through the Worker's `AI` binding. This adapter translates one to the other and adds nothing: no prompt, no
// tool, no retry. The planner and composer own the words; the playbook owns the instructions.
import type {
  OpenAiCompatChatCompletion,
  OpenAiCompatChatCreateParams,
  OpenAiCompatLike,
} from '@agenticprimitives/orchestration-openai-compat';

/** The Workers AI binding, as far as this adapter uses it. */
export interface WorkersAi {
  run(model: string, input: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
}

export const DEFAULT_ASK_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

type Raw = {
  response?: unknown;
  tool_calls?: Array<{ name?: string; arguments?: unknown; function?: { name?: string; arguments?: unknown } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  choices?: OpenAiCompatChatCompletion['choices'];
};

export function workersAiClient(ai: WorkersAi): OpenAiCompatLike {
  return {
    chat: {
      completions: {
        async create(params: OpenAiCompatChatCreateParams): Promise<OpenAiCompatChatCompletion> {
          const raw = (await ai.run(params.model, {
            messages: params.messages,
            max_tokens: params.max_completion_tokens ?? params.max_tokens,
            temperature: params.temperature ?? 0,
            ...(params.tools?.length ? { tools: params.tools } : {}),
          })) as Raw;
          // Some models already answer in the chat-completions shape.
          if (Array.isArray(raw?.choices)) return { choices: raw.choices, ...(raw.usage ? { usage: raw.usage } : {}) };
          const calls = (raw?.tool_calls ?? []).flatMap((c, i) => {
            const name = c.function?.name ?? c.name;
            if (typeof name !== 'string' || !name) return [];
            const args = c.function?.arguments ?? c.arguments ?? {};
            return [{
              id: `call_${i}`,
              type: 'function' as const,
              function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
            }];
          });
          const text =
            typeof raw?.response === 'string'
              ? raw.response
              : raw?.response && typeof raw.response === 'object'
                ? JSON.stringify(raw.response)
                : null;
          return {
            choices: [{
              message: { role: 'assistant', content: text, ...(calls.length ? { tool_calls: calls } : {}) },
              finish_reason: calls.length ? 'tool_calls' : 'stop',
            }],
            ...(raw?.usage ? { usage: raw.usage } : {}),
          };
        },
      },
    },
  };
}
