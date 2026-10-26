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

## Trust Proxy Configuration and Observed Render Chain

### 1. Observed Proxy Chain on Render
Real request headers inspected on the live Render web service demonstrated the following chain for incoming client requests:
- `x-forwarded-for`: `"<client ip>, <Cloudflare ip 162.158.x.x or 172.69.x.x>, <Render internal 10.x.x.x>"`
- `cf-connecting-ip` and `true-client-ip`: both equal `<client ip>`
- Socket peer (`req.socket.remoteAddress`): `::1` (local proxy/sidecar, not in the `X-Forwarded-For` header)

Thus, the chain from the Node.js application outward consists of:
1. Local proxy (socket peer `::1`, hop index 0 from application perspective)
2. Render load balancer (rightmost `X-Forwarded-For` entry, `10.x.x.x`, hop index 1)
3. Cloudflare edge (middle `X-Forwarded-For` entry, `162.158.x.x` or `172.69.x.x`, hop index 2)
4. The client (fourth address from the right, hop index 3 / untrusted boundary)

### 2. Value Selected: `app.set('trust proxy', 3)`
Setting Express `trust proxy` to `3` instructs `proxy-addr` to trust exactly 3 hops backward from the socket:
- Hop 0: `::1` (local socket peer)
- Hop 1: `10.x.x.x` (Render load balancer)
- Hop 2: `162.158.x.x` / `172.69.x.x` (Cloudflare edge proxy)

Express evaluates the first untrusted address (hop 3) as `req.ip`, which resolves cleanly to the real client IP. Any additional addresses prepended on the left by an attacker attempting IP spoofing are ignored by `proxy-addr` once the first untrusted boundary is reached. Furthermore, requests arriving with no `X-Forwarded-For` header (such as internal Render health checks directly against the container socket) resolve safely to the socket address without crashing.

### 3. Why `trust proxy: 1` Is Wrong
With `app.set('trust proxy', 1)`, Express trusts only the socket peer (`::1`) and accepts the rightmost entry in `X-Forwarded-For` (`10.x.x.x`) as the client IP. Consequently, every user on the platform would resolve to Render's internal load balancer address, collapsing all client rate limits into a single shared bucket and creating a severe vulnerability where one user's traffic locks out all users across the system.

### 4. Alternatives Considered and Rejected
1. **Trusting specific IP subnets (e.g. Cloudflare IP ranges and Render CIDRs):**
   - *Rejected:* Cloudflare IP blocks occasionally change, and Render internal IP assignments are dynamic. Hard-coding or maintaining static IP CIDR lists risks breaking client IP resolution during infrastructure changes or maintenance.
2. **Reading `cf-connecting-ip` or `true-client-ip` directly:**
   - *Rejected:* Bypasses Express's built-in `req.ip` resolution and would fail or crash on direct container traffic (such as internal Render health checks or direct dev/test requests) that lack Cloudflare headers. Using standard Express `trust proxy` keeps rate limiters, logging, and middleware uniform.

### 5. Remaining Post-Deploy Verification
- Each request log line includes a `clientIp` field populated from `req.ip`.
- **Action upon first deployment to Render:** Confirm in the Render log viewer that the `clientIp` log field matches the author's actual public IP address.
- If Render ever modifies its infrastructure, proxy architecture, or load balancer hop count, this setting must be revisited immediately.

## Accepted limitations
The response time of magic link and password reset requests differs slightly between known and unknown emails because known emails perform database writes (one-time token generation and storage) and queue operations before responding, whereas unknown emails return immediately without database writes. This trade-off is accepted for this project to keep Milestone 1 focused; the noted mitigation for a future iteration is to defer the existence check and token creation entirely into the asynchronous background job.

## Follow-ups for the end-of-Milestone-1 audit
- **(a) FR-AUTH-04 wording**: The Redis revocation TTL is the access token lifetime plus a 60-second skew (`REVOKED_SESSION_TTL_SECONDS = 960` seconds).
- **(b) FR-AUTH-03 acceptance criterion**: Add an acceptance criterion specifying that unknown, expired, and revoked-session refresh tokens all return the same generic `401 UNAUTHENTICATED` with message `"Invalid or expired refresh token"`.
- **(c) Audit headers**: The "audited against" headers in `AGENTS.md` and the rules files in `.agents/rules/` must be updated once at the conclusion of Milestone 1.
- **(d) Push token removal on logout**: Logout removing the device push token (`FR-PUSH-01`) is pending until the push token / `devices` table exists in Milestone 4.


