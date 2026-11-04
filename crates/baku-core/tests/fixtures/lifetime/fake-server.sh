#!/bin/sh
# Fake server of the process lifetime tests (issue #59): answers JSON-RPC requests (a language
# server, the workspace host) and DAP requests (a debug adapter) on stdio, ends on `exit` or
# `disconnect`, and first starts a child that would outlive it, as tsserver under
# typescript-language-server. Writes "<own pid> <child pid>" to `pids` next to itself.
sleep 600 &
echo "$$ $!" >"$(dirname "$0")/pids"
cr=$(printf '\r')
send() { printf 'Content-Length: %d\r\n\r\n%s' "${#1}" "$1"; }
# One answer for every JSON-RPC request: LSP `initialize` reads `capabilities`, the host's reads
# the rest.
result='{"capabilities":{},"hostVersion":"0","runtimeVersion":"0","msbuild":{"version":"17.0","sdkVersion":"8.0.100","path":"/"},"msbuildError":null}'
seq=1000
while :; do
  len=
  while IFS= read -r line; do
    line=${line%"$cr"}
    [ -z "$line" ] && break
    case $line in Content-Length:*) len=${line#*:} && len=${len# } ;; esac
  done
  [ -n "$len" ] || exit 0
  body=$(dd bs=1 count="$len" 2>/dev/null)
  case $body in
    *'"jsonrpc"'*)
      id=$(printf '%s' "$body" | sed -n 's/^{[^{]*"id":\([0-9][0-9]*\).*/\1/p')
      method=$(printf '%s' "$body" | sed -n 's/.*"method":"\([^"]*\)".*/\1/p')
      [ "$method" = exit ] && exit 0
      [ -n "$id" ] && send "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":$result}"
      ;;
    *)
      request=$(printf '%s' "$body" | sed -n 's/.*"seq":\([0-9][0-9]*\).*/\1/p')
      command=$(printf '%s' "$body" | sed -n 's/.*"command":"\([^"]*\)".*/\1/p')
      seq=$((seq + 1))
      send "{\"seq\":$seq,\"type\":\"response\",\"request_seq\":$request,\"success\":true,\"command\":\"$command\",\"body\":{}}"
      case $command in
        launch)
          seq=$((seq + 1))
          send "{\"seq\":$seq,\"type\":\"event\",\"event\":\"initialized\",\"body\":{}}"
          ;;
        disconnect) exit 0 ;;
      esac
      ;;
  esac
done
