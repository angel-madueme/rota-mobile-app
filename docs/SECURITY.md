# Security Architecture

## Revocation trade-off

### 1. How Session Revocation Works
When a user logs out of a single device (`POST /auth/logout`), logs out of all devices (`POST /auth/logout-all`), or undergoes a password reset, the affected sessions are immediately marked as revoked (`revokedAt = now`) in the primary PostgreSQL database. Because access tokens are stateless short-lived JWTs (15-minute lifetime), the server writes each revoked session ID (`sid`) to Redis under the key `revoked:session:<sid>` with a TTL of 16 minutes (`REVOKED_SESSION_TTL_SECONDS = 960` seconds, equal to the 15-minute access token lifetime plus a 60-second clock skew).

On every authenticated request, the authentication middleware (`requireAuth`) verifies the JWT signature and checks Redis for `revoked:session:<sid>`. If the key exists, the token is immediately rejected with HTTP status `401 UNAUTHENTICATED`, preventing revoked sessions from continuing to use unexpired access tokens.

### 2. Failure Mode and Redis Persistence Trade-Off
Render's free Key Value instance (and in-memory Redis instances without persistent disk AOF/RDB) has no disk persistence. Consequently:
- **Redis Restart / Cache Flush**: If the Redis instance restarts, its in-memory keys are emptied. Any access token revoked within the preceding 15 minutes could theoretically be accepted by signature until its natural 15-minute expiry, after which it expires unconditionally.
- **Redis Downtime / Unreachable**: When Redis is down or unreachable during the middleware's revocation check, the authentication middleware fails open for valid JWT signatures and logs a structured warning with event `DEGRADED_AUTH` (strictly without logging raw tokens).

### 3. PRD Acceptance
This trade-off is explicitly documented and accepted by PRD Section 8.1 FR-AUTH-04:
> "If Redis is unavailable, the middleware accepts valid-signature tokens and logs a `DEGRADED_AUTH` warning. This trade-off is documented in `SECURITY.md`."

The refresh path always remains strictly blocked regardless of Redis state because refresh token rotation and family validation execute atomically against the primary PostgreSQL database.
