# Hanafuda Koi-Koi

Koi-Koi for two players as an installable web app. No accounts: one player creates a room and sends the link.

- `engine/`: rules, scoring and message types (pure TypeScript)
- `server/`: WebSocket game server; it shuffles, checks moves and hides the opponent's hand
- `client/`: React PWA, hosted on GitHub Pages

## Development

```bash
npm install
npm run dev:server   # ws://localhost:8787
npm run dev:client   # http://localhost:5173/hanafuda/
```

To play against yourself, open the second player in a private window: one browser profile is one player.

```bash
npm run typecheck
npm test
npm run e2e          # full match in two Chrome windows, production build
```

## Deployment

### Site

1. Set the server address in `client/.env.production`.
2. Push to a GitHub repository, branch `main`.
3. In the repository settings, Pages, choose "GitHub Actions" as the source.

### Game server

```bash
npm ci && npm run build -w server   # creates server/dist/server.mjs, a single file
ALLOWED_ORIGINS=https://s3midetnov.github.io node server/dist/server.mjs
```

It needs Node 20 or newer and nothing else. `server/deploy/hanafuda.service` is a systemd example.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | Port |
| `HOST` | `127.0.0.1` | Listen address; keep it local behind a tunnel or proxy |
| `ALLOWED_ORIGINS` | local dev addresses | Comma-separated sites that may connect: scheme and host exactly as in the address bar of the live site, without a path |

Rooms live in memory, so restarting the server ends running matches.
Deploy the server and the site together when `PROTOCOL_VERSION` changes.

The browser needs a `wss://` address with a valid certificate. Two ways to get one:

**Cloudflare Tunnel** (no open router ports; the domain's DNS must be managed by Cloudflare):

```bash
cloudflared tunnel login
cloudflared tunnel create hanafuda
cloudflared tunnel route dns hanafuda hanafuda.semidetnov.com
cloudflared tunnel run --url http://localhost:8787 hanafuda
```

**Caddy** (forward ports 80 and 443 to the machine and point the subdomain at your public IP). `Caddyfile`:

```
hanafuda.semidetnov.com {
    reverse_proxy localhost:8787
}
```

Check: `https://hanafuda.semidetnov.com/health` answers `ok`.

## Rules in this version

- Points are listed in the app under "Yaku reference". Room settings: 3, 6 or 12 rounds, viewing yaku, two optional doublings.
- Ribbon yaku replace one another: 6 for akatan or aotan, 12 for both, otherwise 1 for any five; each extra ribbon of any kind adds 1. Ino-shika-chō is always 5 and scores together with five animals.
- Hanami-zake and tsukimi-zake need another yaku. A November card on the field blocks hanami-zake, a December card blocks tsukimi-zake.
- After koi-koi you are asked again only when a yaku is new or worth more than before.
- A yaku completed with the last hand card stops the round automatically.
- If hands run out, the dealer gets 1 point. The round winner starts the next round and deals.
- Four cards of one month on the field at the start: redeal.
- Rules without a setting are constants in `engine/src/rules.ts` (`HOUSE_RULES`): sake cup as kasu, viewing yaku supporting each other, winning deals.

## Todo

- [ ] Own card art
- [ ] AI opponent for offline play
- [ ] Highlight matching field cards, month labels
- [ ] Sounds and haptics
- [ ] Emoji reactions
- [ ] More languages (`client/src/strings.ts`)

## Card art

By Louie Mantia and Spenĉjo, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
Details in [`client/public/cards/README.md`](client/public/cards/README.md).
