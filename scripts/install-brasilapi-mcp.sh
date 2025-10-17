#!/usr/bin/env bash
set -euo pipefail

# Installs the BrasilAPI MCP server dependencies on any Linux distribution.
# The script ensures Node.js (>=18) is present, installing it through NVM when
# necessary, and runs npm install for the server project.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVER_DIR="$REPO_ROOT/servers/brasilapi"

REQUIRED_NODE_MAJOR=18

if [[ ! -d "$SERVER_DIR" ]]; then
  echo "[erro] Não foi possível localizar o diretório do servidor em $SERVER_DIR" >&2
  echo "       Execute este script a partir do repositório mcpapi clonado." >&2
  exit 1
fi

ensure_nvm_loaded() {
  if [[ -n "${NVM_DIR:-}" && -s "$NVM_DIR/nvm.sh" ]]; then
    # shellcheck disable=SC1090
    source "$NVM_DIR/nvm.sh"
    return 0
  fi

  if [[ -s "$HOME/.nvm/nvm.sh" ]]; then
    # shellcheck disable=SC1090
    source "$HOME/.nvm/nvm.sh"
    return 0
  fi

  return 1
}

install_nvm() {
  echo "[info] Instalando NVM (Node Version Manager)..."
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
  elif command -v wget >/dev/null 2>&1; then
    wget -qO- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
  else
    echo "[erro] Nem curl nem wget estão disponíveis para baixar o NVM." >&2
    exit 1
  fi

  if ! ensure_nvm_loaded; then
    echo "[erro] Não foi possível carregar o NVM após a instalação." >&2
    exit 1
  fi
}

ensure_node() {
  local current_version
  if command -v node >/dev/null 2>&1; then
    current_version="$(node -v)"
    local major="${current_version#v}"
    major="${major%%.*}"
    if (( major >= REQUIRED_NODE_MAJOR )); then
      echo "[info] Node.js ${current_version} já está instalado."
      return 0
    else
      echo "[info] Versão do Node.js encontrada (${current_version}) é inferior à requerida." >&2
    fi
  else
    echo "[info] Node.js não encontrado no PATH." >&2
  fi

  if ! ensure_nvm_loaded; then
    install_nvm
  fi

  echo "[info] Instalando Node.js LTS via NVM..."
  nvm install --lts
  nvm use --lts
}

main() {
  ensure_node

  echo "[info] Instalando dependências do servidor BrasilAPI MCP..."
  (cd "$SERVER_DIR" && npm install)

  echo "[sucesso] Instalação concluída. Para iniciar o servidor, execute:"
  echo "           npm start --prefix servers/brasilapi"
}

main "$@"
