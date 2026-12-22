import { describe, expect, it, vi, afterEach } from 'vitest';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { debateApi, prompt, publicSpeech } from './debate';
import { MODELS, validTable, neutral, LOCAL_GROK, type Table } from '../src/engine/debate';
import { newGame, record } from './population';
import * as channels from './aiChannels';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const table: Table = {
  ...neutral,
  topic: 'É melhor estudar pela manhã?',
  speakers: [
    { model: MODELS[0].id, trait: 'Neutro' },
    { model: MODELS[1].id, trait: 'Neutro' },
  ],
};
const line = { fala: 'O sono influencia mais que o horário.', posicao: 'Priorizar o sono', confianca: 68 };
afterEach(() => vi.restoreAllMocks());
describe('Mesa de argumentação', () => {
  it('não aceita mesas solitárias, lotadas, fenótipos inválidos ou canais arbitrários', () => {
    expect(validTable(table)).toBe(true);
    for (const speakers of [
      [table.speakers[0]],
      [...table.speakers, ...table.speakers, table.speakers[0]],
      [{ ...table.speakers[0], trait: 'outro' as const }, table.speakers[0]],
      [{ ...table.speakers[0], model: 'agy/outro' }, table.speakers[1]],
    ])
      expect(validTable({ ...table, speakers } as Table)).toBe(false);
    expect(validTable({ ...table, topic: 'x'.repeat(301) })).toBe(false);
  });
  it('contextualiza a réplica e a síntese e descarta conteúdo não público', () => {
    const g = newGame(table);
    record(g, line);
    record(g, line);
    const reply = prompt(g);
    expect(reply.system).toContain('Réplica');
    expect(reply.system).toContain(MODELS[1].label);
    expect(reply.user).toContain(line.fala);
    record(g, line);
    record(g, line);
    expect(prompt(g).system).toContain('Síntese');
    expect(publicSpeech(JSON.stringify({ ...line, reasoning: 'omitido' }))).toEqual(line);
    for (const value of [{ ...line, confianca: 102 }, { ...line, fala: '<think>não publicar</think>' }, {}])
      expect(() => publicSpeech(JSON.stringify(value))).toThrow();
  });
  it('restringe a IA, evita repetição, limita turnos e não inventa falas no erro', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mesa-'));
    const origin = 'https://mesa.test';
    const handle = debateApi(
      { origin, digest: createHash('sha256').update('teste').digest('hex'), quotaFile: join(dir, 'quota') },
      { id: 'hostinger', name: 'Teste', baseUrl: '', apiKey: '' },
    );
    const server = createServer((req, res) => {
      void handle(req, res, () => res.writeHead(404).end());
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw Error();
    const catalog = vi.spyOn(channels, 'fetchRouterModels').mockResolvedValue([...MODELS.map((m) => m.id), 'outro']);
    const ask = vi
      .spyOn(channels, 'askRouter')
      .mockRejectedValueOnce(Error('privado'))
      .mockResolvedValue(JSON.stringify(line));
    let cookie = '';
    const request = (action: string, body?: object) =>
      fetch(`http://127.0.0.1:${address.port}/api/debate/${action}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', origin, cookie },
        body: JSON.stringify(body),
      });
    try {
      expect((await request('start', table)).status).toBe(401);
      expect(catalog).not.toHaveBeenCalled();
      const login = await request('login', { password: 'teste' });
      cookie = login.headers.get('set-cookie')!.split(';')[0];
      expect((await (await request('status')).json()).available).toEqual(
        MODELS.map((m) => m.id).filter((id) => id !== LOCAL_GROK),
      );
      const { roomId } = await (await request('start', table)).json();
      const turn = (index: number) => request('turn', { roomId, index });
      expect((await turn(1)).status).toBe(400);
      const failed = await turn(0);
      expect(failed.status).toBe(503);
      expect(await failed.text()).not.toContain('privado');
      for (let index = 0; index < 6; index++)
        expect((await (await turn(index)).json()).history[index]).toMatchObject(line);
      expect((await turn(6)).status).toBe(400);
      expect((await (await turn(5)).json()).history).toHaveLength(6);
      expect((await (await request('state', { roomId })).json()).calls).toBe(7);
      expect((await request('next', { roomId, round: 1 })).status).toBe(400);
      const other = await (await request('start', table)).json();
      expect(other.game.history).toHaveLength(0);
      const oldCookie = cookie;
      cookie = '';
      expect((await request('state', { roomId })).status).toBe(401);
      cookie = oldCookie;
      expect(ask).toHaveBeenCalledTimes(7);
      await request('cancel', { roomId });
      expect((await turn(0)).status).toBe(404);
      expect(ask.mock.calls[2][1]).toEqual(table.speakers[1].model);
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('retorna 409 ao cancelar um turno em andamento e não marca o modelo como falho', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mesa-cancel-'));
    const origin = 'https://mesa.test';
    const handle = debateApi(
      { origin, digest: createHash('sha256').update('teste').digest('hex'), quotaFile: join(dir, 'quota') },
      { id: 'hostinger', name: 'Teste', baseUrl: '', apiKey: '' },
    );
    const server = createServer((req, res) => {
      void handle(req, res, () => res.writeHead(404).end());
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw Error();
    vi.spyOn(channels, 'fetchRouterModels').mockResolvedValue(MODELS.map((m) => m.id));

    let resolveStarted!: () => void;
    const started = new Promise<void>((r) => {
      resolveStarted = r;
    });
    vi.spyOn(channels, 'askRouter').mockImplementation((_router, _model, opts) => {
      resolveStarted();
      return new Promise<string>((_resolve, reject) => {
        opts.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });

    let cookie = '';
    const request = (action: string, body?: object) =>
      fetch(`http://127.0.0.1:${address.port}/api/debate/${action}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', origin, cookie },
        body: JSON.stringify(body),
      });
    try {
      const login = await request('login', { password: 'teste' });
      cookie = login.headers.get('set-cookie')!.split(';')[0];
      await request('status');
      const { roomId } = await (await request('start', table)).json();

      const turnPromise = request('turn', { roomId, index: 0 });
      await started;
      const cancelResp = await request('cancel', { roomId });
      expect(cancelResp.status).toBe(200);
      const turnResp = await turnPromise;
      expect(turnResp.status).toBe(409);

      const st = await (await request('status')).json();
      expect(st.failed).toEqual([]);
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
