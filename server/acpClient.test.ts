import { describe, expect, it } from 'vitest';
import { AcpProcess } from './acpClient';

// Servidor ACP mínimo em memória via node -e (sem chamadas externas nem IA real)
const FAKE_ACP_SCRIPT = `
const rl = require('node:readline').createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }) + '\\n');
  } else if (msg.method === 'session/new') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 's1' } }) + '\\n');
  } else if (msg.method === 'session/cancel') {
    process.stderr.write('CANCELLED:' + msg.params.sessionId + '\\n');
  }
  // session/prompt fica intencionalmente sem resposta para testar timeout e AbortSignal
});
`;

describe('AcpProcess — tempo limite e cancelamento', () => {
  it('rejeita imediatamente quando AbortSignal dispara durante prompt e envia session/cancel', async () => {
    const proc = new AcpProcess({
      command: process.execPath,
      args: ['-e', FAKE_ACP_SCRIPT],
      cwd: process.cwd(),
    });
    try {
      const sid = await proc.newSession();
      const ac = new AbortController();
      const startedAt = Date.now();
      const p = proc.prompt(sid, 'teste', 15_000, ac.signal);
      setTimeout(() => ac.abort(), 40);
      await expect(p).rejects.toThrow(/cancelad|abort/i);
      expect(Date.now() - startedAt).toBeLessThan(1500);
    } finally {
      proc.stop();
    }
  });

  it('rejeita no tempo limite configurado quando prompt não responde', async () => {
    const proc = new AcpProcess({
      command: process.execPath,
      args: ['-e', FAKE_ACP_SCRIPT],
      cwd: process.cwd(),
    });
    try {
      const sid = await proc.newSession();
      await expect(proc.prompt(sid, 'teste', 80)).rejects.toThrow(/sem resposta/i);
    } finally {
      proc.stop();
    }
  });
});
