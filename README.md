# Nana Purl

**A personal agent that remembers your life by knitting it into one horrible sweater.**

![Nana Purl knitting a new patch while moths eat a late promise](docs/nana-purl.png)

Nana is an elderly sheep who knits from her own wool. Tell her things, by voice or text. Anything worth remembering becomes a patch, and the model designs each patch stitch by stitch.

- **Promises have moths.** Miss a deadline and a moth eats a hole in that patch. Another hole appears every six hours until you do it.
- **Late work leaves a scar.** Finish late and Nana darns the holes in the wrong colour. The mend stays.
- **The sweater is the memory.** Ask about anything you told her and she searches the patches. If it isn't in the sweater, she says so.
- **She speaks first.** An hourly automation wakes the Sprite, lets the moths in, and leaves you a morning note.
- **You can honk the reindeer.**

## How it uses Sprites

| Sprites feature | What Nana does with it |
| - | - |
| Claude or OpenRouter connector | Her brain: a tool-using loop (`knit`, `recall`, `darn`, `reschedule`, `unravel`) |
| Deepgram connector | Her ears (Nova-3) and voice (Aura-2) |
| Pinecone connector | Finds patches by meaning, through the Documents API |
| Connector gateway | No provider keys on the Sprite. She asks the gateway what is connected at runtime |
| Automations | The hourly moth check and the morning note |
| Sleep and wake | The page never polls, so the Sprite can sleep between visits |
| Durable disk | One JSON file per sweater |

Only a brain is needed for the full agent: Claude (linked billing or API key) or OpenRouter. If both are connected she uses OpenRouter. Without Deepgram she is text-only, and without Pinecone she searches by keyword. With no connectors she is an honest, sleepy notebook. The care label under the sweater shows what is connected.

## Run it on a Sprite

You need [flyctl](https://fly.io/docs/flyctl/install/) 0.5.34 or later and an organization on Sprites 2.

```bash
fly auth login
ORG=my-org TZ_NAME=Asia/Kolkata ./scripts/deploy.sh            # private, just for you
ORG=my-org PUBLIC=1 SPRITE=nana-demo ./scripts/deploy.sh       # public demo
```

Then, in the Fly.io dashboard, open **Sprites → Connectors → Add connector**. Add Claude (or OpenRouter, if your organization is offered it), Deepgram and Pinecone, and give each one access to the name prefix `nana-`. Nana notices new connectors within a minute.

In public mode every visitor gets a separate sweater, tied to a cookie, with daily limits (`NANA_DAILY_PER_SWEATER`, `NANA_DAILY_TOTAL`). The limits reset when the server restarts, so also set a cap at your providers.

## Run it on a laptop

```bash
OPENROUTER_API_KEY=... DEEPGRAM_API_KEY=... npm start   # both keys are optional
npm test
```

Node 20 or later. There are no dependencies to install.

## Code map

- `src/agent.js`: Nana's prompt, tools and loop
- `src/connectors.js`: every call that leaves the Sprite
- `src/server.js`, `src/store.js`: HTTP API and storage
- `public/loom.js`: turns memories into a grid of stitches and paints them
- `public/yarn.js`: yarn, motifs and moth arithmetic

Built during Hack-mas 2026 with Claude Code. MIT licensed.
