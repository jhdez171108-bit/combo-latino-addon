#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${DOMAIN:-}"
DUCKDNS_TOKEN="${DUCKDNS_TOKEN:-}"
if [ -z "$DOMAIN" ]; then
  echo "Uso: DOMAIN=miaddon.duckdns.org [DUCKDNS_TOKEN=xxx] bash deploy/install.sh"
  exit 1
fi

SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="/opt/combo-addon"

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Instalando Docker"
  curl -fsSL https://get.docker.com | sudo sh
fi

if [ -n "$DUCKDNS_TOKEN" ]; then
  echo "==> Actualizando DuckDNS ($DOMAIN)"
  SUB="${DOMAIN%.duckdns.org}"
  curl -fsS "https://www.duckdns.org/update?domains=${SUB}&token=${DUCKDNS_TOKEN}&ip=" >/dev/null || true
fi

echo "==> Copiando addon a $APP_DIR"
sudo mkdir -p "$APP_DIR"
sudo cp -r "$SRC_DIR/package.json" "$SRC_DIR/src" "$SRC_DIR/assets" "$SRC_DIR/Dockerfile" "$APP_DIR/"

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

echo "==> Abriendo puertos 80/443 en el firewall de la instancia"
if command -v iptables >/dev/null 2>&1; then
  sudo iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport 80 -j ACCEPT
  sudo iptables -C INPUT -p tcp --dport 443 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport 443 -j ACCEPT
  if ! command -v netfilter-persistent >/dev/null 2>&1; then
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent >/dev/null 2>&1 || true
  fi
  command -v netfilter-persistent >/dev/null 2>&1 && sudo netfilter-persistent save >/dev/null 2>&1 || true
fi

echo "==> Comprobando https://$DOMAIN/health"
sleep 3
curl -fsS "https://$DOMAIN/health" || true
echo
echo "Listo. Manifest: https://$DOMAIN/manifest.json"
echo "Actualizar: cd combo-addon && git pull && DOMAIN=$DOMAIN bash deploy/install.sh"