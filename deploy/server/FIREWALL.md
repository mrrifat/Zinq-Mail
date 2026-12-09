# Main server firewall (lock-down, 2026-12-09)

Goal: the main server is reachable only through Cloudflare (web) and the mail
edge relay (mail, over WireGuard). See `deploy/mail-edge/`.

Two layers, because Docker-published ports skip ufw for IPv4 but not for IPv6:

1. `zinq-firewall.sh` -> `/usr/local/sbin/zinq-firewall.sh`, run at boot by
   `zinq-firewall.service` (After=docker). Fills the `DOCKER-USER` chain
   (IPv4 + IPv6): on `eth0`, ports 80/443 only from Cloudflare ranges; ports
   25/143/465/587/993 dropped. Traffic on `wg0` (edge relay) is untouched.
2. ufw: only 22/tcp, 51820/udp from the edge, and 80,443 from Cloudflare
   ranges (comment `cloudflare`). Backup of the old rules: `/root/ufw-backup-*`.

Undo in an emergency:
  iptables -F DOCKER-USER; ip6tables -F DOCKER-USER
  systemctl disable zinq-firewall.service
  ufw allow 80/tcp; ufw allow 443/tcp; ufw allow 25/tcp  (etc.)

If Cloudflare publishes new IP ranges, update both the script and ufw (and
the Caddyfile `trusted_proxies`).
