#!/bin/bash
# Adds (or with "remove" takes away) extra addresses on the network adapter, one per
# additional player. The console accepts only one player per IP address.
# Usage: sudo ./add-player-ips.sh <adapter> <IP> [IP ...]
#        sudo ./add-player-ips.sh remove <adapter> <IP> [IP ...]
# The addresses must be free on your network and outside the router's DHCP range.
set -eu
action=alias
if [ "${1:-}" = "remove" ]; then action=-alias; shift; fi
[ $# -ge 2 ] || { sed -n '2,7p' "$0" >&2; exit 1; }
adapter="$1"; shift
for ip in "$@"; do
  if [ "$action" = alias ]; then
    if ping -c 1 -t 1 "$ip" >/dev/null 2>&1; then
      echo "$ip is already in use on the network, skipped" >&2; continue
    fi
    ifconfig "$adapter" alias "$ip" netmask 255.255.255.255 && echo "added $ip to $adapter"
  else
    ifconfig "$adapter" -alias "$ip" && echo "removed $ip from $adapter"
  fi
done
