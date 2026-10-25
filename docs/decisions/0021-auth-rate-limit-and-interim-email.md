# 0021: Auth Rate Limiter Fail-Closed Policy and Milestone 1 Interim Email Dispatcher

Status: accepted
Date: 2026-10-24

## Problem

1. **Rate Limiting Failure Mode**: Rule N-12 and PRD Section 12.5 define Redis-backed rate limiting. When Redis becomes unreachable or degraded, the system must decide whether to allow requests through ("fail-open") or reject them ("fail-closed"). PRD Section 12.5 and security rule 6 define fail-closed behavior for login, reset, and payment routes, but the exact fail policy for other auth routes (sign-up, magic link) needs explicit alignment to protect against credential brute-forcing and email inbox flooding.
2. **Asynchronous Email in Milestone 1**: Rule N-11 mandates that email sends run in background jobs on an emails queue and never inside the HTTP request that triggered them. However, PRD Section 18 schedules BullMQ for Milestone 4 (M4: "Settings, push, jobs"). Milestone 1 requires sending verification links, magic links, and password reset emails asynchronously without premature dependency overhead or violating Rule N-11.

## Decisions

### 1. Fail-Closed Rate Limiting for All Auth Entry Endpoints
When Redis is unavailable or returns an error:
- Authentication entry routes—**login**, **magic link request**, **password reset request**, and **sign-up**—**fail closed** with HTTP status `503 Service Unavailable` (`code: INTERNAL`, message: `"Service temporarily unavailable"`).
- Non-credentialed, general routes (e.g. general IP rate limit on step 4 of middleware pipeline) **fail open**, allowing legitimate traffic through while logging a structured warning.

### 2. Interim In-Process Asynchronous Email Dispatcher for Milestone 1
In Milestone 1, email delivery is handled by an in-process asynchronous dispatcher (`EmailQueue`) backed by Node's event loop (`EventEmitter` / `setImmediate`), adhering to the exact `.add(jobName, data)` method signature that BullMQ will expose in Milestone 4:
- The HTTP handler enqueues the job via `emailQueue.add('send-email', { to, template, data })` and immediately responds to the client without awaiting SMTP transport.
- The in-process worker dispatches the email via Nodemailer over SMTP.
- BullMQ replaces this interim dispatcher in Milestone 4 with zero changes to call sites or job handler signatures.

## Why

- **Security & Abuse Prevention**: Failing open on credentialed routes (login, magic link, password reset, sign-up) during Redis degradation would expose the system to unlimited brute-force password guessing, token generation abuse, and victim inbox flooding. Failing closed preserves security at the expense of temporary service unavailability for auth actions.
- **Rule N-11 Compliance without Premature Scope**: An in-process asynchronous dispatcher keeps email delivery decoupled from HTTP latency in Milestone 1, ensuring SMTP network delays or Brevo relay hiccups never block API response times or leak timing cues.

## Limits of Interim Email Dispatcher

- **No Retries**: The interim dispatcher executes delivery once. If the SMTP relay fails, the job is not retried with exponential backoff (retry queues arrive with BullMQ in Milestone 4).
- **Jobs Lost on Restart**: In-process jobs queued in memory are lost if the server process restarts or spins down before execution.
- **Privacy & Logging**: Delivery errors and queue events are logged with structured context but **strictly without plain tokens or full email addresses** (e.g. logging recipient domain or masked identifier, and token hash or token type only).

## Consequences

- All auth endpoint rate limiters in `server/src/middleware/rateLimit.ts` configure `failClosed: true`.
- Milestone 1 email service introduces an interim queue matching BullMQ's `.add()` contract.
- Milestone 4 replaces the internal in-process event emitter with BullMQ and Redis-backed job persistence and exponential retry logic.

## Provisional Trust Proxy Setting

`app.set('trust proxy', 1)` is provisional. It must be verified against real request headers on Render before this branch merges to main.

> **TODO (Test Note)**: Before merging `milestone-1-auth` to `main`, verify the following three request headers on the live Render environment:
> 1. `x-forwarded-for`: Verify the client IP placement and proxy hop count added by Render's load balancer.
> 2. `x-forwarded-proto`: Verify that `https` protocol evaluation matches behind TLS termination.
> 3. `cf-ray`: Verify that the Cloudflare edge trace header is received intact and does not affect the proxy chain.

