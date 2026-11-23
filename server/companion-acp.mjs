/**
 * Diploma Quest - Goose ACP (Agent Client Protocol) Companion Bridge
 *
 * Provides an asynchronous JSON-RPC 2.0 interface over stdio to `goose acp`.
 * Implements protocol version 1, session lifecycle, streaming chunk aggregation,
 * and graceful fallback.
 *
 * The bridge is a child of the API process, so it runs Goose with a scrubbed
 * environment and refuses every permission request the agent raises: an
 * ambient check-in must never be able to read the study key, the session
 * secret, or the student's evidence directory on its own initiative.
 */

import { spawn } from 'node:child_process';
import readline from 'node:readline';

const GOOSE_BIN = process.env.GOOSE_PATH || '/home/chad/.local/bin/goose';
const DEFAULT_TIMEOUT_MS = 25000;

// Variables the agent needs to run at all. Everything else in the API's
// environment (STUDY_API_KEY, DQ_SESSION_SECRET, provider tokens, database
// paths) stays behind, so a tool call cannot lift a credential out of the
// child process.
const CHILD_ENV_KEYS = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'SHELL', 'USER', 'TERM'];

export function gooseEnv(source = process.env) {
  const env = {};
  for (const key of CHILD_ENV_KEYS) {
    if (typeof source[key] === 'string') env[key] = source[key];
  }
  for (const [key, value] of Object.entries(source)) {
    // Goose's own configuration and its XDG directory layout are safe to pass through -
    // the agent needs them to find its configuration and providers; anything else that
    // looks like a secret is not.
    if ((key.startsWith('GOOSE_') || key.startsWith('XDG_')) && typeof value === 'string') env[key] = value;
  }
  // Ellie only talks. The bridge refuses every permission request below, but a Goose in
  // `auto` mode runs tools without asking at all, so the mode is pinned here where neither
  // the API environment nor an inherited shell profile can relax it.
  env.GOOSE_MODE = 'chat';
  return env;
}

export class GooseAcpClient {
  constructor(options = {}) {
    this.bin = options.bin || GOOSE_BIN;
    this.cwd = options.cwd || process.cwd();
    this.timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
    this.env = options.env || gooseEnv();
  }

  /**
   * Execute a prompt session with Ellie's persona and context.
   * @param {Object} params
   * @param {string} params.prompt User message or question
   * @param {string} params.systemPrompt System instructions for persona
   * @param {string} [params.context] Dynamic student quest context
   * @param {Array} [params.history] Prior conversation turns [{role, content}]
   * @param {Function} [params.onChunk] Optional callback for each streamed text chunk
   * @returns {Promise<{ answer: string, toolCalls: Array, usage: Object, stopReason: string }>}
   */
  async prompt({ prompt, systemPrompt, context, history = [], onChunk = null }) {
    return new Promise((resolve, reject) => {
      let proc;
      let timer;
      let settled = false;
      let sessionId = null;
      let nextId = 1;
      let agentText = '';
      const toolCalls = [];
      let finalUsage = null;
      let stopReason = 'end_turn';
      let promptAnswered = false;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        try { proc?.kill(); } catch {}
      };

      // Every terminal path goes through here. The first outcome wins, so a
      // late exit after a timeout (or a second error event) cannot reject a
      // promise that already resolved, and cannot double-resolve either.
      const settle = (fn, value) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn(value);
      };
      const fail = (error) => settle(reject, error instanceof Error ? error : new Error(String(error)));

      try {
        proc = spawn(this.bin, ['acp'], {
          cwd: this.cwd,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: this.env
        });
      } catch (err) {
        return fail(new Error(`Failed to spawn Goose ACP: ${err.message}`));
      }

      timer = setTimeout(() => {
        fail(new Error(`Goose ACP timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);

      // A child that dies early closes its pipes. Writing to a closed stdin
      // emits EPIPE asynchronously on the stream, which the try/catch around
      // write() never sees, so each stream gets its own error listener.
      proc.stdin?.on('error', (err) => {
        if (agentText.trim()) return;
        fail(new Error(`Goose ACP stdin failed: ${err.message}`));
      });
      proc.stdout?.on('error', (err) => fail(new Error(`Goose ACP stdout failed: ${err.message}`)));
      proc.stderr?.on('error', (err) => fail(new Error(`Goose ACP stderr failed: ${err.message}`)));
      proc.stderr?.on('data', () => {});

      const rl = readline.createInterface({ input: proc.stdout });

      const send = (msg) => {
        try {
          proc.stdin.write(JSON.stringify(msg) + '\n');
        } catch (e) {
          fail(e);
        }
      };

      proc.on('error', (err) => fail(err));

      // The incomplete-response verdict waits for `close`, which fires only after the stdio
      // streams have drained, so a final response written just before exit still reaches
      // readline first. The `exit` event can fire while stdout is still in flight, and
      // rejecting there would throw away a completed answer. A complete id:3 response
      // settles the promise in the readline handler above; by `close` it is already done.
      proc.on('close', (code, signal) => {
        if (promptAnswered) return;
        if (agentText.trim()) {
          fail(
            new Error(
              `Goose ACP exited before the prompt response completed${signal ? ` (${signal})` : ''}`
            )
          );
          return;
        }
        fail(
          code === 0 || code === null
            ? new Error(`Goose ACP exited without an answer${signal ? ` (${signal})` : ''}`)
            : new Error(`Goose ACP exited with code ${code}`)
        );
      });

      // Prepare prompt content with injected system persona and student context
      const fullInstructions = [
        systemPrompt ? `[SYSTEM INSTRUCTIONS]\n${systemPrompt}` : null,
        context ? `[CURRENT QUEST STATUS]\n${context}` : null,
        history.length ? `[CONVERSATION HISTORY]\n${history.map(h => `${h.role}: ${h.content}`).join('\n')}` : null,
        `[USER REQUEST]\n${prompt}`
      ].filter(Boolean).join('\n\n');

      // The agent asks the client for permission before it touches tools,
      // files or terminals. Ellie only needs to talk, so every request is
      // answered with a reject option when the agent offers one.
      const denyPermission = (id, options) => {
        const rejectOption = (Array.isArray(options) ? options : []).find(
          option => typeof option?.kind === 'string' && option.kind.startsWith('reject')
        );
        send({
          jsonrpc: '2.0',
          id,
          result: rejectOption
            ? { outcome: { outcome: 'selected', optionId: rejectOption.optionId } }
            : { outcome: { outcome: 'cancelled' } }
        });
      };

      const refuseClientMethod = (id, method) => {
        send({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Diploma Quest denies client method ${method}` }
        });
      };

      rl.on('line', (line) => {
        try {
          const data = JSON.parse(line);

          // Handle response to initialize (id: 1)
          if (data.id === 1 && !data.method) {
            if (data.error) {
              return fail(new Error(`ACP initialize failed: ${JSON.stringify(data.error)}`));
            }
            // Send session/new
            nextId = 2;
            send({
              jsonrpc: '2.0',
              id: nextId,
              method: 'session/new',
              params: {
                cwd: this.cwd,
                mcpServers: []
              }
            });
          }
          // Handle response to session/new (id: 2)
          else if (data.id === 2 && !data.method) {
            if (data.error) {
              return fail(new Error(`ACP session/new failed: ${JSON.stringify(data.error)}`));
            }
            sessionId = data.result?.sessionId || data.result?.id;
            nextId = 3;
            send({
              jsonrpc: '2.0',
              id: nextId,
              method: 'session/prompt',
              params: {
                sessionId,
                prompt: [
                  {
                    type: 'text',
                    text: fullInstructions
                  }
                ]
              }
            });
          }
          // The agent asking the client for permission or a filesystem/terminal
          // service. Answer, never grant.
          else if (data.method === 'session/request_permission') {
            denyPermission(data.id, data.params?.options);
          }
          else if (typeof data.method === 'string' && /^(fs|terminal)\//.test(data.method)) {
            refuseClientMethod(data.id, data.method);
          }
          // Handle streaming updates
          else if (data.method === 'session/update') {
            const update = data.params?.update;
            if (update?.sessionUpdate === 'agent_message_chunk') {
              const text = update.content?.text || '';
              agentText += text;
              if (onChunk && text) {
                try { onChunk(text); } catch {}
              }
            } else if (update?.sessionUpdate === 'tool_call' || update?.sessionUpdate === 'tool_call_chunk' || update?.toolCall) {
              toolCalls.push(update);
            }
          }
          // Handle final response to session/prompt (id: 3)
          else if (data.id === 3 && !data.method) {
            if (data.error) {
              return fail(new Error(`Goose ACP prompt failed: ${JSON.stringify(data.error)}`));
            }
            promptAnswered = true;
            finalUsage = data.result?.usage || null;
            stopReason = data.result?.stopReason || 'end_turn';
            settle(resolve, {
              answer: agentText.trim(),
              toolCalls,
              usage: finalUsage,
              stopReason
            });
          }
        } catch {
          // Ignore non-JSON lines on stdout
        }
      });

      // Step 1: Send initialize
      send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: 1,
          capabilities: {}
        }
      });
    });
  }
}

// Standalone CLI tester
if (process.argv[1] && process.argv[1].endsWith('companion-acp.mjs')) {
  const client = new GooseAcpClient();
  const testPrompt = process.argv[2] || 'Give Tay a 1-sentence retro RPG study boost.';
  console.log(`Connecting to Goose ACP with prompt: "${testPrompt}"...`);
  client.prompt({
    prompt: testPrompt,
    systemPrompt: 'You are Ellie, the pixel-elephant study companion in Diploma Quest.',
    context: 'Learner: Tay\nLevel: 1\nStreak: 3 days'
  }).then((res) => {
    console.log('\n--- ACP Response ---');
    console.log(res.answer);
    console.log(`Tools used: ${res.toolCalls.length}, Stop reason: ${res.stopReason}`);
    process.exit(0);
  }).catch((err) => {
    console.error('ACP error:', err.message);
    process.exit(1);
  });
}
