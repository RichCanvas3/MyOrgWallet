// THE READING MODEL: Claude, asked once for one structured answer. It is given no tool, no credential and no link to
// follow. The words it is given come from the research plan in app.config.json; this file only carries them.
import Anthropic from '@anthropic-ai/sdk';
import type { Env } from './env.js';

export const DEFAULT_RESEARCH_MODEL = 'claude-haiku-5-5';
export interface ReadRequest { system: string; input: unknown; schema: Record<string, unknown>; timeout: number; /** Pictures to look at, numbered from 1 in this order. */ pictures?: { type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }[] }
export interface ReadingModel {
  name: string;
  read(request: ReadRequest): Promise<{ value: unknown; tokensIn: number; tokensOut: number }>;
}
/** Why no answer came, in words for the report. `refused`: the request itself was not accepted, so a smaller one may be. */
export class ReadingError extends Error { constructor(message: string, readonly refused = false) { super(message); } }

export function readingModel(env: Env, client?: Pick<Anthropic, 'messages'>): ReadingModel | null {
  if (!client && !env.ANTHROPIC_API_KEY) return null;
  const claude = client ?? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1 });
  const name = env.RESEARCH_MODEL || DEFAULT_RESEARCH_MODEL;
  return { name, async read({ system, input, schema, timeout, pictures }) {
    let message: Anthropic.Message;
    try {
      // A hard stop: the SDK's own timeout applies to each attempt.
      message = await claude.messages.create({ model: name, max_tokens: 8000, system,
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        messages: [{ role: 'user', content: pictures?.length ? [...pictures.flatMap((p, i) => [{ type: 'text' as const, text: `Picture ${i + 1}:` }, { type: 'image' as const, source: { type: 'base64' as const, media_type: p.type, data: p.data } }]), { type: 'text' as const, text: JSON.stringify(input) }] : JSON.stringify(input) }] }, { timeout, signal: AbortSignal.timeout(timeout) });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new ReadingError('the Anthropic key was not accepted');
      if (e instanceof Anthropic.RateLimitError) throw new ReadingError('the model is at its rate limit');
      if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError) throw new ReadingError('the model ran out of time');
      if (e instanceof Anthropic.BadRequestError) {
        // The API says why in its own words (an empty account, a form it cannot use). The report carries them, so the cause is not guessed.
        const body = e.error as { error?: { message?: unknown } } | undefined, said = typeof body?.error?.message === 'string' ? body.error.message : e.message;
        const why = said.replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 200);
        console.warn('[reading] the request was not accepted', JSON.stringify({ model: name, why }));
        throw new ReadingError('the model did not accept the request' + (why ? ': ' + why : ''), true);
      }
      throw new ReadingError('the model could not be reached');
    }
    if (message.stop_reason === 'refusal') throw new ReadingError('the model declined to read this evidence');
    if (message.stop_reason === 'max_tokens') throw new ReadingError('the model’s answer was cut short');
    const text = message.content.flatMap(b => b.type === 'text' ? [b.text] : []).join('');
    try { return { value: JSON.parse(text), tokensIn: message.usage.input_tokens, tokensOut: message.usage.output_tokens }; }
    catch { throw new ReadingError('the model’s answer could not be read'); }
  } };
}
