# Quantam Puls Backend (TypeScript + Fastify + Drizzle)

High-performance TypeScript backend created as a standalone project outside the Python/FastAPI repo (`D:\Bhagyasri\quantam-puls\backend`).

## Tech Stack

- **Language:** TypeScript (`strict: true`, ESM)
- **Runtime:** Node.js `>=22`
- **Framework:** Fastify v5 + `@fastify/cors` + `@fastify/helmet` + `@fastify/websocket`
- **Database:** PostgreSQL — **Neon** (present / free dev & MVP) → **AWS RDS PostgreSQL** (production, zero code changes)
- **ORM:** Drizzle ORM (`drizzle-orm/node-postgres` + `pg.Pool`)
- **Live Data:** Raw WebSockets (`/ws/market`) with coalesced delta broadcasts (`100ms` default)
- **Cache & Messaging (now):** Redis (`ioredis`) — session cache, login rate limits, instrument cache, Pub/Sub & Streams
- **Future Messaging:** Apache Kafka seam via `src/events/` (`EVENT_BUS=redis` now → `EVENT_BUS=kafka` later)

## Project Structure

```text
quantam-puls-backend-ts/
  src/
    app.ts                    # Fastify setup + first-half URL prefixes (/api/auth, /api/brokers, etc.)
    server.ts                 # Startup, DB/Redis check & graceful shutdown
    config/                   # env.ts, db.ts (Neon/AWS RDS), redis.ts, logger.ts, keys.ts
    models/                   # One *Model.ts per table + enums.ts, index.ts, seed.ts
    controllers/              # *Controller.ts (named exports: register, login, protect, etc.)
    services/                 # *Service.ts (business logic, slicing, IV solver, optionChain store)
    routes/                   # *Routes.ts (export default router; second-half paths only)
    middleware/               # authMiddleware.ts, errorMiddleware.ts
    socket/                   # socket.ts, types.ts (WebSocket gateway for /ws/market)
    uploads/                  # Broker CSVs, instrument masters, user uploads (.gitkeep tracked)
    utils/                    # appError.ts, response.ts, crypto.ts, jwt.ts, time.ts
    integrations/brokers/     # Multi-broker adapters (kotak, dhan, zerodha, ashlar)
    events/                   # redisPublisher.ts now; kafkaPublisher.ts seam for future Kafka
  tests/                      # Vitest unit & Fastify inject tests
```

## Quick Start

```powershell
Set-Location D:\Bhagyasri\quantam-puls-backend-ts
Copy-Item .env.example .env
npm install
```

### 1. Database Setup

#### Option A: Neon PostgreSQL (Now — `$0`)
1. Create a free project on [Neon](https://neon.tech) and copy the pooled connection string.
2. Update `.env`:
   ```env
   DATABASE_URL=postgresql://USER:PASSWORD@ep-xxx-pooler.<region>.aws.neon.tech/quantam_puls?sslmode=require
   DB_SSL_MODE=require
   DB_SSL_CA_PATH=
   ```

#### Option B: AWS RDS PostgreSQL (Production)
No code changes required — only update `.env`:
```env
DATABASE_URL=postgresql://USER:PASSWORD@your-db.ap-south-1.rds.amazonaws.com:5432/quantam_puls?sslmode=verify-full
DB_SSL_MODE=verify-full
DB_SSL_CA_PATH=/path/to/global-bundle.pem
DB_POOL_MIN=5
DB_POOL_MAX=20
```

#### Option C: Local Docker (Postgres + Redis)
```powershell
docker compose up -d
```

### 2. Push Schema & Seed Brokers

```powershell
npm run db:generate
npm run db:migrate
# or for quick dev iteration: npm run db:push
npm run db:seed
```

### 3. Run & Verify

```powershell
npm run dev       # http://127.0.0.1:8080/api/health
npm run typecheck
npm run build
npm test
```

## API & WebSocket Endpoints

| Method / Proto | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Liveness probe |
| `GET` | `/api/ready` | PostgreSQL + Redis readiness probe |
| `POST` | `/api/auth/register` | Register user & initialize paper wallet |
| `POST` | `/api/auth/login` | Login with Redis rate-limit + cached session |
| `POST` | `/api/auth/logout` | Revoke session & evict cache |
| `GET` | `/api/auth/me` | Current session info |
| `GET/PATCH` | `/api/users/me` | Profile load/update |
| `GET` | `/api/brokers/providers` | Registered multi-broker metadata (`kotak`, `dhan`, `zerodha`, `ashlar`) |
| `GET/POST` | `/api/brokers/accounts` | List / save encrypted multi-broker accounts (AES-256-GCM) |
| `POST` | `/api/brokers/accounts/:accountId/default` | Atomically switch default broker |
| `DELETE` | `/api/brokers/accounts/:accountId` | Remove broker account |
| `GET` | `/api/instruments/expiries` | Expiries (Redis cache-aside → Postgres) |
| `GET` | `/api/instruments/strikes` | Strikes (Redis cache-aside → Postgres) |
| `GET/PUT` | `/api/risk/settings` | Risk settings per mode (`PAPER`/`LIVE`) |
| `GET` | `/api/wallet` | Paper wallet balance & recent ledger |
| `GET` | `/api/orders/split/calculate` | Order freeze-limit slicing calculator |
| `POST` | `/api/orders/split/place` | Idempotent atomic paper split order placement |
| `WS` | `/ws/market` | Live option-chain snapshot & delta stream |

### WebSocket Protocol (`/ws/market`)
1. Send `{"type":"auth","token":"<JWT>"}` within `WS_AUTH_TIMEOUT_MS`.
2. Send `{"type":"subscribe_chain","symbol":"NIFTY","expiry":"2026-12-31"}`.
3. Receive `chain_snapshot` followed by coalesced `chain_delta` broadcasts every `OPTION_CHAIN_FLUSH_MS`.

## Kafka Migration Roadmap
All order and market tick events flow through [`EventPublisher`](src/events/publisher.ts). Currently wired to [`RedisEventPublisher`](src/events/redisPublisher.ts) (Pub/Sub + Streams). When you're ready for Apache Kafka:
1. Install `kafkajs` (or `@confluentinc/kafka-javascript`).
2. Complete [`KafkaEventPublisher`](src/events/kafkaPublisher.ts).
3. Set `EVENT_BUS=kafka` and `KAFKA_BROKERS=...` in `.env`.
