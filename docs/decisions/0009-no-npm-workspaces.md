# 0009: No npm Workspaces

Status: accepted
Date: 2026-10-19

## Problem
In a monorepo containing an Expo React Native mobile app and an Express backend, npm workspaces create symlinked hoisting. Metro and Expo tooling on Windows are fragile with symlinked workspace node_modules.

## Options considered
1. npm workspaces with root hoist.
2. Independent packages orchestrated from root via `npm --prefix`.

## Choice
No npm workspaces. Root `package.json` provides scripts (`check`, `typecheck`, `lint`, `test`, `format`) calling `app` and `server` via `npm --prefix`.

## Why
Prevents Metro bundler resolution errors on Windows. Keeps app and server dependencies completely isolated.

## Consequences
Dependencies are installed independently in `/app` and `/server`. Root scripts delegate via `npm --prefix`.
