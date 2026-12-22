# pagelink

The link between the bridge and the phone page: a WebRTC Direct server the
page connects to over the LAN, a host that puts the page on a public https
address through a tunnel, and a Go stand-in for the page used by tests.

It comes from thats-you-desktop, where it is called `iwyknet` (after the
game's working title) and also builds as a plugin for the game; only the Go
packages are kept here.

## Layout

| Path | What |
|---|---|
| `server/` | the server the page connects to: sessions, frames, join link, QR code |
| `pagehost/` | serves the built page and opens the tunnel (a quick one, or the owner's own with a secret path) |
| `client/` | the page side in Go (tests and pagebot) |
| `cmd/pagebot/` | JSON-lines page emulator |

It is a package of the bridge's module (`playlink-bridge/pagelink/...`).
Tests: `go test ./pagelink/...` from `bridge/`.

## pagebot

```
pagebot -url '<join url>' [-uid U] [-hello=true] [-ping 2s] [-timeout 17s]
```

Stdout lines: `{"ev":"open"}`, `{"ev":"text","frame":{...}}`, `{"ev":"binary","id":N,"len":L,"sha256":"..."}`,
`{"ev":"closed"}`, `{"ev":"error","msg":"..."}`. Stdin lines: `{"cmd":"hello","uid":"..."}`,
`{"cmd":"text","frame":{...}}`, `{"cmd":"msg","json":{...}}`, `{"cmd":"binary","id":N,"hex":"..."}`,
`{"cmd":"binary","id":N,"len":L}`, `{"cmd":"close"}`. Pings are sent automatically and not printed. Exit
0 after the connection closed (end of stdin alone does not close it; SIGINT/SIGTERM do), 1 when it could
not connect, 2 on bad flags.

## Go API additions beyond the contract

`server.Config` has optional test knobs (`StunTimeout`, `CloseFlush`, `StopFlush`, `QueueMaxBytes`,
`QueueMaxEvents`; zero = contract defaults). `Server.PollLimit(max)` and `Server.SetLogLevel` exist. `client.Client` also has `HelloToken`, `SendBinary` (raw frame), `Buffered`, `Done` and
`PingsReceived` for tests.
