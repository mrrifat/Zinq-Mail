#!/usr/bin/env bash
# Run as root on the MAIN server. Adds the WireGuard tunnel to the mail edge.
#   EDGE_PUBLIC_IP=<edge IP> EDGE_WG_PUBKEY=<key> bash setup-main-wg.sh
# First run without EDGE_WG_PUBKEY just prints this server's key.
# Changes nothing else: mail keeps working on the normal ports.
set -euo pipefail
command -v wg >/dev/null || { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq wireguard >/dev/null; }
umask 077
mkdir -p /etc/wireguard
[ -f /etc/wireguard/main.key ] || wg genkey > /etc/wireguard/main.key
wg pubkey < /etc/wireguard/main.key > /etc/wireguard/main.pub
echo "MAIN_WG_PUBKEY=$(cat /etc/wireguard/main.pub)"
[ -n "${EDGE_WG_PUBKEY:-}" ] || { echo "Set EDGE_WG_PUBKEY and EDGE_PUBLIC_IP and run again."; exit 0; }

cat > /etc/wireguard/wg0.conf <<CONF
[Interface]
Address = 10.66.0.2/30
ListenPort = 51820
PrivateKey = $(cat /etc/wireguard/main.key)

[Peer]
PublicKey = ${EDGE_WG_PUBKEY}
AllowedIPs = 10.66.0.1/32
Endpoint = ${EDGE_PUBLIC_IP}:51820
PersistentKeepalive = 25
CONF
# Docker publishes ports on 10.66.0.2, so the tunnel must be up before Docker.
mkdir -p /etc/systemd/system/docker.service.d
printf '[Unit]\nAfter=wg-quick@wg0.service\nWants=wg-quick@wg0.service\n' > /etc/systemd/system/docker.service.d/wg.conf
systemctl daemon-reload
systemctl enable --now wg-quick@wg0
ping -c 2 -W 2 10.66.0.1 && echo "Tunnel up."
