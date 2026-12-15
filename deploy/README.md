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
- **Arena de IA**: `/api/ai/` continua bloqueada no site (exceto o aviso em `status`).
- **Debate**: `/debate` abre a mesa direto; só `/api/debate/` vai ao serviço dedicado em loopback. O item `Colônia Zero · produção · Debate` no cofre pessoal (Infra/IA e APIs) libera a IA por 12 h. Até 48 chamadas/sessão, 96/dia UTC no serviço, 18/min e 2 simultâneas. Erros de geração também consomem cota. A reinicialização do serviço encerra as mesas e sessões, não a cota diária.
- **Backend separado do site**: após revisão rode `pnpm exec vite build --config vite.debate.config.ts`. Instale `dist-debate/debateHost.mjs` em `/usr/local/lib/colonia-debate/debateHost.mjs` (guarde o anterior), `colonia-debate.service` em `/etc/systemd/system/` e o vhost em `/etc/nginx/sites-available/colonia-zero`. O arquivo `/etc/colonia-debate.env` (root, 0600, nunca no repo) recebe só `NINEROUTER_HOSTINGER_BASE_URL`, `NINEROUTER_HOSTINGER_API_KEY` e `DEBATE_DIGEST` (SHA-256 hexadecimal do código aleatório de alta entropia). `systemctl daemon-reload && systemctl enable --now colonia-debate`; nas atualizações reinicie só essa unidade. `nginx -t && systemctl reload nginx`. Para desligar a IA basta parar a unidade. Nenhuma ponte ao PC.
- DNS: `A colonia → 2.25.195.242` na zona `symbiose.si` da Cloudflare, só DNS.
  TLS: certbot `dns-cloudflare`, renova sozinho.

Arquivos: `publicar-no-servidor.sh` (vai para `/opt/colonia-zero/publicar.sh`),
`nginx-colonia.symbiose.si.conf`, `colonia-publicar.service`, `colonia-publicar.timer`.
