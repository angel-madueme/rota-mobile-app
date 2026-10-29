# Rota

Rota is a shift scheduling mobile app for small teams such as restaurants, clinics, and retail stores.

## Local Setup

### Prerequisites
- Node.js (v24.16.0)
- Native PostgreSQL on Windows (running on port 5433 with databases `rota_global`, `rota_shard_0`, `rota_shard_1`)
- Redis in WSL2 (Ubuntu) on `localhost:6379`

### Starting Redis in WSL2
After a PC restart, open Ubuntu and run:
```bash
sudo service redis-server start
```

Before running the server, verify Redis connectivity and functionality:
```bash
npm --prefix server run redis:check
```

## Development

Run all typechecks, linting, and tests across the monorepo:

```bash
npm run check
```

## Documentation

- [API Contract (Milestone 1)](docs/API-CONTRACT.md): As-built specification for authentication, health probe, and landing routes.
