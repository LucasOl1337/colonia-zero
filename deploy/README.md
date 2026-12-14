# Deploy: https://colonia.symbiose.si

Site estático (o `dist/` do `pnpm build`) servido pelo nginx da Hostinger (`ssh sennin-kvm`).

- **Automático**: o timer `colonia-publicar.timer` confere a `main` do GitHub a cada 3 min.
  Commit novo → `pnpm install`, `pnpm test`, `pnpm build` como o usuário `colonia` e troca
  `/var/www/colonia-zero/current`. Se teste ou build falharem, a versão no ar continua.
- **Na mão**: `ssh sennin-kvm systemctl start colonia-publicar` (publica se a main mudou).
  Republicar o mesmo commit: `ssh sennin-kvm 'rm /opt/colonia-zero/publicado.sha; systemctl start colonia-publicar'`.
  Log: `ssh sennin-kvm journalctl -u colonia-publicar -n 30`.
- **Qual versão está no ar**: `curl -s https://colonia.symbiose.si/versao.txt`.
- **Voltar uma versão**: `mv /var/www/colonia-zero/current /tmp/x && mv /var/www/colonia-zero/anterior /var/www/colonia-zero/current`.
- **Arena de IA**: não há proxy no site público. O nginx responde `/api/ai/status` com
  "só na versão local" e recusa o resto de `/api/` com 403, então nenhuma chave do 9Router
  sai do PC e ninguém gasta cota. Espécies IA no browser usam a heurística local.
  IAs reais: rodar local com `pnpm dev` e as variáveis do 9Router.
- DNS: `A colonia → 2.25.195.242` na zona `symbiose.si` da Cloudflare, só DNS.
  TLS: certbot `dns-cloudflare`, renova sozinho.

Arquivos: `publicar-no-servidor.sh` (vai para `/opt/colonia-zero/publicar.sh`),
`nginx-colonia.symbiose.si.conf`, `colonia-publicar.service`, `colonia-publicar.timer`.
