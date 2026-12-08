# The mail and web containers (Docker network) may call /learnspam and
# /learnham. Port 11334 is not published outside Docker.
secure_ip = ["127.0.0.1", "::1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];
