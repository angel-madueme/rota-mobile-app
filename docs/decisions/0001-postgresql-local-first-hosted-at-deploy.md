# 0001: PostgreSQL Local First and Hosted at Deploy
Status: accepted
Date: 2026-10-18

## Problem
The backend requires three PostgreSQL databases (`rota_global`, `rota_shard_0`, `rota_shard_1`). The brief requires PostgreSQL but names no provider; Neon was an assumption.

## Options considered
1. Neon hosted databases during development.
2. Native local PostgreSQL for development and tests, hosted provider chosen at deploy.
3. Dockerized PostgreSQL locally.

## Choice
Native local PostgreSQL on Windows for dev and test (three databases on one instance). Local Redis: WSL2 redis-server on localhost:6379. To be verified in M0. Hosted database chosen at deploy (Render PostgreSQL free tier candidate). Neon is dropped.

## Why
Native Windows PostgreSQL eliminates external network dependencies, branch limits, and Docker overhead. Connection string structure (pooled for app, direct for migrations) is preserved.

## Consequences
Dev and CI connect to localhost. At deploy, verify if one hosted instance can hold three databases.
