# Nana Purl

**A personal agent that remembers your life by knitting it into one horrible sweater.**

![Nana Purl knitting a new patch while moths eat a late promise](docs/nana-purl.png)

Nana is an elderly sheep who knits from her own wool. Tell her things, by voice or text. Anything worth remembering becomes a patch, and the model designs each patch stitch by stitch.

- **Promises have moths.** Miss a deadline and a moth eats a hole in that patch. Another hole appears every six hours until you do it.
- **Late work leaves a scar.** Finish late and Nana darns the holes in the wrong colour. The mend stays.
- **The sweater is the memory.** Ask about anything you told her and she searches the patches. If it isn't in the sweater, she says so.
- **She speaks first.** An hourly automation wakes the Sprite, lets the moths in, and leaves you a morning note.
- **You can honk the reindeer.**

**Try her:** https://nana-purl-kg7o.sprites.app. Click "Try on a sample sweater" to see the moths. There is a [57-second demo](demo/real-demo.mp4).

## How it uses Sprites

| Sprites feature | What Nana does with it |
| - | - |
| Claude or OpenRouter connector | Her brain: a tool-using loop (`knit`, `recall`, `darn`, `reschedule`, `unravel`) |
| Deepgram connector | Her ears (Nova-3) and voice (Flux), aged in the browser with a quaver |
| Pinecone connector | Finds patches by meaning, through the Documents API |
| Connector gateway | No provider keys on the Sprite. She asks the gateway what is connected at runtime |
| Automations | The hourly moth check and the morning note |
| Sleep and wake | The page never polls, so the Sprite can sleep between visits |
| Durable disk | One JSON file per sweater |

Only a brain is needed for the full agent: OpenRouter (free models by default) or Claude. If both are connected she uses OpenRouter. Without Deepgram she is text-only, and without Pinecone she searches by keyword. With no connectors she is an honest, sleepy notebook. The care label under the sweater shows what is connected.

## Run it on a Sprite

Clone this repo first. You need [flyctl](https://fly.io/docs/flyctl/install/) 0.5.34 or later and an organization on Sprites 2.

```bash
fly auth login
ORG=my-org TZ_NAME=Asia/Kolkata ./scripts/deploy.sh            # private, just for you
ORG=my-org PUBLIC=1 SPRITE=nana-demo ./scripts/deploy.sh       # public demo
```

Then, in the Fly.io dashboard, open **Sprites → Connectors → Add connector**, and give each connector access to the name prefix `nana-`. Nana notices new ones within a minute.

- **OpenRouter:** if it is not in the list, add a **Custom API** named `openrouter` with base URL `https://openrouter.ai/api/v1` and your key as a Bearer `Authorization` header.
- **Deepgram** and **Pinecone:** paste a key from each.

## Keeping strangers from draining it

| Guard | Default |
| - | - |
| Free models only, plus a $0 price ceiling on every OpenRouter request | on; `ALLOW_PAID=1` turns it off |
| Model calls a day, all visitors together | 45 (`BRAIN_DAILY`) |
| Voice a day, in units of 15 seconds heard or 200 characters spoken | 150 (`VOICE_DAILY`) |
| One visitor's share in public mode | a quarter of the day, 60 calls at most |
| Bursts | 15 model calls a minute, 8 per visitor |
| New sweaters | 10 per visitor a day, 2,000 in all |
| Fly.io spend | the Sprite stops at $5 a month (`SPEND_LIMIT`) |

Budgets count provider calls, not chats, and are kept on disk, so restarts do not reset them. Visitors are told apart by the address Fly's edge reports, so clearing cookies does not help. Addresses are only kept as a hash with a salt that changes daily. When a budget runs out, Nana dozes off and keeps working as a simple notebook.

OpenRouter allows 50 free calls a day, or 1,000 once the account has bought $10 of credit; use `BRAIN_DAILY=900` then. Free providers may keep or train on what is sent to them, so do not tell a public or free Nana secrets. Set a credit limit on the provider keys too. To close a public demo at once: `fly sprites config update nana-demo -o my-org --url-auth sprite`.

## Run it on a laptop

```bash
git clone https://github.com/nana-purl/nana-purl.git && cd nana-purl
cp .env.example .env    # add your keys; both are optional
npm run local           # http://localhost:8080
npm test
```

Node 20.6 or later. There are no dependencies to install. Git ignores `.env`, so your keys stay on your computer. On a Sprite you don't need the file: connectors hold the keys.

## Code map

- `src/agent.js`: Nana's prompt, tools and loop
- `src/connectors.js`: every call that leaves the Sprite
- `src/limits.js`: budgets and flood guards
- `src/server.js`, `src/store.js`: HTTP API and storage
- `public/loom.js`: turns memories into a grid of stitches and paints them
- `public/yarn.js`: yarn, motifs and moth arithmetic

Built during Hack-mas 2026 with Claude Code. MIT licensed.
