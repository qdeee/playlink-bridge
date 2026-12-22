# Adds (or with -Remove takes away) extra addresses on the network adapter, one per
# additional player. That's You! and Knowledge is Power accept only one
# player per IP address; Frantics does not need this.
# Run from an elevated PowerShell:
#   .\scripts\add-player-ips.ps1 -Adapter Wi-Fi 192.168.1.231 192.168.1.232
#   .\scripts\add-player-ips.ps1 -Remove -Adapter Wi-Fi 192.168.1.231 192.168.1.232
# The addresses must be free on your network and outside the router's DHCP range.
# Get-NetAdapter lists the adapter names.
param(
  [Parameter(Mandatory = $true)][string]$Adapter,
  [switch]$Remove,
  [Parameter(Mandatory = $true, ValueFromRemainingArguments = $true)][string[]]$IPs
)
$ErrorActionPreference = 'Stop'
foreach ($ip in $IPs) {
  if ($Remove) {
    Remove-NetIPAddress -InterfaceAlias $Adapter -IPAddress $ip -Confirm:$false
    Write-Output "removed $ip from $Adapter"
    continue
  }
  if (Test-Connection -ComputerName $ip -Count 1 -Quiet) {
    Write-Warning "$ip is already in use on the network, skipped"
    continue
  }
  # SkipAsSource keeps Windows from using the extra address for its own traffic
  New-NetIPAddress -InterfaceAlias $Adapter -IPAddress $ip -PrefixLength 32 -SkipAsSource $true | Out-Null
  Write-Output "added $ip to $Adapter"
}
