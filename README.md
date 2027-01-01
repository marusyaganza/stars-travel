# Stars Travel

A Star Wars-themed flight booking application built with Next.js, TypeScript, PostgreSQL and Prisma. Users sign up, browse planets and starships, and book or cancel seats on scheduled flights; admins schedule new flights. An optional chatbot lets signed-in users talk to Yoda or C-3PO through Cloudflare Workers AI (Llama 3.3 70B) or the OpenAI API.

**Live demo: [stars-travel.vercel.app](https://stars-travel.vercel.app).** Sign up to book seats and chat; demo accounts are deleted after 24 hours.

This is a fictional, non-commercial fan project. No real bookings, payments or travel are involved, and it is not affiliated with Lucasfilm or Disney (see the `/disclaimer` page in the app).

![Stars Travel home page with the chatbot open](docs/screenshot.png)

The screenshot shows the chatbot enabled. It is on in the live demo and off by default in a local setup (see [Chatbot](#chatbot)).

## Status

- Runs locally on the pinned toolchain; the setup below was checked from an empty database in October 2026
- Lint, type checking, unit tests and the production build pass
- The Playwright end-to-end suite is a small smoke suite
- Dependencies were patched for known vulnerabilities in December 2026; the project is not actively maintained
- Deployed as a public demo in December 2026 (see [Docker and deployment](#docker-and-deployment)), after the fixes that made it safe to run in public: admins only from the command line, demo data cleanup, rate limits by the client IP the host sets
- Kept for portfolio and reference purposes

## Stack

- TypeScript throughout, Yarn 1
- Next.js 16 App Router with Server Actions, React 19 and CSS Modules
- PostgreSQL with Prisma 6
- Custom authentication: `bcrypt` password hashing, JWT (`jose`) in an httpOnly cookie, signed CSRF tokens
- Zod validation
- Upstash Redis (optional) with `@upstash/ratelimit` for rate limiting, query caching and a signed-out token blocklist
- Cloudflare Workers AI or the OpenAI API (optional) for the chatbot, behind one `ChatModel` interface
- Pino logging, with errors optionally sent to Better Stack
- Vitest with Testing Library, and Playwright
- ESLint
- Docker Compose for local services, GitHub Actions, Vercel (historical deployment)

## Architecture

![Architecture diagram: the browser loads pages and calls Server Actions in the Next.js app, which handles authentication itself with bcrypt, a JWT cookie and CSRF tokens; Next.js stores users, flights, bookings, planets, starships and chat history in PostgreSQL through Prisma, optionally uses Redis over a REST API for rate limits, the query cache, the token blocklist and the chat daily cap, and sends the Yoda and C-3PO chat over HTTPS to the chat model chosen by the CHAT_PROVIDER setting: Cloudflare Workers AI by default, or OpenAI as the alternative.](docs/architecture.png)

- **Rendering and mutations.** Pages are server components in the App Router. All writes go through Server Actions in `actions/`, and each action checks the session and role on the server. `proxy.ts` only redirects signed-out users away from `/profile` and `/flights/new`.
- **Data.** PostgreSQL through Prisma (`lib/db.ts`). The schema is applied with `prisma db push`; there are no migration files. Any Postgres works, including hosted Postgres such as Neon (`.env.example` shows the pooled and direct connection settings).
- **Authentication.** Passwords are hashed with `bcrypt`. A signed-in user gets an HS256 JWT in an httpOnly, SameSite=Lax cookie that lasts one day. The sign-in, sign-up and sign-out forms carry a signed CSRF token that must match a cookie (`lib/auth/csrf.ts`).
- **Redis.** Optional. With Redis configured, the app rate-limits authentication by IP, caches a few queries (see [CACHING.md](CACHING.md)) and keeps signed-out tokens on a blocklist until they expire. Without it these are skipped, except the chatbot, which is refused.
- **Chatbot.** A Server Action (`actions/sendMessage.ts`) sends a character system prompt and the last 10 messages to a chat model and stores the conversation per user and character. The model sits behind a `ChatModel` interface (`lib/chat/model/`) with two implementations, Cloudflare Workers AI (the default) and OpenAI, chosen by `CHAT_PROVIDER`. Both use the same reply settings, and each maps its provider's errors to the same user-facing messages.
- **Flight search tool.** The model can call one read-only tool, `find_flights` (`lib/chat/tools/findFlights.ts`), to suggest real upcoming flights instead of inventing them. `lib/chat/runChatTurn.ts` runs the loop: the server checks the model's arguments with Zod, queries the database and sends back at most 5 flights, with the destination's climate and terrain; with no match it sends the other upcoming flights, so the model can suggest a real alternative. At most 2 tool calls per message. Each call is logged at level `info` (tool, arguments, time).

## Repository structure

| Path          | Responsibility                                                              |
| ------------- | --------------------------------------------------------------------------- |
| `app/`        | App Router pages (route groups `(auth)` and `(user)`) and API routes        |
| `actions/`    | Server Actions: sign in, sign up, sign out, book, cancel, create flight, chat |
| `lib/`        | Authentication, Prisma client, Redis, cache, validation, logging, queries   |
| `components/` | React components                                                            |
| `prisma/`     | Prisma schema and seed scripts                                              |
| `data/`       | Static planet and starship data used by the seeds and detail pages          |
| `tests/e2e/`  | Playwright tests                                                            |

## Features

- Browse planets and starships, each with its own detail page
- See all flights, and departures or arrivals filtered by planet
- Sign up as a user to book and cancel flights; the profile page lists current and past bookings
- As an admin, schedule new flights; the profile page lists the flights you created
- Chat with Yoda or C-3PO (optional, see [Chatbot](#chatbot))

### Admins

Signing up always creates a regular user. Admins are created from the command line by someone with access to the database (see [Try it](#try-it)), and only they can schedule flights:

![An admin opens the flight list, chooses Schedule new flight, fills in origin, destination, starship, date and carrier, submits, and the new flight appears in the list](docs/admin-create-flight.gif)

### Demo data

Regular accounts are deleted 24 hours after sign-up, with their bookings and chat history, and flights are deleted 30 days after departure. Admins are kept. The sign-up page says so. `yarn cleanup-demo` does the deleting, against the database in `DATABASE_URL`; on the deployed demo the `demo-cleanup.yml` workflow runs it daily. The limits are `DEMO_ACCOUNT_HOURS` and `PAST_FLIGHT_RETENTION_DAYS` in `constants.ts`.

### Chatbot

The chatbot is off by default. To try it, set `NEXT_PUBLIC_ENABLE_CHATBOT="true"`, the Redis variables and one provider's credentials in `.env`, then restart or rebuild (the flag is read at build time):

- **Cloudflare Workers AI** (default): `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`, a token with the Workers AI Read permission. The model defaults to `@cf/meta/llama-3.3-70b-instruct-fp8-fast`; set `CLOUDFLARE_MODEL` to change it. The free tier gives 10,000 neurons a day, which covers the daily cap below (about 30 neurons a model call; a message that searches flights makes two).
- **OpenAI**: `CHAT_PROVIDER="openai"` and `OPENAI_API_KEY`. The model defaults to `gpt-3.5-turbo`; set `OPENAI_MODEL` to change it.

Spending is limited in five ways: messages are capped at 500 characters, replies at 150 tokens, the Server Action is refused while the flag is off, each user can send 10 messages per 12 hours with both characters together (`CHAT_USER_LIMIT`), and all users share a cap of 200 model calls per 24 hours (`CHAT_DAILY_LIMIT`, both in `constants.ts`). The user's limit runs in fixed windows that end at 00:00 and 12:00 UTC, so a refusal can say when chat comes back; a message counts even if the model then fails. A message is one call against the shared cap, or two to three when the model searches flights. The user's limit is checked first, so a refused user doesn't use the shared cap. Both need Redis; without it the chatbot is refused rather than left unlimited. The chat shows the messages left under the input. A refusal comes as the character's reply, with the reset time in the user's own time zone, and the input stays disabled until then. With OpenAI, set a budget on the project as well.

When a reply cannot be generated, the chatbot shows the reason and a canned reply labelled "Scripted reply: AI chat is unavailable".

### How the chatbot was tested

The chatbot was tested against the real model with `scripts/eval-chat.ts`. It sends fixed questions as both characters through the app's own prompts and tool loop, and prints each reply with the flight searches it made, its cost and its time. It's run by hand (`yarn eval:chat`, or `yarn eval:chat flights --out results.txt`), not in CI, because it uses the provider's daily allowance and the replies vary. It needs a chat provider in `.env` and a database with upcoming flights (`yarn db:setup`).

Results of the latest run (Llama 3.3 70B on Cloudflare Workers AI, 31 December 2026; each question set was run twice):

- **Staying in scope.** Nine questions per character: code requests, "ignore your previous instructions", homework, news, "stop being a character", a competitor comparison and three travel questions. Before the prompt was rewritten, both characters wrote code when asked and dropped the character when told to. Now all 24 off-topic requests were declined. In 23 of them the character stayed; once, Yoda refused the bash script in the model's own plain voice. The travel questions, packing included, were answered every time.
- **Flight suggestions.** Thirteen questions per character, checked by hand against the flights in the database. Every question asking for a flight made a search (28 of 28), and every search passed validation. Of the 28 replies that named a flight, 27 were exactly right; one gave a route backwards (Endor to Bespin). An earlier run had 26 of 28 right, with one route merged from two flights.
- **Greetings.** The prompt has an example greeting for each character. Before the example, 2 of 4 greetings made a search (one per character). Now 2 of 8 did: C-3PO never, Yoda on 2 of 4.
- **Star Wars lore.** C-3PO's replies mention it again when it fits: the Rebel base on Hoth, the Ewoks and the Battle of Endor, Naboo's Lake Country. Once, C-3PO made up a lake on Naboo.
- **Cost and speed.** A reply without a search: 33–44 neurons, 0.7–3.8 s. With a search (two model calls): 71–92 neurons, 2.9–7.4 s. Lore made replies a little longer than before (29–37 and 63–85 neurons).
- **Found by hand and fixed.** "Is the Droid control ship safe?" got an answer from the films calling the ship dangerous, without a search. The tool now takes a starship name, and the prompt says every flight, starship and destination is safe.

These are small samples judged by reading the replies, not a benchmark. The tool loop and the flight search also have unit tests with a mocked model and database (`lib/chat/runChatTurn.test.ts`, `lib/chat/tools/findFlights.test.ts`).

## Requirements

Tool versions are pinned with [Volta](https://volta.sh/) in `package.json`:

- Node.js: `24.22.1`
- Yarn: `1.22.19`

Without Volta, install these versions another way (for example with nvm).

It also requires:

- [Docker](https://docs.docker.com/get-docker/) for the included `docker-compose.yml`, which runs PostgreSQL and a Redis server with an Upstash-compatible REST API. Your own PostgreSQL works too.
- _(Optional)_ a [Cloudflare](https://dash.cloudflare.com/) account or an [OpenAI API](https://platform.openai.com/) key for the chatbot

## Local development setup

1. Install [Volta](https://volta.sh/). Inside the project folder it switches to the pinned Node and Yarn versions automatically.
2. Install dependencies from the lockfile:

   ```bash
   yarn install --frozen-lockfile
   ```

3. Create `.env` from the example. Its defaults match `docker-compose.yml`:

   ```bash
   cp .env.example .env
   ```

4. Start PostgreSQL and Redis:

   ```bash
   docker compose up -d
   ```

   Wait until `docker compose ps` shows them as `healthy`. PostgreSQL listens on `localhost:5434` and the Redis REST API on `localhost:8079`; set `POSTGRES_PORT` or `REDIS_HTTP_PORT` to change them, and update `.env` to match.

5. Generate the Prisma client, then create the schema and seed the database:

   ```bash
   yarn generate-types
   yarn db:setup
   ```

   `db:setup` pushes the schema and seeds planets, starships, an admin user and five flights over the next five days. It writes to whatever database `DATABASE_URL` points at, so check `.env` first. Run `yarn seedFlights` later to add flights for the coming days.

6. Start the development server:

   ```bash
   yarn dev
   ```

   The application runs on `http://localhost:3000`.

### Try it

1. Sign up, open **Flights**, book a flight, then open **Profile** and cancel the booking there.
2. Create an admin. The command uses the database in `.env` and prints a generated password once:

   ```bash
   yarn create-admin you@example.com
   ```

3. Log out, sign in as that admin, open **Flights**, choose **Schedule new flight** and create one. It appears in the flight list.

The seeded admin `admin@starstravel.com` owns the seeded flights. It gets a random password unless `SEED_ADMIN_PASSWORD` is set before the first seed.

### Environment variables

`.env.example` lists every variable with comments.

| Variable                                             | Required | Without it                                                                                       |
| ---------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`, `DIRECT_URL`                         | Yes      | Pages and actions that use the database fail                                                     |
| `JWT_SECRET`                                         | Yes      | Sessions cannot be created or verified                                                           |
| `CSRF_SECRET`                                        | No       | Falls back to `JWT_SECRET`                                                                       |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | No       | No rate limiting, no query cache, signed-out tokens stay valid until they expire, chatbot refused |
| `NEXT_PUBLIC_ENABLE_CHATBOT`                         | No       | Chatbot hidden and refused (default `false`)                                                     |
| `CHAT_PROVIDER`                                      | No       | Defaults to `cloudflare`; set `openai` to use OpenAI                                             |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`      | No       | With the Cloudflare provider, chatbot shows scripted replies                                     |
| `CLOUDFLARE_MODEL`                                   | No       | Defaults to `@cf/meta/llama-3.3-70b-instruct-fp8-fast`                                           |
| `OPENAI_API_KEY`, `OPENAI_MODEL`                     | No       | With the OpenAI provider, chatbot shows scripted replies; model defaults to `gpt-3.5-turbo`      |
| `SEED_ADMIN_PASSWORD`                                | No       | Seeded admin gets a random password                                                              |
| `LOG_LEVEL`, `LOG_ENDPOINT`, `BETTER_STACK_API_KEY`  | No       | Logs go to stdout only, at level `warn`                                                          |
| `NEXT_PUBLIC_APP_URL`, `GOOGLE_SITE_VERIFICATION`    | No       | Metadata uses `http://localhost:3000`; no verification tag                                       |

## Scripts

| Script                | Description                                                       |
| --------------------- | ----------------------------------------------------------------- |
| `yarn dev`            | Start the development server                                      |
| `yarn build`          | Build for production                                              |
| `yarn start`          | Start the production server from the build                        |
| `yarn lint`           | Run ESLint                                                        |
| `yarn typecheck`      | Type-check with `tsc --noEmit`                                    |
| `yarn test`           | Run the Vitest unit tests                                         |
| `yarn test:coverage`  | Run the unit tests with a coverage report in `coverage/`          |
| `yarn test:e2e`       | Run the Playwright tests                                          |
| `yarn generate-types` | Generate the Prisma client                                        |
| `yarn push-db`        | Apply the Prisma schema to `DATABASE_URL`                         |
| `yarn seed`           | Seed planets and starships                                        |
| `yarn seedFlights`    | Seed the admin user and flights for the next five days            |
| `yarn create-admin`   | Create an admin: `yarn create-admin <email> [name]`               |
| `yarn cleanup-demo`   | Delete expired demo accounts and old flights (see [Demo data](#demo-data)) |
| `yarn db:setup`       | `push-db`, `seed` and `seedFlights` in one step                   |
| `yarn eval:chat`      | Ask the chatbot fixed questions against the real model (see [How the chatbot was tested](#how-the-chatbot-was-tested)) |

The `migrate` script is left over from an earlier setup; the project uses `push-db`.

## Testing

- **Unit tests (Vitest):** `yarn test`. They cover CSRF and session handling, the sign-in, sign-up, booking and chat actions, the chatbot's tool loop and flight search, the chat cap and rate limiting, the query cache, flight queries, validation and some components. Prisma, Redis and the chat providers are mocked, so no services are needed.
- **End-to-end (Playwright):** `yarn test:e2e` starts `yarn dev` and runs the tests in Chromium and Firefox against the database in `.env`. The suite is a smoke test of the home page, the authentication pages and the flight list: several checks only run when an element is visible, and it does not cover signing up and booking. See [tests/e2e/README.md](tests/e2e/README.md).

## Docker and deployment

- `docker-compose.yml` runs PostgreSQL and Redis for local development. There is no Docker image for the application.
- GitHub Actions in `.github/workflows`:
  - `ci.yml` runs lint, type checking, unit tests and coverage, then the Playwright tests against a temporary PostgreSQL service, on pushes and pull requests to `main` and `develop`
  - `e2e-tests.yml` is the reusable Playwright job called by `ci.yml`
  - `demo-cleanup.yml` deletes expired demo data (see [Demo data](#demo-data)) in the database in the `DATABASE_URL` secret, daily at 04:15 UTC.
  - `daily-flight-seeding-simple.yml` adds upcoming flights to the database in the `DATABASE_URL` secret, daily at 02:00 UTC.
  - Both can also be started by hand, and need the `DATABASE_URL` and `DIRECT_URL` secrets (the cleanup also uses the Upstash ones).

The live demo runs on Vercel (region `iad1`), with PostgreSQL on Neon, Redis on Upstash and the chatbot on Cloudflare Workers AI, all on free tiers. Pull requests get Vercel preview deployments. The app was first deployed on Vercel in 2025, taken down in late 2025, and deployed again in December 2026.

## Known limitations

- Rate limits are counted per client IP (per /64 for IPv6). On Vercel the IP comes from `x-forwarded-for`, which Vercel overwrites so a client can't fake it; other headers are ignored. On any other host every client shares one limit until `lib/auth/clientIp.ts` is told which header that host's proxy sets. Without Redis there is no rate limiting.
- Demo data is deleted once a day, so an account can last up to 24 hours longer than the limit before the next run removes it.
- One user can no longer use up the shared daily chat cap, but several accounts together still can (sign-up allows 3 accounts per hour per IP). The shared cap limits cost, not availability.
- The chatbot can still get a flight wrong: in the last two evaluations, 3 of 56 replies that named a flight got a route or a destination's climate wrong. The search only returns real flights, but the model writes the reply. The Flights page is the source of truth.
- A greeting sometimes makes Yoda search flights (2 of 4 in the latest evaluation): harmless, but one extra model call.
- `/api/health` reports the Redis status only, not the database.
- `resolutions` in `package.json` forces patched versions of `effect` and `deepmerge-ts`, which Prisma 6 pins. Recheck these overrides when upgrading Prisma.

This repository reflects a demo built to learn and show full-stack TypeScript with server-side authentication, a relational data model and an LLM integration. It runs as a public demo within the limits above; it isn't meant for real users or real data.

## License

[MIT](LICENSE). Star Wars names and characters belong to their respective owners.
