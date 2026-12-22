import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

/**
 * Cliente mínimo do Agent Client Protocol (JSON-RPC por linha, via stdio).
 * Cobre só o que a simulação precisa: abrir sessão, escolher modelo e mandar um prompt de texto.
 */

export interface AcpModel {
  modelId: string;
  name: string;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  cleanup: () => void;
}

interface RpcMessage {
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code?: number; message?: string };
}

export interface AcpLaunch {
  command: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
}

export class AcpProcess {
  public models: AcpModel[] = [];
  public lastError = '';

  private child: ChildProcessWithoutNullStreams | null = null;
  private starting: Promise<void> | null = null;
  private buffer = '';
  private stderrTail = '';
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private textBySession = new Map<string, string>();

  constructor(private readonly launch: AcpLaunch) {}

  public get alive(): boolean {
    return this.child !== null;
  }

  public start(): Promise<void> {
    if (this.child && this.starting) return this.starting;
    this.starting = this.spawnAndInit().catch((err: unknown) => {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.stop();
      throw err;
    });
    return this.starting;
  }

  public stop(): void {
    const child = this.child;
    this.child = null;
    this.starting = null;
    this.textBySession.clear();
    this.failAll(new Error('sessão ACP encerrada'));
    if (child && !child.killed) child.kill('SIGTERM');
  }

  /** Abre uma sessão e, se pedido, fixa o modelo dela. */
  public async newSession(modelId?: string): Promise<string> {
    await this.start();
    const result = (await this.request('session/new', { cwd: this.launch.cwd, mcpServers: [] }, 30_000)) as {
      sessionId?: string;
      models?: { availableModels?: Array<{ modelId?: string; name?: string }> };
    };
    const sessionId = result.sessionId;
    if (!sessionId) throw new Error('ACP não devolveu sessionId');
    const available = result.models?.availableModels;
    if (Array.isArray(available) && available.length > 0) {
      this.models = available
        .filter((m): m is { modelId: string; name?: string } => typeof m.modelId === 'string')
        .map((m) => ({ modelId: m.modelId, name: m.name || m.modelId }));
    }
    if (modelId) {
      await this.request('session/set_model', { sessionId, modelId }, 15_000);
    }
    return sessionId;
  }

  /** Manda um prompt de texto e devolve a resposta completa do agente. */
  public async prompt(sessionId: string, text: string, timeoutMs: number, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) throw new Error('chamada ACP cancelada');
    await this.start();
    if (signal?.aborted) throw new Error('chamada ACP cancelada');
    this.textBySession.set(sessionId, '');
    try {
      await this.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] }, timeoutMs, signal);
    } catch (err) {
      this.textBySession.delete(sessionId);
      this.notify('session/cancel', { sessionId });
      throw err;
    }
    const answer = this.textBySession.get(sessionId) ?? '';
    this.textBySession.delete(sessionId);
    return answer;
  }

  private async spawnAndInit(): Promise<void> {
    const child = spawn(this.launch.command, this.launch.args, {
      cwd: this.launch.cwd,
      env: this.launch.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    this.buffer = '';
    this.stderrTail = '';

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.onStdout(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-600);
    });
    child.on('error', (err) => this.onExit(child, `não foi possível iniciar: ${err.message}`));
    child.on('exit', (code) => {
      const detail = this.stderrTail.trim().split('\n').pop() || '';
      this.onExit(child, `processo ACP saiu (código ${code ?? '?'})${detail ? `: ${detail}` : ''}`);
    });
    // Um pipe fechado no meio de uma escrita não pode derrubar o servidor de desenvolvimento
    child.stdin.on('error', () => undefined);

    await this.request(
      'initialize',
      {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'colonia-zero', version: '0.2.0' },
      },
      30_000,
    );
    this.lastError = '';
  }

  private onExit(child: ChildProcessWithoutNullStreams, reason: string): void {
    if (this.child !== child) return;
    this.lastError = reason;
    this.child = null;
    this.starting = null;
    this.textBySession.clear();
    this.failAll(new Error(reason));
  }

  private failAll(err: Error): void {
    for (const [, p] of this.pending) {
      p.cleanup();
      p.reject(err);
    }
    this.pending.clear();
  }

  private write(message: RpcMessage): void {
    const child = this.child;
    if (!child || !child.stdin.writable) throw new Error('processo ACP não está rodando');
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }

  private notify(method: string, params: Record<string, unknown>): void {
    try {
      this.write({ method, params });
    } catch {
      // processo já saiu: não há o que cancelar
    }
  }

  private request(
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error(`chamada ACP cancelada (${method})`));
        return;
      }
      const id = this.nextId++;
      const onAbort = () => {
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        p.cleanup();
        reject(new Error(`chamada ACP cancelada (${method})`));
      };
      const timer = setTimeout(() => {
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        p.cleanup();
        reject(new Error(`ACP sem resposta em ${Math.round(timeoutMs / 1000)}s (${method})`));
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, { resolve, reject, timer, cleanup });
      try {
        this.write({ id, method, params });
      } catch (err) {
        cleanup();
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    let idx = this.buffer.indexOf('\n');
    while (idx >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (line) this.onLine(line);
      idx = this.buffer.indexOf('\n');
    }
  }

  private onLine(line: string): void {
    let msg: RpcMessage;
    try {
      msg = JSON.parse(line) as RpcMessage;
    } catch {
      return;
    }

    // Resposta a um pedido nosso
    if (msg.method === undefined && typeof msg.id === 'number') {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      p.cleanup();
      if (msg.error) p.reject(new Error(msg.error.message || `erro ACP ${msg.error.code ?? ''}`));
      else p.resolve(msg.result);
      return;
    }

    if (msg.method === 'session/update') {
      const sessionId = msg.params?.sessionId;
      const update = msg.params?.update as { sessionUpdate?: string; content?: { text?: string } } | undefined;
      if (typeof sessionId === 'string' && update?.sessionUpdate === 'agent_message_chunk') {
        const text = update.content?.text;
        if (typeof text === 'string' && this.textBySession.has(sessionId)) {
          this.textBySession.set(sessionId, (this.textBySession.get(sessionId) ?? '') + text);
        }
      }
      return;
    }

    // Pedido do agente para o cliente: a simulação não concede nada
    if (msg.method && msg.id !== undefined) {
      try {
        if (msg.method === 'session/request_permission') {
          this.write({ id: msg.id, result: { outcome: { outcome: 'cancelled' } } });
        } else {
          this.write({ id: msg.id, error: { code: -32601, message: 'não suportado pelo Colônia Zero' } });
        }
      } catch {
        // processo já saiu
      }
    }
  }
}
