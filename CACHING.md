# Query caching

Design notes for the optional Redis cache in front of a few Prisma queries.
The effect on performance has not been measured.

## How it works

- `lib/cache/databaseCache.ts`: `withCache(key, queryFn, options)` reads the key
  from Redis, runs the query on a miss and stores the result with a TTL. Values go
  through `@upstash/redis`, which stores them as JSON, so dates come back as ISO
  strings and are turned back into `Date`s by the callers.
- `lib/cache/secureCache.ts`: thin wrappers that build the key.
  - `cachePublic(key, …)` → `db:{key}`
  - `cacheForUser(userId, key, …)` → `db:user:{userId}:{key}`

  The user ID comes from the caller, which takes it from the verified session
  (`getSession()`). The cache itself does no authentication; it only keeps each
  user's entries under separate keys.
- Without `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`, `withCache` runs the
  query directly. If Redis is configured but a read or write fails, the error is
  logged and the query result is still returned. There is no retry.

## What is cached

| Data | Key | TTL | Used by |
|---|---|---|---|
| All flights | `flights:all:{filter}` | 5 min | `/flights` |
| Upcoming flights | `flights:current:{filter}` | 3 min | departures / arrivals |
| Current user + booking IDs | `user:profile:{userId}` (per user) | 10 min | `getCurrentUser()` |
| Chat conversation | `chat:conversation:{userId}:{character}` (per user) | 1 min | chatbot |

TTLs live in `CACHE_CONFIG` in `lib/cache/secureCache.ts`.

## Invalidation

`CacheInvalidation` deletes matching keys with `SCAN` + `DEL`:

- creating, booking or cancelling a flight clears every `flights:*` entry;
- booking or cancelling also clears all of that user's entries;
- sending a chat message clears that user's `chat:*` entries.

Anything changed outside these actions (for example the seed scripts) shows up
when the TTL expires.

## Not cached

Passwords, tokens and the per-user flight lists on `/profile`
(`getFlightsByUser`, always read from the database).
