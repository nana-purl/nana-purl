#!/usr/bin/env bash
# Put Nana on a Sprite. Safe to run again: it updates the code and keeps the sweaters.
#   ORG=my-org ./scripts/deploy.sh            private: one sweater, only your org can open it
#   ORG=my-org PUBLIC=1 ./scripts/deploy.sh   public: anyone can visit, each gets their own sweater
set -euo pipefail
: "${ORG:?Set ORG to your Fly.io organization slug, for example ORG=personal}"
SPRITE="${SPRITE:-nana-purl}"
PUBLIC="${PUBLIC:-0}"
TZ_NAME="${TZ_NAME:-UTC}"
# Safety: free models only, a daily call budget, and a hard monthly stop on the Sprite itself.
MODEL="${NANA_MODEL:-}"
ALLOW_PAID="${ALLOW_PAID:-0}"
BRAIN_DAILY="${BRAIN_DAILY:-45}"     # use 900 once your OpenRouter account has bought $10 of credit
VOICE_DAILY="${VOICE_DAILY:-150}"
VOICE="${NANA_VOICE:-flux-steph-en}" # any Deepgram Flux or Aura voice
LANGUAGE="${NANA_LANGUAGE:-en}"       # what she listens for; "multi" for a mix of languages
SPEND_LIMIT="${SPEND_LIMIT:-}"       # US dollars a month; 5 if none is set yet
APP=/home/sprite/nana-purl
cd "$(dirname "$0")/.."
FLY="$(command -v fly || command -v flyctl)" || { echo "Install flyctl first: https://fly.io/docs/flyctl/install/" >&2; exit 1; }
"$FLY" auth whoami >/dev/null 2>&1 || { echo "Run '$FLY auth login' first." >&2; exit 1; }

if ! "$FLY" sprites info -o "$ORG" "$SPRITE" >/dev/null 2>&1; then
  echo "Creating Sprite $SPRITE"
  "$FLY" sprites create -o "$ORG" "$SPRITE" --skip-console
fi

echo "Copying the code"
BUNDLE="$(mktemp -d)"; trap 'rm -rf "$BUNDLE"' EXIT
tar -czf "$BUNDLE/nana.tgz" package.json src public scripts
"$FLY" sprites file push -o "$ORG" -s "$SPRITE" "$BUNDLE/nana.tgz" /tmp/nana.tgz
"$FLY" sprites exec -o "$ORG" -s "$SPRITE" -- sh -lc \
  "node -e 'process.exit(+process.versions.node.split(\".\")[0] >= 20 ? 0 : 1)' && mkdir -p $APP && tar -xzf /tmp/nana.tgz -C $APP"

echo "Starting the service"
"$FLY" sprites services register -o "$ORG" -s "$SPRITE" http --port 8080 --cwd "$APP" \
  -e "NANA_PUBLIC=$PUBLIC" -e "NANA_MODEL=$MODEL" -e "NANA_LANGUAGE=$LANGUAGE" -e "NANA_VOICE=$VOICE" \
  -e "NANA_ALLOW_PAID=$ALLOW_PAID" -e "NANA_BRAIN_DAILY=$BRAIN_DAILY" -e "NANA_VOICE_DAILY=$VOICE_DAILY" -- sh -lc 'exec node src/server.js'
"$FLY" sprites services restart -o "$ORG" -s "$SPRITE" http --yes

# Set before the URL can become public.
if [ -n "$SPEND_LIMIT" ] || "$FLY" sprites spend-limit -o "$ORG" "$SPRITE" | grep -qi 'limit:  *none'; then
  "$FLY" sprites spend-limit set -o "$ORG" "$SPRITE" "${SPEND_LIMIT:-5}"
fi

# Public has to be asked for. Never quietly open a sweater full of private memories.
if [ "$PUBLIC" = 1 ]; then "$FLY" sprites config update -o "$ORG" "$SPRITE" --url-auth public
else "$FLY" sprites config update -o "$ORG" "$SPRITE" --url-auth sprite; fi

if ! "$FLY" sprites automations get -o "$ORG" "$SPRITE" moths >/dev/null 2>&1; then
  echo "Letting the moths in, hourly"
  "$FLY" sprites automations create -o "$ORG" "$SPRITE" moths --cron '5 * * * *' --timezone "$TZ_NAME" \
    --exec --after sleep_if_woken --timeout 5m -- sh -lc "cd $APP && node scripts/tick.js"
fi

echo; "$FLY" sprites url -o "$ORG" "$SPRITE"
echo; echo "Connectors this Sprite can use:"; "$FLY" sprites connectors list -o "$ORG" -s "$SPRITE" || true
