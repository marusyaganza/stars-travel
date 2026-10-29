# Stars Travel

A Star Wars-themed flight booking demo built with Next.js, TypeScript, PostgreSQL and Prisma.
Visitors sign up, browse fictional planets and starships, and book or cancel seats on scheduled
flights. Admins schedule new flights. An optional chatbot lets signed-in users talk to Yoda or
C-3PO through the OpenAI API.

This is a **fictional, non-commercial fan project**. No real bookings, payments or travel are
involved, and it is not affiliated with Lucasfilm or Disney (see `/disclaimer` in the app).

![Stars Travel home page with the chatbot open](docs/screenshot.png)

_The screenshot shows the chatbot enabled. It is off by default (see [Chatbot](#chatbot))._

## Status

- **Portfolio project.** It shows a full-stack TypeScript app with server-side auth, a relational
  data model and an LLM integration.
- **No live deployment.** The earlier Vercel deployment was taken down in late 2025. Run it
  locally with the steps below.
- **Not actively maintained.** Dependencies were patched and known defects fixed in October 2026.
  There is no ongoing maintenance schedule.

## Features

- Home page with planets and starships, and detail pages for each (static data in `data/` and
  `app/(user)/planets/planetsData.ts`).
- Flight list (`/flights`) with departures and arrivals pages filtered by planet.
- Sign up / sign in. **Anyone can choose the ADMIN role at sign-up on purpose**, so visitors can
  try both sides of the demo.
  - **USER**: book and cancel flights; see current and past bookings on `/profile`.
  - **ADMIN**: schedule new flights (`/flights/new`); see created flights on `/profile`.
- Optional chatbot with Yoda and C-3PO. History is stored per user and character.

## Architecture

```
app/          Next.js App Router pages (route groups: (auth), (user)) and API routes
actions/      Server Actions: sign in/up/out, book/cancel/create flight, chat
lib/          auth, Prisma client, Redis, cache, validation (Zod), logging, flight queries
components/   React components (CSS Modules)
prisma/       schema.prisma and seed scripts
middleware.ts Redirects signed-out users away from /profile and /flights/new
```

- **Data:** PostgreSQL through Prisma (`lib/db.ts`). The schema is applied with `prisma db push`;
  there are no migration files. Any Postgres works, including hosted Postgres such as Supabase
  (see `.env.example` for pooled-connection settings). The app does not use the Supabase SDK or
  Supabase Auth.
- **Auth (custom):** bcrypt password hashes; a JWT (HS256, `jose`) in an httpOnly, SameSite=Lax
  cookie with a 1-day lifetime. Sign-in, sign-up and sign-out forms use a signed CSRF token that
  must match a cookie (`lib/auth/csrf.ts`). Every server action re-checks the session and role
  on the server; the middleware only handles redirects.
- **Redis (optional):** Upstash Redis over its REST API (`@upstash/redis`) for rate limiting, a
  query cache ([CACHING.md](CACHING.md)) and a blocklist for signed-out tokens. Without Redis,
  each of these is skipped. The exception is chat, which is refused (see below).
- **Chatbot:** a server action (`actions/sendMessage.ts`) calls the OpenAI Chat Completions API
  with a character system prompt and the last 10 messages. Spend is bounded by: a 500-character
  message limit, `max_tokens: 150`, the server-side feature flag, and a daily message cap shared
  by all users (`CHAT_DAILY_LIMIT`, default 200 per 24 h) that needs Redis.
- **Logging:** Pino to stdout. Errors are also sent to Better Stack when `LOG_ENDPOINT` is set.

## Getting started

### Prerequisites

- Node.js 24 (pinned to 24.22.1 with [Volta](https://volta.sh/)) and Yarn 1
- Docker, for local Postgres and Redis

### Setup

```bash
yarn install
cp .env.example .env      # defaults match docker-compose.yml
docker compose up -d      # Postgres on localhost:5434, Upstash-compatible Redis on localhost:8079
yarn generate-types       # Prisma client
yarn db:setup             # push schema, seed planets/starships, seed an admin and 5 upcoming flights
yarn dev                  # http://localhost:3000
```

The host ports can be changed with `POSTGRES_PORT` and `REDIS_HTTP_PORT`; update `.env` to match.
The seeded flights are dated over the next five days. Run `yarn seedFlights` again later to add
new ones.

### Quick demo

1. Sign up with the **USER** role, open **Flights**, click **Book** on a flight, then check
   **Profile** and cancel the booking there.
2. Sign out, sign up with the **ADMIN** role, choose **Schedule new flight**, and create one.
   It appears in the flight list.

### Environment variables

See [.env.example](.env.example) for the full list with comments.

| Variable | Required | Without it |
|---|---|---|
| `DATABASE_URL`, `DIRECT_URL` | Yes | Pages and actions that use the database fail |
| `JWT_SECRET` | Yes | Sessions cannot be created or verified |
| `CSRF_SECRET` | No | Falls back to `JWT_SECRET` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | No | **No rate limiting**, no query cache, signed-out tokens stay valid until they expire, chat refused |
| `NEXT_PUBLIC_ENABLE_CHATBOT` | No | Chatbot hidden and its server action refused (default `false`) |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | No | Chat replies are labelled scripted fallbacks; model defaults to `gpt-3.5-turbo` |
| `SEED_ADMIN_PASSWORD` | No | Seeded `admin@starstravel.com` gets a random, unknown password |
| `LOG_LEVEL`, `LOG_ENDPOINT`, `BETTER_STACK_API_KEY` | No | Logs go to stdout only, level `warn` |
| `NEXT_PUBLIC_APP_URL`, `GOOGLE_SITE_VERIFICATION` | No | Metadata base URL defaults to `http://localhost:3000`; no verification tag |

### Chatbot

Set `NEXT_PUBLIC_ENABLE_CHATBOT="true"`, `OPENAI_API_KEY`, and the Redis variables, then rebuild
(the flag is read at build time). If you deploy it, also set a budget limit on the OpenAI project.
If the API call fails or is refused, the widget shows the reason and a canned reply labelled
"Scripted reply".

## Scripts

| Command | What it does |
|---|---|
| `yarn dev` / `yarn build` / `yarn start` | Next.js dev server, production build, production server |
| `yarn lint` / `yarn typecheck` | ESLint (`next lint`) / `tsc --noEmit` |
| `yarn test` | Vitest unit tests |
| `yarn test:coverage` | Unit tests with a V8 coverage report in `coverage/` |
| `yarn test:e2e` | Playwright tests (see below) |
| `yarn generate-types` | `prisma generate` |
| `yarn push-db` | `prisma db push`: applies the schema to `DATABASE_URL` |
| `yarn seed` / `yarn seedFlights` | Seed planets and starships / the admin user and upcoming flights |
| `yarn db:setup` | `push-db` + both seeds |

`push-db` and the seeds write to whatever database `.env` points at. Check it
before running them.

## Testing

- **Unit tests (Vitest):** CSRF and session handling, sign-in and sign-up actions, booking, the
  chat action and its daily cap, rate limiting, the query cache, flight queries, validation and a
  few components. External services (Prisma, Redis, OpenAI) are mocked.
- **E2E (Playwright):** a small smoke suite (home page, auth pages, flight list) that runs against
  `yarn dev` and the database in `.env`. Several checks only assert when an element is visible, and
  the suite does not cover a full sign-up → booking flow. See [tests/e2e/README.md](tests/e2e/README.md).
- **CI (GitHub Actions):** lint, typecheck, unit tests and coverage, then E2E against a throwaway
  Postgres service, on pushes and PRs to `main` and `develop`. A flight-seeding workflow exists but runs only
  when triggered manually.

## Known limitations

These are deliberate scope limits for a demo. They are why there is currently no public deployment.

- **Rate limits are per IP**, and the IP is read from `x-forwarded-for`-style headers, which a
  client can set unless the hosting proxy overwrites them. Without Redis there is no rate
  limiting at all.
- **Open ADMIN sign-up and no cleanup:** on a public instance, anyone can create users, flights
  and chat history without limit.
- **The daily chat cap is shared**, so one user can use it up for everyone. That bounds cost, not
  availability.
- `/api/health` reports Redis status only, not the database.
- **Dependencies:** as of October 2026, `yarn audit` reports advisories in `postcss` (via Next.js,
  build-time only), `deepmerge-ts` (via the Prisma CLI config), and `zod` 3 (fixed only in zod 4,
  which would be a migration). None of these were upgraded.

## License

[MIT](LICENSE). Star Wars names and characters belong to their respective owners.
