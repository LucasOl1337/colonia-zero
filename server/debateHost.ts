import { createServer } from 'node:http';
import { debateApi } from './debate';
import { pickRouter } from './aiChannels';

const digest = process.env.DEBATE_DIGEST || '';
const router = pickRouter('hostinger');
if (!/^[a-f0-9]{64}$/.test(digest) || router?.id !== 'hostinger') throw Error('Configure acesso e 9Router Hostinger.');
const handle = debateApi(
  { origin: 'https://colonia.symbiose.si', digest, quotaFile: '/var/lib/colonia-debate/quota.json' },
  router,
);
createServer({ requestTimeout: 10000 }, (req, res) => {
  void handle(req, res, () => {
    res.writeHead(404).end();
  });
}).listen(47197, '127.0.0.1');
