#!/usr/bin/env bash
# Publica https://colonia.symbiose.si a partir da main do GitHub, dentro da Hostinger (sennin-kvm).
# Roda pelo timer colonia-publicar (a cada 3 min, só quando a main mudou) ou na mão:
#   systemctl start colonia-publicar        (COLONIA_FORCAR=1 publica mesmo sem commit novo)
# O build roda como o usuário sem privilégio `colonia`; só a troca da pasta servida é root.
set -euo pipefail

REPO=https://github.com/LucasOl1337/colonia-zero.git
RAMO=main
TRABALHO=/opt/colonia-zero/fonte
SERVIDO=/var/www/colonia-zero/current
FEITO=/opt/colonia-zero/publicado.sha

exec 9>/opt/colonia-zero/publicar.lock
flock -w 60 9
cd /opt/colonia-zero

como() { runuser -u colonia -- env HOME=/opt/colonia-zero "$@"; }

if [[ -d "$TRABALHO/.git" ]]; then
  como git -C "$TRABALHO" fetch -q origin "$RAMO"
else
  como git clone -q --branch "$RAMO" "$REPO" "$TRABALHO"
fi
versao="$(como git -C "$TRABALHO" rev-parse "origin/$RAMO")"
if [[ "${COLONIA_FORCAR:-0}" != 1 && -s "$FEITO" && "$(< "$FEITO")" == "$versao" && -s "$SERVIDO/index.html" ]]; then
  exit 0
fi

cd "$TRABALHO"
como git checkout -q -f -B "$RAMO" "$versao"
como git reset -q --hard "$versao"
como git clean -qfdx -e node_modules
echo "Publicando $RAMO em ${versao:0:7}"
como pnpm install --frozen-lockfile --reporter=silent
como pnpm test
como pnpm build

# Nenhum segredo pode ir pro site público.
if grep -rqiE 'sk-[a-z0-9]{16,}|NINEROUTER_[A-Z_]*KEY|Bearer [A-Za-z0-9]{16,}' dist; then
  echo "Build parece conter segredo; mantendo a versão no ar." >&2
  exit 1
fi

NOVO="$(mktemp -d /var/www/colonia-zero/novo.XXXXXX)"
cp -a dist/. "$NOVO/"
chown -R root:www-data "$NOVO"
find "$NOVO" -type d -exec chmod 755 {} +
find "$NOVO" -type f -exec chmod 644 {} +
if [[ -d "$SERVIDO" ]]; then
  rm -rf /var/www/colonia-zero/anterior
  mv -T "$SERVIDO" /var/www/colonia-zero/anterior
fi
mv -T "$NOVO" "$SERVIDO"
printf '%s\n' "$versao" > "$SERVIDO/versao.txt"
chmod 644 "$SERVIDO/versao.txt"
printf '%s\n' "$versao" > "$FEITO"
echo "No ar: ${versao:0:7}"
