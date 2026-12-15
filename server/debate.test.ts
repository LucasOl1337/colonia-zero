import { describe, expect, it, vi, afterEach } from 'vitest';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { debateApi, prompt, publicSpeech } from './debate';
import { MODELS, validTable } from '../src/engine/debate';
import * as channels from './aiChannels';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const table = {
  topic: 'É melhor estudar pela manhã?',
  speakers: [
    { name: 'Ana', model: MODELS[0].id, style: 'Prático' },
    { name: 'Bia', model: MODELS[1].id, style: 'Analítico' },
  ],
};
const line = { fala: 'O sono influencia mais que o horário.', posicao: 'Priorizar o sono', confianca: 68 };
afterEach(() => vi.restoreAllMocks());
describe('Mesa de argumentação', () => {
  it('não aceita mesas solitárias, lotadas, duplicadas ou canais arbitrários', () => {
    expect(validTable(table)).toBe(true);
    for (const speakers of [
      [table.speakers[0]],
      [...table.speakers, ...table.speakers, table.speakers[0]],
      [table.speakers[0], table.speakers[0]],
      [{ ...table.speakers[0], model: 'agy/outro' }, table.speakers[1]],
    ])
      expect(validTable({ ...table, speakers })).toBe(false);
    expect(validTable({ ...table, topic: 'x'.repeat(301) })).toBe(false);
  });
  it('contextualiza a réplica e a síntese e descarta conteúdo não público', () => {
    const reply = prompt({ ...table, history: [line, line] });
    expect(reply.system).toContain('Réplica');
    expect(reply.system).toContain('Bia');
    expect(reply.user).toContain(line.fala);
    expect(prompt({ ...table, history: Array(4).fill(line) }).system).toContain('Síntese');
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
      expect((await (await request('status')).json()).available).toEqual(MODELS.map((m) => m.id));
      const { roomId } = await (await request('start', table)).json();
      const turn = (index: number) => request('turn', { roomId, index });
      expect((await turn(1)).status).toBe(400);
      const failed = await turn(0);
      expect(failed.status).toBe(503);
      expect(await failed.text()).not.toContain('privado');
      for (let index = 0; index < 6; index++) expect(await (await turn(index)).json()).toEqual(line);
      expect((await turn(6)).status).toBe(400);
      expect(await (await turn(5)).json()).toEqual(line);
      expect(ask).toHaveBeenCalledTimes(7);
      await request('cancel', { roomId });
      expect((await turn(0)).status).toBe(404);
      expect(ask.mock.calls[2][1]).toEqual(table.speakers[1].model);
    } finally {
      server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
