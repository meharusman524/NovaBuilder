import {
  APICallError,
  isStepCount,
  jsonSchema,
  streamText,
  tool,
  toUIMessageStream,
  type ToolSet,
  type TextStreamPart,
} from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAgentStreamRecovery,
  withAgentStreamDeadlines,
  withAgentToolCallRecovery,
  withProviderParameterFallback,
} from './agent-stream';
import { toSafeStreamErrorMessage } from '~/lib/.server/api/errors';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, reasoning: 0, text: 1 },
};

const finish = (controller: ReadableStreamDefaultController<any>, toolCalls = false) => {
  controller.enqueue({
    type: 'finish',
    finishReason: { unified: toolCalls ? 'tool-calls' : 'stop', raw: toolCalls ? 'tool_calls' : 'stop' },
    usage,
  });
  controller.close();
};
const collect = async <TOOLS extends ToolSet>(
  result: { stream: ReadableStream<TextStreamPart<TOOLS>> },
  mapError = toSafeStreamErrorMessage,
) => {
  const chunks = [];

  for await (const chunk of toUIMessageStream({ stream: result.stream, onError: mapError })) {
    chunks.push(chunk);
  }

  return chunks;
};
afterEach(() => vi.useRealTimers());

describe('agent provider recovery', () => {
  it('terminates a silent stream after one retry across idle deadlines (2fde6f8)', async () => {
    vi.useFakeTimers();

    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 10, max: 250 }), async (deadline) => {
        const model = new MockLanguageModelV4({
          doStream: async () => ({
            stream: new ReadableStream({
              start(controller) {
                controller.enqueue({ type: 'stream-start', warnings: [] });
              },
            }),
          }),
        });

        const onRetry = vi.fn();
        const recovery = createAgentStreamRecovery(onRetry);

        const result = await streamText({
          model: withAgentStreamDeadlines(model, { firstMs: deadline, idleMs: deadline, attemptMs: deadline * 3 }),
          prompt: 'Continue.',
          toolChoice: 'required',
          tools: { project_list_paths: { inputSchema: jsonSchema({ type: 'object', properties: {} }) } },
          streamRetries: 0,
          onError: recovery.onError,
        });

        const collected = collect(result, (error) => toSafeStreamErrorMessage(recovery.getError(error)));
        await vi.advanceTimersByTimeAsync(deadline * 2 + 1);

        const chunks = await collected;
        expect(model.doStreamCalls).toHaveLength(2);
        expect(onRetry).toHaveBeenCalledTimes(1);
        expect(chunks.filter((chunk) => chunk.type === 'error')).toEqual([
          expect.objectContaining({ errorText: expect.stringContaining('provider stopped responding') }),
        ]);
      }),
      { examples: [[20]], numRuns: 15 },
    );
  });

  it.each([
    '[[{"name":"project_read_file","parameters":{"path":"src/index.css"}}]]',
    '```json\n[{"name":"project_read_file","parameters":{"path":"src/index.css"}}]\n```',
  ])('recovers complete tool JSON through the real tool validator and execution pipeline: %s', async (text) => {
    const execute = vi.fn(async () => ({ content: 'body { margin: 0; }' }));

    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'json' });
            controller.enqueue({ type: 'text-delta', id: 'json', delta: text });
            controller.enqueue({ type: 'text-end', id: 'json' });
            finish(controller);
          },
        }),
      }),
    });
    const result = await streamText({
      model: withAgentToolCallRecovery(withAgentStreamDeadlines(model), vi.fn()),
      prompt: 'Read the project stylesheet.',
      toolChoice: 'required',
      tools: {
        project_read_file: tool({
          inputSchema: jsonSchema({
            type: 'object',
            properties: { path: { type: 'string' } },
            required: ['path'],
            additionalProperties: false,
          }),
          execute,
        }),
      },
      streamRetries: 0,
    });

    const chunks = await collect(result);
    expect(model.doStreamCalls).toHaveLength(1);
    expect(execute).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledWith(
      { path: 'src/index.css' },
      expect.objectContaining({ toolCallId: expect.any(String) }),
    );
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
    expect(chunks.some((chunk) => chunk.type === 'text-delta')).toBe(false);
  });

  it.each([
    '[{"name":"unavailable_tool","parameters":{}}]',
    'Example only: [{"name":"project_read_file","parameters":{"path":"src/index.css"}}]',
    '[{"name":"project_read_file","parameters":{},"extra":"unexpected"}]',
  ])('does not execute unavailable tools or incidental JSON: %s', async (text) => {
    const execute = vi.fn();

    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'json' });
            controller.enqueue({ type: 'text-delta', id: 'json', delta: text });
            controller.enqueue({ type: 'text-end', id: 'json' });
            finish(controller);
          },
        }),
      }),
    });
    const result = await streamText({
      model: withAgentToolCallRecovery(withAgentStreamDeadlines(model), vi.fn()),
      prompt: 'Read a file.',
      toolChoice: 'required',
      tools: { project_read_file: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute }) },
      streamRetries: 0,
    });

    const chunks = await collect(result);
    expect(execute).not.toHaveBeenCalled();
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(true);
  });

  it.each([
    ['native', 'stop'],
    ['json', 'stop'],
    ['native', 'length'],
  ] as const)(
    'retries a missing required tool call and executes a %s call once after %s',
    async (format, finishReason) => {
      const execute = vi.fn(async () => ({ plan: 'recorded' }));

      let attempts = 0;

      const model = new MockLanguageModelV4({
        doStream: async (params) => ({
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });

              const isFirstAttempt = attempts++ === 0;

              if (isFirstAttempt && finishReason === 'length') {
                controller.enqueue({ type: 'finish', finishReason: { unified: 'length', raw: 'length' }, usage });
                controller.close();
              } else if (isFirstAttempt) {
                controller.enqueue({ type: 'text-start', id: 'invalid' });
                controller.enqueue({ type: 'text-delta', id: 'invalid', delta: '[{"name":"agent_plan"}]' });
                controller.enqueue({ type: 'text-end', id: 'invalid' });
                finish(controller);
              } else if (format === 'native') {
                controller.enqueue({ type: 'tool-call', toolCallId: 'plan', toolName: 'agent_plan', input: '{}' });
                finish(controller, true);
              } else {
                expect(params.prompt[0].content).toContain('NovaBuilder can validate and recover that call.');
                controller.enqueue({ type: 'text-start', id: 'plan-json' });
                controller.enqueue({
                  type: 'text-delta',
                  id: 'plan-json',
                  delta: '{"name":"agent_plan","parameters":{}}',
                });
                controller.enqueue({ type: 'text-end', id: 'plan-json' });
                finish(controller);
              }
            },
          }),
        }),
      });

      const onRetry = vi.fn();
      const recovery = createAgentStreamRecovery(onRetry);

      const result = await streamText({
        model: withAgentToolCallRecovery(withAgentStreamDeadlines(model), () => onRetry('tool-call')),
        prompt: 'Build the page.',
        toolChoice: 'required',
        tools: { agent_plan: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute }) },
        streamRetries: 0,
        onError: recovery.onError,
      });

      const chunks = await collect(result);
      expect(onRetry).toHaveBeenCalledExactlyOnceWith('tool-call');
      expect(model.doStreamCalls).toHaveLength(2);

      if (finishReason === 'length') {
        expect(model.doStreamCalls[1].prompt[0].content).toContain('reached the output limit');
        expect(model.doStreamCalls[1].prompt[0].content).toContain('Make one call with concise arguments');
        expect(model.doStreamCalls[1].toolChoice).toEqual(model.doStreamCalls[0].toolChoice);
      }

      expect(execute).toHaveBeenCalledOnce();
      expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
      expect(chunks).toContainEqual(expect.objectContaining({ type: 'tool-output-available' }));
    },
  );

  it('stops after one unsuccessful tool-call retry and never executes printed JSON', async () => {
    const execute = vi.fn();

    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'invalid' });
            controller.enqueue({ type: 'text-delta', id: 'invalid', delta: '[{"name":"agent_plan"}]' });
            controller.enqueue({ type: 'text-end', id: 'invalid' });
            finish(controller);
          },
        }),
      }),
    });

    const onRetry = vi.fn();
    const recovery = createAgentStreamRecovery(vi.fn());

    const result = await streamText({
      model: withAgentToolCallRecovery(withAgentStreamDeadlines(model), onRetry),
      prompt: 'Build the page.',
      toolChoice: 'required',
      tools: { agent_plan: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute }) },
      streamRetries: 0,
      onError: recovery.onError,
    });

    const chunks = await collect(result);
    expect(onRetry).toHaveBeenCalledOnce();
    expect(model.doStreamCalls).toHaveLength(2);
    expect(execute).not.toHaveBeenCalled();
    expect(chunks).toContainEqual(
      expect.objectContaining({ type: 'error', errorText: expect.stringContaining('required tool call') }),
    );
  });

  it('waits beyond 45 seconds and retries only the stalled step, preserving the recorded plan', async () => {
    vi.useFakeTimers();

    const recordPlan = vi.fn(async () => ({ plan: 'recorded' }));

    let call = 0;

    const model = new MockLanguageModelV4({
      doStream: async () => {
        const attempt = call++;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });

              if (attempt === 0) {
                controller.enqueue({ type: 'tool-call', toolCallId: 'plan', toolName: 'agent_plan', input: '{}' });
                finish(controller, true);
              } else if (attempt === 1) {
                controller.enqueue({ type: 'reasoning-start', id: 'thinking' });
                controller.enqueue({
                  type: 'reasoning-delta',
                  id: 'thinking',
                  delta: 'Now let me install dependencies first.',
                });

                // Reproduce the user's provider silence before command/tool output.
              } else {
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: 'install',
                  toolName: 'project_run_command',
                  input: '{"command":"npm install","purpose":"install"}',
                });
                finish(controller, true);
              }
            },
          }),
        };
      },
    });

    const onRetry = vi.fn();
    const recovery = createAgentStreamRecovery(onRetry);

    const result = await streamText({
      model: withAgentStreamDeadlines(model),
      prompt: 'Build the page.',
      toolChoice: 'required',
      tools: {
        agent_plan: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: recordPlan }),
        project_run_command: {
          inputSchema: jsonSchema({
            type: 'object',
            properties: { command: { type: 'string' }, purpose: { type: 'string' } },
            required: ['command', 'purpose'],
          }),
        },
      },
      streamRetries: 0,
      onError: recovery.onError,
      stopWhen: isStepCount(5),
    });

    const collected = collect(result, (error) => toSafeStreamErrorMessage(recovery.getError(error)));
    await vi.advanceTimersByTimeAsync(45_000);
    expect(model.doStreamCalls).toHaveLength(2);
    expect(onRetry).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(75_001);

    const chunks = await collected;
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(recordPlan).toHaveBeenCalledTimes(1);
    expect(model.doStreamCalls).toHaveLength(3);
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
    expect(chunks).toContainEqual(
      expect.objectContaining({ type: 'tool-input-available', toolName: 'project_run_command', toolCallId: 'install' }),
    );
    expect(model.doStreamCalls[2].prompt).toEqual(model.doStreamCalls[1].prompt);
  });

  it('buffers incomplete failed tool attempts so effects are executed only once', async () => {
    const execute = vi.fn(async () => ({ written: true }));

    let call = 0;

    const model = new MockLanguageModelV4({
      doStream: async () => {
        const fail = call++ === 0;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({
                type: 'tool-call',
                toolCallId: fail ? 'discarded' : 'kept',
                toolName: 'project_write_file',
                input: '{}',
              });

              if (fail) {
                controller.enqueue({ type: 'error', error: new Error('Network connection lost') });
                controller.close();
              } else {
                finish(controller, true);
              }
            },
          }),
        };
      },
    });

    const recovery = createAgentStreamRecovery(vi.fn());

    const result = await streamText({
      model: withAgentStreamDeadlines(model),
      prompt: 'Edit the page.',
      tools: { project_write_file: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute }) },
      streamRetries: 0,
      onError: recovery.onError,
    });

    const chunks = await collect(result);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(chunks).not.toContainEqual(expect.objectContaining({ toolCallId: 'discarded' }));
    expect(chunks).toContainEqual(expect.objectContaining({ type: 'tool-output-available', toolCallId: 'kept' }));
  });

  it('stops after one failed recovery and reports the timeout without a misleading tool error', async () => {
    vi.useFakeTimers();

    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
          },
        }),
      }),
    });

    const onRetry = vi.fn();
    const recovery = createAgentStreamRecovery(onRetry);

    const result = await streamText({
      model: withAgentStreamDeadlines(model, { firstMs: 20, idleMs: 20, attemptMs: 100 }),
      prompt: 'Continue.',
      toolChoice: 'required',
      tools: { project_list_paths: { inputSchema: jsonSchema({ type: 'object', properties: {} }) } },
      streamRetries: 0,
      onError: recovery.onError,
    });

    const collected = collect(result, (error) => toSafeStreamErrorMessage(recovery.getError(error)));
    await vi.advanceTimersByTimeAsync(41);

    const chunks = await collected;
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(model.doStreamCalls).toHaveLength(2);
    expect(chunks).toContainEqual(
      expect.objectContaining({ type: 'error', errorText: expect.stringContaining('provider stopped responding') }),
    );
    expect(JSON.stringify(chunks)).not.toContain('text instead of the required tool call');
  });

  it('respects cancellation and does not retry authentication or rate-limit errors', () => {
    const onRetry = vi.fn();

    for (const error of [
      new DOMException('Network connection cancelled', 'AbortError'),
      Object.assign(new Error('Unauthorized network request'), { statusCode: 401 }),
      Object.assign(new Error('Network rate limit'), { statusCode: 429 }),
    ]) {
      const recovery = createAgentStreamRecovery(onRetry);
      expect(recovery.onError({ error })).toBeUndefined();
    }
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('aborts a silent initial provider request and retries with a fresh signal', async () => {
    vi.useFakeTimers();

    const signals: AbortSignal[] = [];

    const model = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => {
        signals.push(abortSignal!);

        if (signals.length === 1) {
          return await new Promise<never>((_, reject) =>
            abortSignal!.addEventListener('abort', () => reject(abortSignal!.reason), { once: true }),
          );
        }

        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({ type: 'text-start', id: 'ok' });
              controller.enqueue({ type: 'text-delta', id: 'ok', delta: 'Recovered.' });
              controller.enqueue({ type: 'text-end', id: 'ok' });
              finish(controller);
            },
          }),
        };
      },
    });

    const onRetry = vi.fn();
    const recovery = createAgentStreamRecovery(onRetry);

    const result = await streamText({
      model: withAgentStreamDeadlines(model, { firstMs: 20, idleMs: 20, attemptMs: 100 }),
      prompt: 'Continue.',
      streamRetries: 0,
      onError: recovery.onError,
    });

    const collected = collect(result);
    await vi.advanceTimersByTimeAsync(21);

    const chunks = await collected;
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(chunks).toContainEqual(expect.objectContaining({ type: 'text-delta', delta: 'Recovered.' }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not replay an accepted tool call when the transport closes badly after finish', async () => {
    const execute = vi.fn(async () => ({ written: true }));

    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'tool-call', toolCallId: 'write', toolName: 'project_write_file', input: '{}' });
            controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage });
            controller.enqueue({ type: 'error', error: new Error('Network connection failed after completion') });
            controller.close();
          },
        }),
      }),
    });

    const onRetry = vi.fn();
    const recovery = createAgentStreamRecovery(onRetry);

    const result = await streamText({
      model: withAgentStreamDeadlines(model),
      prompt: 'Edit.',
      tools: { project_write_file: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute }) },
      streamRetries: 0,
      onError: recovery.onError,
    });

    const chunks = await collect(result);
    expect(onRetry).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
  });

  it('preserves class prototype getters like provider and supportedUrls when wrapping models', async () => {
    class ClassLanguageModelV4 {
      readonly specificationVersion = 'v4' as const;
      readonly modelId = 'class-model';

      get provider() {
        return 'google.generative-ai';
      }

      get supportedUrls() {
        return Promise.resolve({ 'image/*': [/^https:\/\/example\.com\/.*/] });
      }

      async doGenerate() {
        throw new Error('not used');
      }

      async doStream() {
        return {
          stream: new ReadableStream<any>({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({ type: 'text-start', id: 't1' });
              controller.enqueue({ type: 'text-delta', id: 't1', delta: 'ok' });
              controller.enqueue({ type: 'text-end', id: 't1' });
              finish(controller);
            },
          }),
        };
      }
    }

    const wrapped = withAgentToolCallRecovery(withAgentStreamDeadlines(new ClassLanguageModelV4() as any), vi.fn());

    const result = await streamText({
      model: wrapped,
      prompt: 'Hello.',
      streamRetries: 0,
    });

    const chunks = await collect(result);
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
    expect(chunks).toContainEqual(expect.objectContaining({ type: 'text-delta', delta: 'ok' }));
  });

  it('recovers Markdown code dumps and boltAction tags into file tool calls when recoverAutoTextTools is enabled', async () => {
    const writeExecute = vi.fn(async () => ({ written: true }));
    const deleteExecute = vi.fn(async () => ({ deleted: true }));

    const dumpedReply = [
      'Here are the updated files:',
      '',
      '### src/utils/math.ts',
      '```ts',
      'export function add(a: number, b: number) {',
      '  return a + b;',
      '}',
      '```',
      '',
      'And remove old file:',
      '<boltAction type="delete" filePath="src/old.ts"></boltAction>',
    ].join('\n');

    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'dump' });
            controller.enqueue({ type: 'text-delta', id: 'dump', delta: dumpedReply });
            controller.enqueue({ type: 'text-end', id: 'dump' });
            finish(controller);
          },
        }),
      }),
    });

    const result = await streamText({
      model: withAgentToolCallRecovery(withAgentStreamDeadlines(model), vi.fn(), { recoverAutoTextTools: true }),
      prompt: 'Update math utilities.',
      toolChoice: 'auto',
      tools: {
        project_write_file: tool({
          inputSchema: jsonSchema({
            type: 'object',
            properties: { path: { type: 'string' }, content: { type: 'string' } },
            required: ['path', 'content'],
          }),
          execute: writeExecute,
        }),
        project_delete_path: tool({
          inputSchema: jsonSchema({
            type: 'object',
            properties: { path: { type: 'string' } },
            required: ['path'],
          }),
          execute: deleteExecute,
        }),
      },
      streamRetries: 0,
    });

    const chunks = await collect(result);
    expect(writeExecute).toHaveBeenCalledOnce();
    expect(writeExecute).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'src/utils/math.ts',
        content: expect.stringContaining('export function add'),
      }),
      expect.any(Object),
    );
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
  });

  it('recovers <boltAction type="file"> and <boltAction type="delete"> blocks when emitted in auto mode', async () => {
    const writeExecute = vi.fn(async () => ({ written: true }));
    const deleteExecute = vi.fn(async () => ({ deleted: true }));

    const dumpedReply = [
      '<boltAction type="file" filePath="src/App.tsx">',
      'export function App() { return <h1>Hi</h1>; }',
      '</boltAction>',
      '<boltAction type="delete" filePath="src/legacy.ts"></boltAction>',
    ].join('\n');

    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'dump' });
            controller.enqueue({ type: 'text-delta', id: 'dump', delta: dumpedReply });
            controller.enqueue({ type: 'text-end', id: 'dump' });
            finish(controller);
          },
        }),
      }),
    });

    const result = await streamText({
      model: withAgentToolCallRecovery(withAgentStreamDeadlines(model), vi.fn(), { recoverAutoTextTools: true }),
      prompt: 'Update App and delete legacy file.',
      toolChoice: 'auto',
      tools: {
        project_write_file: tool({
          inputSchema: jsonSchema({
            type: 'object',
            properties: { path: { type: 'string' }, content: { type: 'string' } },
            required: ['path', 'content'],
          }),
          execute: writeExecute,
        }),
        project_delete_path: tool({
          inputSchema: jsonSchema({
            type: 'object',
            properties: { path: { type: 'string' } },
            required: ['path'],
          }),
          execute: deleteExecute,
        }),
      },
      streamRetries: 0,
    });

    await collect(result);
    expect(writeExecute).toHaveBeenCalledWith(expect.objectContaining({ path: 'src/App.tsx' }), expect.any(Object));
    expect(deleteExecute).toHaveBeenCalledWith(expect.objectContaining({ path: 'src/legacy.ts' }), expect.any(Object));
  });

  it('recovers <tool_call> JSON arguments aliases and attribute-reordered boltAction tags into project_write_file', async () => {
    const writeExecute = vi.fn(async () => ({ written: true }));

    const dumpedReply = [
      '<tool_call>{"name":"write_file","arguments":{"path":"src/Widget.tsx","content":"export const Widget = () => null;"}}</tool_call>',
      '<boltAction filePath="src/App.tsx" type="file">export default function App() { return null; }</boltAction>',
    ].join('\n');

    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'dump' });
            controller.enqueue({ type: 'text-delta', id: 'dump', delta: dumpedReply });
            controller.enqueue({ type: 'text-end', id: 'dump' });
            finish(controller);
          },
        }),
      }),
    });

    const result = await streamText({
      model: withAgentToolCallRecovery(withAgentStreamDeadlines(model), vi.fn(), { recoverAutoTextTools: true }),
      prompt: 'Create Widget component.',
      toolChoice: 'auto',
      tools: {
        project_write_file: tool({
          inputSchema: jsonSchema({
            type: 'object',
            properties: { path: { type: 'string' }, content: { type: 'string' } },
            required: ['path', 'content'],
          }),
          execute: writeExecute,
        }),
      },
      streamRetries: 0,
    });

    await collect(result);
    expect(writeExecute).toHaveBeenCalledOnce();
    expect(writeExecute).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'src/Widget.tsx',
        content: 'export const Widget = () => null;',
      }),
      expect.any(Object),
    );
  });

  it('adapts maxOutputTokens, $schema metadata, and tool_choice on HTTP 400 rejections', async () => {
    const execute = vi.fn(async () => ({ written: true }));

    const model = new MockLanguageModelV4({
      doStream: async (params) => {
        if ((params.maxOutputTokens ?? 0) > 4096) {
          throw new APICallError({
            message: 'Bad Request',
            url: 'https://provider.example/v1/chat/completions',
            requestBodyValues: {},
            responseBody: JSON.stringify({ error: { message: 'max_tokens is too large' } }),
            statusCode: 400,
          });
        }

        const firstTool = params.tools?.[0];

        if (firstTool?.type === 'function' && '$schema' in (firstTool.inputSchema as Record<string, unknown>)) {
          throw new APICallError({
            message: 'Invalid tool schema: $schema not supported',
            url: 'https://provider.example/v1/chat/completions',
            requestBodyValues: {},
            statusCode: 400,
          });
        }

        if (params.toolChoice?.type === 'required') {
          throw new APICallError({
            message: 'tool_choice required is not supported by this provider',
            url: 'https://provider.example/v1/chat/completions',
            requestBodyValues: {},
            statusCode: 400,
          });
        }

        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({
                type: 'tool-call',
                toolCallId: 'write-1',
                toolName: 'project_write_file',
                input: JSON.stringify({ path: 'src/App.tsx' }),
              });
              finish(controller, true);
            },
          }),
        };
      },
    });

    const wrapped = withAgentToolCallRecovery(withProviderParameterFallback(model), vi.fn());

    const result = await streamText({
      model: wrapped,
      prompt: 'Create app.',
      maxOutputTokens: 8192,
      toolChoice: 'required',
      tools: {
        project_write_file: tool({
          inputSchema: jsonSchema({
            $schema: 'http://json-schema.org/draft-07/schema#',
            type: 'object',
            properties: { path: { type: 'string' } },
          }),
          execute,
        }),
      },
      streamRetries: 0,
    });

    const chunks = await collect(result);
    expect(model.doStreamCalls).toHaveLength(4);
    expect(model.doStreamCalls[1].maxOutputTokens).toBe(4096);
    expect(model.doStreamCalls[2].tools?.[0]).not.toHaveProperty('inputSchema.$schema');
    expect(model.doStreamCalls[3].toolChoice).toEqual({ type: 'auto' });
    expect(execute).toHaveBeenCalledOnce();
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
  });

  it('drops unsupported tools cleanly on HTTP 400 when tool calling is unsupported', async () => {
    const model = new MockLanguageModelV4({
      doStream: async (params) => {
        if (params.tools && params.tools.length > 0) {
          throw new APICallError({
            message: 'This model does not support tools',
            url: 'https://provider.example/v1/chat/completions',
            requestBodyValues: {},
            statusCode: 400,
          });
        }

        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({ type: 'text-start', id: 'ok' });
              controller.enqueue({ type: 'text-delta', id: 'ok', delta: '<boltArtifact>ok</boltArtifact>' });
              controller.enqueue({ type: 'text-end', id: 'ok' });
              finish(controller);
            },
          }),
        };
      },
    });

    const wrapped = withAgentToolCallRecovery(withProviderParameterFallback(model), vi.fn());

    const result = await streamText({
      model: wrapped,
      prompt: 'Create app.',
      toolChoice: 'auto',
      tools: {
        project_write_file: tool({
          inputSchema: jsonSchema({
            type: 'object',
            properties: { path: { type: 'string' } },
          }),
        }),
      },
      streamRetries: 0,
    });

    const chunks = await collect(result);
    expect(model.doStreamCalls).toHaveLength(2);
    expect(model.doStreamCalls[1].tools).toBeUndefined();
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
    expect(chunks).toContainEqual(
      expect.objectContaining({ type: 'text-delta', delta: '<boltArtifact>ok</boltArtifact>' }),
    );
  });
});
