#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${DOMAIN:-}"
if [ -z "$DOMAIN" ]; then
  echo "Uso: DOMAIN=miaddon.duckdns.org bash deploy/install.sh"
  exit 1
fi

SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="/opt/combo-addon"

echo "==> Copiando addon a $APP_DIR"
sudo mkdir -p "$APP_DIR"
sudo cp -r "$SRC_DIR/package.json" "$SRC_DIR/src" "$SRC_DIR/assets" "$SRC_DIR/Dockerfile" "$APP_DIR/"

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Instalando Docker"
  curl -fsSL https://get.docker.com | sudo sh
fi

echo "==> Construyendo imagen"
sudo docker build -t combo-addon "$APP_DIR"
sudo docker rm -f combo-addon >/dev/null 2>&1 || true
sudo docker run -d --name combo-addon --restart unless-stopped \
  -p 127.0.0.1:7000:7000 \
  -e PUBLIC_URL="https://$DOMAIN" \
  combo-addon

if ! command -v caddy >/dev/null 2>&1; then
  echo "==> Instalando Caddy (HTTPS automatico)"
  sudo apt-get update -y
  sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y caddy
fi

echo "==> Configurando Caddy para $DOMAIN"
sudo tee /etc/caddy/Caddyfile >/dev/null <<EOF
$DOMAIN {
  reverse_proxy 127.0.0.1:7000
}
EOF
sudo systemctl reload caddy 2>/dev/null || sudo systemctl restart caddy

if command -v iptables >/dev/null 2>&1; then
  sudo iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT
  sudo iptables -C INPUT -p tcp --dport 443 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT
  if command -v netfilter-persistent >/dev/null 2>&1; then sudo netfilter-persistent save >/dev/null 2>&1 || true; fi
fi

echo "==> Comprobando"
sleep 2
curl -fsS "https://$DOMAIN/health" || true
echo
echo "Listo. Instala este manifest: https://$DOMAIN/manifest.json"
