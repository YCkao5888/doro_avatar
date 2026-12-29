#!/bin/sh
# Runs one step of a GitHub workflow; when it fails, its last lines become a note on the run that can be read without signing in.
#   sh tools/ci-step.sh <name> <command...>
name=$1; shift
log=$(mktemp)
{ "$@" 2>&1; echo $? > "$log.code"; } | tee "$log"
code=$(cat "$log.code")
[ "$code" = 0 ] && kind=notice || kind=error
text=$(tail -n 45 "$log" | cut -c1-400 | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')
echo "::$kind title=$name (exit $code)::$text"
exit "$code"
