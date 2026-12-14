#!/usr/bin/env bash
# Instala o Colônia Zero como app de PC (Omarchy/Hyprland e qualquer Linux com Electron).
#
#   desktop/instalar-linux.sh            build + testes + instala no atalho "Colônia Zero"
#   desktop/instalar-linux.sh --sem-testes
#   desktop/instalar-linux.sh --voltar   volta para a versão anterior guardada
#
# O app fica em ~/.local/share/colonia-zero/app (a versão anterior em app.anterior), o comando
# em ~/.local/bin/colonia-zero e o atalho em ~/.local/share/applications/colonia-zero.desktop.
# Configurações, histórico de runs e cenários salvos ficam em ~/.config/colonia-zero e
# sobrevivem a reinstalações.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
BASE="$DATA/colonia-zero"
APP="$BASE/app"
ANTERIOR="$BASE/app.anterior"
BIN="$HOME/.local/bin/colonia-zero"
DESKTOP_FILE="$DATA/applications/colonia-zero.desktop"
ICON_DIR="$DATA/icons/hicolor/512x512/apps"

voltar() {
  [[ -d "$ANTERIOR" ]] || { echo "Não há versão anterior guardada em $ANTERIOR" >&2; exit 1; }
  rm -rf "$BASE/app.troca"
  mv -T "$APP" "$BASE/app.troca"
  mv -T "$ANTERIOR" "$APP"
  mv -T "$BASE/app.troca" "$ANTERIOR"
  echo "Voltou para: $(cat "$APP/versao.txt" 2>/dev/null || echo '?')"
  echo "(A versão que estava ativa ficou em $ANTERIOR; rode --voltar de novo para desfazer.)"
}

if [[ "${1:-}" == "--voltar" ]]; then
  voltar
  exit 0
fi

ELECTRON=""
for cand in electron43 electron42 electron41 electron40 electron39 electron; do
  if [[ -x "/usr/bin/$cand" ]]; then ELECTRON="/usr/bin/$cand"; break; fi
  if command -v "$cand" >/dev/null 2>&1; then ELECTRON="$(command -v "$cand")"; break; fi
done
if [[ -z "$ELECTRON" ]]; then
  echo "Electron não encontrado. No Omarchy/Arch: sudo pacman -S electron43" >&2
  exit 1
fi

cd "$REPO"
if [[ ! -d node_modules ]]; then
  pnpm install --frozen-lockfile
fi

if [[ "${1:-}" != "--sem-testes" ]]; then
  ./node_modules/.bin/vitest run
fi
./node_modules/.bin/tsc -b
./node_modules/.bin/vite build
./node_modules/.bin/vite build --config vite.desktop.config.ts

# tsc -b reescreve tsconfig.tsbuildinfo no build: ele não conta como mudança local
git -C "$REPO" checkout -q -- tsconfig.tsbuildinfo 2>/dev/null || true
versao="$(git -C "$REPO" describe --always --dirty 2>/dev/null || echo local)"
NOVO="$(mktemp -d "$BASE.novo.XXXXXX" 2>/dev/null || { mkdir -p "$BASE"; mktemp -d "$BASE/novo.XXXXXX"; })"
mkdir -p "$NOVO/server"
cp -a dist "$NOVO/dist"
cp dist-desktop/server.mjs "$NOVO/server.mjs"
cp desktop/main.mjs desktop/preload.cjs desktop/icon.png "$NOVO/"
cp server/agy-acp-conta.py "$NOVO/server/"
cat > "$NOVO/package.json" <<JSON
{ "name": "colonia-zero", "productName": "Colônia Zero", "version": "$(node -p "require('./package.json').version")", "type": "module", "main": "main.mjs" }
JSON
printf '%s %s\n' "$versao" "$(date '+%Y-%m-%d %H:%M')" > "$NOVO/versao.txt"

mkdir -p "$BASE"
if [[ -d "$APP" ]]; then
  rm -rf "$ANTERIOR"
  mv -T "$APP" "$ANTERIOR"
fi
mv -T "$NOVO" "$APP"

mkdir -p "$(dirname "$BIN")" "$(dirname "$DESKTOP_FILE")" "$ICON_DIR"
cp desktop/icon.png "$ICON_DIR/colonia-zero.png"

# Atalho e comando antigos (de outra instalação) ficam guardados uma vez, para voltar se precisar
for f in "$BIN" "$DESKTOP_FILE"; do
  if [[ -f "$f" && ! -f "$BASE/atalho-original/$(basename "$f")" ]] && ! grep -q "instalar-linux.sh" "$f" 2>/dev/null; then
    mkdir -p "$BASE/atalho-original"
    cp -p "$f" "$BASE/atalho-original/"
  fi
done

cat > "$BIN" <<SH
#!/usr/bin/env bash
# Abre o Colônia Zero (app de PC). Gerado por desktop/instalar-linux.sh.
APP="$APP"
ELECTRON="$ELECTRON"
LOG="\${XDG_STATE_HOME:-\$HOME/.local/state}/colonia-zero/app.log"
mkdir -p "\$(dirname "\$LOG")"
# As chaves do 9Router vêm do ambiente da sessão (environment.d); fora dela, carrega daqui
if [[ -z "\${NINEROUTER_HOSTINGER_BASE_URL:-}" && -d "\$HOME/.config/environment.d" ]]; then
  set -a
  for f in "\$HOME"/.config/environment.d/*.conf; do [[ -r "\$f" ]] && . "\$f"; done
  set +a
fi
flags=()
if [[ -n "\${WAYLAND_DISPLAY:-}" ]]; then
  flags+=(--ozone-platform=wayland --enable-wayland-ime)
fi
# Sem a sessão gráfica (raro): avisa no log em vez de falhar calado
if [[ -z "\${WAYLAND_DISPLAY:-}" && -z "\${DISPLAY:-}" ]]; then
  echo "colonia-zero: sem DISPLAY nem WAYLAND_DISPLAY" >>"\$LOG"
fi
if [[ "\${1:-}" == "--log" ]]; then
  shift
  exec "\$ELECTRON" "\${flags[@]}" "\$APP" "\$@"
fi
{ echo; echo "--- \$(date '+%F %T') \$(cat "\$APP/versao.txt" 2>/dev/null)"; } >>"\$LOG"
exec "\$ELECTRON" "\${flags[@]}" "\$APP" "\$@" >>"\$LOG" 2>&1
SH
chmod +x "$BIN"

cat > "$DESKTOP_FILE" <<DESK
[Desktop Entry]
Type=Application
Name=Colônia Zero
GenericName=Simulador de sociedades
Comment=Simulações de cooperação, economia, domínio, debate e política com bichinhos e IAs
Exec=$BIN
Icon=colonia-zero
Terminal=false
Categories=Game;Simulation;
Keywords=colonia;colônia;zero;simulação;simulacao;jogo;teoria dos jogos;ia;
StartupNotify=true
StartupWMClass=colonia-zero
DESK

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q "$DATA/applications" || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t "$DATA/icons/hicolor" 2>/dev/null || true

# A versão que o atalho abre continua aberta até o usuário fechar; a próxima abertura já é a nova
echo "Instalado: $(cat "$APP/versao.txt")"
echo "Atalho: $DESKTOP_FILE"
echo "Voltar à versão anterior: $REPO/desktop/instalar-linux.sh --voltar"
