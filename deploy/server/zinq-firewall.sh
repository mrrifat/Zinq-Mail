#!/bin/bash
# Zinq main server lock-down (installed as /usr/local/sbin/zinq-firewall.sh,
# run by zinq-firewall.service after Docker).
# Docker-published ports skip ufw, so the rules live in DOCKER-USER.
# - Web (80/443) from the internet: only Cloudflare.
# - Mail ports (25/143/465/587/993) from the internet: closed. Mail arrives via
#   the edge relay over WireGuard (wg0), which these rules do not touch.
# Undo: iptables -F DOCKER-USER; ip6tables -F DOCKER-USER
set -e
IF=eth0
CF4="173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22"
CF6="2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32"
apply() { # $1=iptables|ip6tables  $2=cf ranges
  local T=$1 R=$2
  $T -N DOCKER-USER 2>/dev/null || true
  $T -F DOCKER-USER
  $T -A DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
  for p in 80 443; do
    for n in $R; do $T -A DOCKER-USER -i $IF -s $n -p tcp -m conntrack --ctorigdstport $p -j RETURN; done
    $T -A DOCKER-USER -i $IF -p tcp -m conntrack --ctstate NEW --ctorigdstport $p -j DROP
  done
  for p in 25 143 465 587 993; do
    $T -A DOCKER-USER -i $IF -p tcp -m conntrack --ctstate NEW --ctorigdstport $p -j DROP
  done
  $T -A DOCKER-USER -j RETURN
}
apply iptables "$CF4"
apply ip6tables "$CF6"
echo "zinq-firewall applied"
