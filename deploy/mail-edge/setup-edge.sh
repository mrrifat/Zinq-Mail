#!/usr/bin/env bash
# Run as root on a fresh Debian mail edge server.
#   MAIN_PUBLIC_IP=<main server IP> MAIN_WG_PUBKEY=<key> bash setup-edge.sh
# First run without MAIN_WG_PUBKEY just prints this server's WireGuard key.
set -euo pipefail
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq wireguard haproxy nftables >/dev/null
# Debian images ship exim4 on localhost:25, which blocks HAProxy from binding.
systemctl disable --now exim4 2>/dev/null || true

umask 077
mkdir -p /etc/wireguard
[ -f /etc/wireguard/edge.key ] || wg genkey > /etc/wireguard/edge.key
wg pubkey < /etc/wireguard/edge.key > /etc/wireguard/edge.pub
echo "EDGE_WG_PUBKEY=$(cat /etc/wireguard/edge.pub)"
[ -n "${MAIN_WG_PUBKEY:-}" ] || { echo "Set MAIN_WG_PUBKEY and MAIN_PUBLIC_IP and run again."; exit 0; }

cat > /etc/wireguard/wg0.conf <<CONF
[Interface]
Address = 10.66.0.1/30
ListenPort = 51820
PrivateKey = $(cat /etc/wireguard/edge.key)

[Peer]
PublicKey = ${MAIN_WG_PUBKEY}
AllowedIPs = 10.66.0.2/32
Endpoint = ${MAIN_PUBLIC_IP}:51820
PersistentKeepalive = 25
CONF
systemctl enable --now wg-quick@wg0

install -m 644 "$(dirname "$0")/haproxy.cfg" /etc/haproxy/haproxy.cfg
haproxy -c -f /etc/haproxy/haproxy.cfg
systemctl enable haproxy && systemctl restart haproxy

# Firewall: mail ports open, WireGuard only from main, SSH stays open
# (Webdock console is the fallback; restrict SSH to your IP later).
cat > /etc/nftables.conf <<CONF
#!/usr/sbin/nft -f
flush ruleset
table inet filter {
  chain input {
    type filter hook input priority 0; policy drop;
    iif lo accept
    ct state established,related accept
    meta l4proto { icmp, ipv6-icmp } accept
    tcp dport 22 accept
    tcp dport { 25, 443, 465, 587, 143, 993 } accept
    ip saddr ${MAIN_PUBLIC_IP} udp dport 51820 accept
  }
  chain forward { type filter hook forward priority 0; policy drop; }
  chain output { type filter hook output priority 0; policy accept; }
}
CONF
systemctl enable --now nftables && nft -f /etc/nftables.conf
echo "Edge ready. Test: nc -vz 10.66.0.2 10025 ; journalctl -u haproxy"
