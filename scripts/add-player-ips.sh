#!/bin/bash
# Adds (or with "remove" takes away) extra addresses on the network adapter, one per
# additional player. That's You! and Knowledge is Power accept only one
# player per IP address; Frantics does not need this.
# Usage: sudo ./add-player-ips.sh <adapter> <IP> [IP ...]
#        sudo ./add-player-ips.sh remove <adapter> <IP> [IP ...]
# The addresses must be free on your network and outside the router's DHCP range.
# macOS and Linux; on Windows use add-player-ips.ps1.
set -eu
action=add
if [ "${1:-}" = "remove" ]; then action=remove; shift; fi
[ $# -ge 2 ] || { sed -n '2,8p' "$0" >&2; exit 1; }
adapter="$1"; shift
os="$(uname -s)"

in_use() {
  if [ "$os" = Darwin ]; then ping -c 1 -t 1 "$1" >/dev/null 2>&1
  else ping -c 1 -W 1 "$1" >/dev/null 2>&1
  fi
}

for ip in "$@"; do
  if [ "$action" = add ]; then
    if in_use "$ip"; then
      echo "$ip is already in use on the network, skipped" >&2; continue
    fi
    if [ "$os" = Darwin ]; then ifconfig "$adapter" alias "$ip" netmask 255.255.255.255
    else ip addr add "$ip/32" dev "$adapter"
    fi
    echo "added $ip to $adapter"
  else
    if [ "$os" = Darwin ]; then ifconfig "$adapter" -alias "$ip"
    else ip addr del "$ip/32" dev "$adapter"
    fi
    echo "removed $ip from $adapter"
  fi
done
