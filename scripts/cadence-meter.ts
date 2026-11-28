type ObjectRecord = Record<string, unknown>;

export function record(value: unknown): ObjectRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as ObjectRecord
    : undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 2_000_000
    ? value
    : undefined;
}

export function readUsage(value: unknown) {
  const usage = record(record(value)?.usage);
  if (!usage) return;
  const input = count(usage.prompt_tokens);
  const output = count(usage.completion_tokens);
  const inputHit = count(usage.prompt_cache_hit_tokens ?? record(usage.prompt_tokens_details)?.cached_tokens) ?? 0;
  if (input === undefined || output === undefined || inputHit > input) return;
  return { inputMiss: input - inputHit, inputHit, output };
}

// Yuan per million tokens also represents micro-yuan per token. Rates are
// stored at settlement so a subsequent price change cannot rewrite history.
export function flashRates(start: Date) {
  const beijing = new Date(start.getTime() + 8 * 60 * 60 * 1000);
  const day = beijing.getUTCDay();
  const hour = beijing.getUTCHours();
  const peak = day > 0 && day < 6 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18));
  return peak ? { hit: 0.04, miss: 2, output: 8 } : { hit: 0.02, miss: 1, output: 4 };
}

export function allowedTextRequest(input: ObjectRecord): boolean {
  return Array.isArray(input.messages) && input.messages.every((value) => {
    const message = record(value);
    const content = message?.content;
    return message && (
      content == null || typeof content === 'string' ||
      (Array.isArray(content) && content.every((part) => {
        const text = record(part);
        return text?.type === 'text' && typeof text.text === 'string';
      }))
    );
  }) && (input.tools === undefined || (
    Array.isArray(input.tools) && input.tools.every((tool) => record(tool)?.type === 'function')
  ));
}

// Bound the text-only prompt conservatively using its UTF-8 bytes, plus
// framing room per message and tool. Reserve at the peak uncached rate.
export function reserveMicros(request: ObjectRecord, maxOutput: number): number {
  const messages = request.messages as unknown[];
  const tools = Array.isArray(request.tools) ? request.tools : [];
  const bytes = Buffer.byteLength(JSON.stringify([messages, tools]));
  return 2 * (bytes + 256 + 16 * (messages.length + tools.length)) + 8 * maxOutput;
}

/** Read usage while forwarding the same stream chunks to Pi. */
export function usageReader(streaming: boolean) {
  const decoder = new TextDecoder();
  let pending = '';
  let usage: ReturnType<typeof readUsage>;

  function parse(json: string) {
    try {
      usage = readUsage(JSON.parse(json)) ?? usage;
    } catch {
      // The forwarding path reports transport errors to Pi independently.
    }
  }

  function readLines() {
    let newline: number;
    while ((newline = pending.indexOf('\n')) !== -1) {
      const line = pending.slice(0, newline).trim();
      pending = pending.slice(newline + 1);
      if (line.startsWith('data:') && line !== 'data: [DONE]') parse(line.slice(5));
    }
  }

  return {
    push(chunk: Uint8Array) {
      pending += decoder.decode(chunk, { stream: true });
      if (streaming) readLines();
      if (pending.length > 2_000_000) pending = '';
    },
    finish() {
      pending += decoder.decode();
      if (streaming) {
        pending += '\n';
        readLines();
      } else parse(pending);
      return usage;
    },
  };
}
