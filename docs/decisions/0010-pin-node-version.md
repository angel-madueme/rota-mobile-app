# 0010: Pin Node.js Version

Status: accepted
Date: 2026-10-19

## Problem
Inconsistent Node.js versions cause subtle runtime, crypto, and module resolution issues.

## Options considered
1. Unpinned floating Node version.
2. Pinned active verified Node runtime.

## Choice
Pin Node.js to `v24.16.0`.

## Why
`v24.16.0` is the active verified runtime on Angel's Windows system, fully supporting NodeNext modules, built-in crypto, and native ES modules.

## Consequences
Local environments and deployment targets must use Node.js 24.x.
