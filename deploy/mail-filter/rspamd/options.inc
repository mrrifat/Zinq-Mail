# Ask our own resolver (zinq-dns, sharing this container's network) so spam
# blocklists like Spamhaus answer. Through 1.1.1.1 / 8.8.8.8 they refuse.
dns {
  nameserver = ["127.0.0.1:5353"];
  timeout = 2s;
  retransmits = 3;
}
