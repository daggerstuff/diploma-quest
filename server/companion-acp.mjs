/**
 * Diploma Quest - Goose ACP (Agent Client Protocol) Companion Bridge
 *
 * Provides an asynchronous JSON-RPC 2.0 interface over stdio to `goose acp`.
 * Implements protocol version 1, session lifecycle, streaming chunk aggregation,
 * and graceful fallback.
 *
 * TRUST BOUNDARY: player-controlled prompts are forwarded to a local Goose
 * agent that keeps its own filesystem and tool access. Only enable
 * USE_GOOSE_ACP=1 when Goose is configured as a trusted, least-privilege
 * companion (no production secrets in its environment or reachable files).
 * The child env below is an allowlist so API keys never reach the agent.
 */

import { spawn } from 'node:child_process';
import readline from 'node:readline';

const GOOSE_BIN = process.env.GOOSE_PATH || '/home/chad/.local/bin/goose';
const DEFAULT_TIMEOUT_MS = 25000;

// Env vars Goose legitimately needs; everything else (API keys, tokens,
// DQ_* settings) stays out of the agent's process environment.
const GOOSE_ENV_ALLOWLIST = [
  'PATH', 'HOME', 'SHELL', 'USER', 'LOGNAME', 'HOSTNAME',
  'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'TZ',
  'TMPDIR', 'TEMP', 'TMP', 'TERM', 'COLORTERM',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_RUNTIME_DIR', 'XDG_STATE_HOME'
];

function gooseEnv() {
  const env = {};
  for (const key of GOOSE_ENV_ALLOWLIST) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('XDG_') && env[key] === undefined) env[key] = process.env[key];
  }
  return env;
}

export class GooseAcpClient {
  constructor(options = {}) {
    this.bin = options.bin || GOOSE_BIN;
    this.cwd = options.cwd || process.cwd();
    this.timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  }

  /**
   * Execute a prompt session with Ellie's persona and context.
   * @param {Object} params
   * @param {string} params.prompt User message or question
   * @param {string} params.systemPrompt System instructions for persona
   * @param {string} [params.context] Dynamic student quest context
   * @param {Array} [params.history] Prior conversation turns [{role, content}]
   * @returns {Promise<{ answer: string, toolCalls: Array, usage: Object, stopReason: string }>}
   */
  async prompt({ prompt, systemPrompt, context, history = [] }) {
    return new Promise((resolve, reject) => {
      let proc;
      let timer;
      try {
        proc = spawn(this.bin, ['acp'], {
          cwd: this.cwd,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: gooseEnv()
        });
      } catch (err) {
        return reject(new Error(`Failed to spawn Goose ACP: ${err.message}`));
      }

      const rl = readline.createInterface({ input: proc.stdout });
      let nextId = 1;
      let sessionId = null;
      let agentText = '';
      const toolCalls = [];
      let finalUsage = null;
      let stopReason = 'end_turn';

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        try { proc.kill(); } catch {}
      };

      timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Goose ACP timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);

      const send = (msg) => {
        try {
          proc.stdin.write(JSON.stringify(msg) + '\n');
        } catch (e) {
          cleanup();
          reject(e);
        }
      };

      proc.on('error', (err) => {
        cleanup();
        reject(err);
      });

      // A child that exits mid-handshake closes stdin; without a listener the
      // resulting EPIPE is an uncaught stream error and takes the API down.
      proc.stdin.on('error', (err) => {
        cleanup();
        reject(err);
      });

      proc.on('exit', (code) => {
        if (agentText.trim()) {
          resolve({
            answer: agentText.trim(),
            toolCalls,
            usage: finalUsage,
            stopReason
          });
        } else {
          reject(new Error(`Goose ACP exited with code ${code} before answering`));
        }
      });

      // Prepare prompt content with injected system persona and student context
      const fullInstructions = [
        systemPrompt ? `[SYSTEM INSTRUCTIONS]\n${systemPrompt}` : null,
        context ? `[CURRENT QUEST STATUS]\n${context}` : null,
        history.length ? `[CONVERSATION HISTORY]\n${history.map(h => `${h.role}: ${h.content}`).join('\n')}` : null,
        `[USER REQUEST]\n${prompt}`
      ].filter(Boolean).join('\n\n');

      rl.on('line', (line) => {
        try {
          const data = JSON.parse(line);

          // Handle response to initialize (id: 1)
          if (data.id === 1) {
            if (data.error) {
              cleanup();
              return reject(new Error(`ACP initialize failed: ${JSON.stringify(data.error)}`));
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
          else if (data.id === 2) {
            if (data.error) {
              cleanup();
              return reject(new Error(`ACP session/new failed: ${JSON.stringify(data.error)}`));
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
          // Handle streaming updates
          else if (data.method === 'session/update') {
            const update = data.params?.update;
            if (update?.sessionUpdate === 'agent_message_chunk') {
              agentText += update.content?.text || '';
            } else if (update?.sessionUpdate === 'tool_call' || update?.sessionUpdate === 'tool_call_chunk' || update?.toolCall) {
              toolCalls.push(update);
            }
          }
          // Handle final response to session/prompt (id: 3)
          else if (data.id === 3) {
            cleanup();
            finalUsage = data.result?.usage || null;
            stopReason = data.result?.stopReason || 'end_turn';
            resolve({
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
