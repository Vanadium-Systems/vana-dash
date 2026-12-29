#!/bin/sh
# E15: outbound filter for the Docker containers on the dash VPS. Containers may open new connections to
# the internet only on the ports the app needs (HTTPS/HTTP, DNS, SMTP submission, IMAP); anything else is
# logged (rate limited) and dropped. Host traffic (SSH, Tailscale, apt) is not affected: the chain only
# sees forwarded traffic from the Docker networks going out of the public interface.
# Destinations are not listed on purpose: the services behind Cloudflare/Google/AWS change IPs.
# Usage: egress-firewall.sh apply | remove | status
set -eu
CHAIN=VANA-EGRESS
WAN=$(ip -o route show default | awk '{print $5; exit}')
GW=$(ip -o route show default | awk '{print $3; exit}')
MATCH="-s 172.16.0.0/12 -o $WAN -j $CHAIN"

remove() {
  iptables -D DOCKER-USER $MATCH 2>/dev/null || true
  iptables -F $CHAIN 2>/dev/null || true
  iptables -X $CHAIN 2>/dev/null || true
}

case "${1:-}" in
  apply)
    remove
    iptables -N $CHAIN
    iptables -A $CHAIN -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
    # Allow DNS to the default gateway when the host resolver forwards there.
    if [ -n "${GW:-}" ]; then
      iptables -A $CHAIN -d "$GW" -p udp --dport 53 -j RETURN
      iptables -A $CHAIN -d "$GW" -p tcp --dport 53 -j RETURN
    fi
    # Block containers from reaching private LAN networks on the host interface.
    iptables -A $CHAIN -d 10.0.0.0/8 -m limit --limit 6/min -j LOG --log-prefix "vana-egress-lan-drop: "
    iptables -A $CHAIN -d 10.0.0.0/8 -j DROP
    iptables -A $CHAIN -d 172.16.0.0/12 -m limit --limit 6/min -j LOG --log-prefix "vana-egress-lan-drop: "
    iptables -A $CHAIN -d 172.16.0.0/12 -j DROP
    iptables -A $CHAIN -d 192.168.0.0/16 -m limit --limit 6/min -j LOG --log-prefix "vana-egress-lan-drop: "
    iptables -A $CHAIN -d 192.168.0.0/16 -j DROP
    iptables -A $CHAIN -p tcp -m multiport --dports 80,443,465,587,993 -j RETURN
    # Cloudflare Tunnel (cloudflared) QUIC/HTTP2
    iptables -A $CHAIN -p tcp --dport 7844 -j RETURN
    iptables -A $CHAIN -p udp --dport 7844 -j RETURN
    iptables -A $CHAIN -p udp --dport 53 -j RETURN
    iptables -A $CHAIN -p tcp --dport 53 -j RETURN
    iptables -A $CHAIN -m limit --limit 6/min -j LOG --log-prefix "vana-egress-drop: "
    iptables -A $CHAIN -j DROP
    iptables -I DOCKER-USER 1 $MATCH
    ;;
  remove) remove ;;
  status) iptables -L DOCKER-USER -n -v --line-numbers; iptables -L $CHAIN -n -v 2>/dev/null || echo "no $CHAIN" ;;
  *) echo "usage: $0 apply|remove|status" >&2; exit 2 ;;
esac
