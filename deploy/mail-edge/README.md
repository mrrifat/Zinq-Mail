# Mail edge relay

Full plan: project file `mail-relay/mail-relay-plan.md`.

A small server that is the only host behind `mail.zinqmail.com`. HAProxy passes
ports 25/465/587/143/993 through a WireGuard tunnel (edge 10.66.0.1, main
10.66.0.2) to "proxy twin" ports on the main server (normal port + 10000),
adding a PROXY v1 line with the real client IP. TLS stays on the main server.
It also passes HTTPS (443) straight to the main server's Caddy, so Outlook and
Apple setup lookups on https://mail.zinqmail.com keep working.

## Main server settings (`/opt/zinq/app/.env`)

    ZINQ_MAIL_PROXY_PORTS=true        # start the twin listeners
    ZINQ_MAIL_PROXY_BIND=10.66.0.2    # publish them on the tunnel only
    ZINQ_MAIL_PROXY_TRUSTED=10.66.0.1 # only the edge may send PROXY lines

Without these nothing changes (twins off, and published on 127.0.0.1 only).
The tunnel must be up before Docker starts (`setup-main-wg.sh` handles that).

## Build order

1. Main: `bash setup-main-wg.sh` (prints MAIN_WG_PUBKEY).
2. Edge: `bash setup-edge.sh` (prints EDGE_WG_PUBKEY), then again with
   `MAIN_PUBLIC_IP=... MAIN_WG_PUBKEY=...`.
3. Main: `EDGE_PUBLIC_IP=... EDGE_WG_PUBKEY=... bash setup-main-wg.sh`.
   If the main server has a firewall, allow udp/51820 from the edge IP.
4. Main: set the three env vars above, `docker compose up -d mail`.
5. Test via the edge IP (mail client, `swaks --server <edge-ip>`); security
   log and SPF results must show the real client IP.
6. Only then move `mail.zinqmail.com` DNS to the edge (ask the project owner first).

## Rollback

Point `mail.zinqmail.com` back at the main IP. The normal ports never stop.
