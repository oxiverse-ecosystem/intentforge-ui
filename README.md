# IntentForge UI — Stitch Prototype

Standalone, UI-only repository for the IntentForge interface. The backend and API live in [oxiverse-ecosystem/intentforge](https://github.com/oxiverse-ecosystem/intentforge); this repo holds only frontend code.

Two layers: the **live API-connected app at the root** (`index.html`) and the original high-fidelity screens generated with [Google Stitch](https://stitch.google.com/) from a brief covering every IntentForge API surface.

- **Stitch project:** https://stitch.google.com/projects/15795196413537648124
- **Exported:** 2026-11-27 via Stitch → Export → `.zip`
- **Design tokens:** see [DESIGN.md](DESIGN.md) (`Terminal Precision` palette)
- **Live deployment:** https://intentforge-ui.vercel.app (Vercel project `intentforge-ui`, connected to this GitHub repo)

## Deploying

Pushes to this repo auto-deploy through Vercel. Manual deploy from a linked local checkout:

```bash
vercel deploy --prod --yes
```

## Files

| File | Screen |
|---|---|
| `index.html` | **Live app** — search, verticals, reasoning trace, goals, API console, system status |
| `design.html` | Design navigator — switch Stitch screens, viewport toggle, keyboard `1–5` |
| `app.html` | Redirect to `/` for older links |
| `01-search.html` | Search + right-hand reasoning inspector (intent, spelling, negation, geo, `/inspect`) |
| `02-media.html` | Images / Videos / News / Shopping verticals |
| `03-goals.html` | Goal creation, Q&A, phased roadmap, leaderboard |
| `04-api.html` | Developer API console and operator reference |
| `05-settings.html` | Backend, Cloudflare Tunnel, cache, rate limits, theme |
| `screens/*.png` | Stitch's original screen previews |
| `vercel.json` | Same-origin `/api/*` rewrite to the live gateway (avoids CORS) |

Open the site root (https://intentforge-ui.vercel.app/) for live API calls. `design.html` is the design navigator. No build step is required.

## Scope and caveats

- `index.html` is wired to the gateway through the Vercel `/api/*` rewrite. Search, images/videos/news/shopping, introspection, goals and the API console all call live endpoints.
- The root app adds one-click examples, saved searches, a global search bar, structured reasoning summaries, a guided goal stepper, and copyable API responses.
- `0*.html` are static design prototypes with illustrative sample data; their buttons are not wired.
- Goals use a browser-generated anonymous owner ID. An optional API key is held in session storage only.
- The generated HTML loads Inter, JetBrains Mono and Material Symbols from Google Fonts, so an internet connection is needed for exact typography/icons.
- Stitch reported transient `400 / 403 / 429` messages while generating because its daily credit/rate limits were hit, but it completed all five screens and the design-system document.

## Regenerating

Edit the prompt in the Stitch project above and export again with **Export → .zip**. Replace the `0*.html` files and `DESIGN.md`; keep `design.html` if the screen filenames stay the same.

To iterate on the live app's visual language, change the tokens in `assets/app.css`; the original screens keep their own inline styles.
