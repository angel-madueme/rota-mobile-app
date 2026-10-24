# Learning Log

## The Explain-Back Rule

This log follows the explain-back rule from the graduation brief (Task A / SH-12): after an AI coding assistant helps build something, close the chat and write a short paragraph in your own words.

These entries are written by Angel only. Do not write any answer text for her.

---

## S1: Flutterwave test payments and webhooks (decision 0015)

Date: 

### What did I build, in plain words?

### Why this way and not another?

### What would break, and how would I find out?

---

## S4: Sharding with two databases (decision 0014)

Date: 

### What did I build, in plain words?

### Why this way and not another?

### What would break, and how would I find out?

---

## Redis connection and tests (M0-3)

Date: 

### What did I build, in plain words?

### Why this way and not another?

### What would break, and how would I find out?

---

## S2: Push notifications with Expo and FCM (decision 0016)

Date: 

### What did I build, in plain words?

### Why this way and not another?

### What would break, and how would I find out?

---

## S3: Emailed link opens the app (decision 0017)

Date: 

### What did I build, in plain words?

### Why this way and not another?

### What would break, and how would I find out?

---

## Deploy preparation and hosting choice (decision 0018)

Date: 2026-10-24

### What did I build, in plain words?

Rota's server is now online. The API runs on Render's free plan in Frankfurt. The data lives in three Neon databases in Frankfurt: one global database and two shards. Redis runs on Render's Key Value service, in the same region, so the server reaches it over a private connection.

The database tables were created by running the migrations once, from my own computer, against Neon. The migration script shows the host and database name for each of the three targets and waits for a yes, so it cannot quietly run against the wrong place. A health page at `/api/v1/health` checks all three databases and Redis, and it returns "ok" only when every one of them answers.

### Why this way and not another?

For the database, Render's free Postgres expires after 30 days, and Supabase's free plan pauses after a week of low activity and hides extra databases from its dashboard. Neon has no time limit, lets one project hold several databases, and suspends when idle, which is fine for a project at this stage. That made it the best fit for three databases.

For the API, Vercel runs short serverless functions, but Rota's server needs to stay running because later milestones add background jobs and scheduled work. Render runs a normal server, so it fits.

The running server uses Neon's pooled address, which shares database connections between many requests. Migrations use the direct address, because Prisma's migration commands need a direct connection to change the database structure.

### What would break, and how would I find out?

Putting Rota online taught me that a passing build does not mean a working app. The build succeeded, but the server crashed on start with a "module not found" error.

The cause was Prisma. It generates its database client into `src/generated`, and the TypeScript compiler only builds `.ts` files, so the built `dist` folder never got the client. Locally I only ever ran the tests and the build, never the built output itself.

The fix copies the generated client into `dist` after the build, and a check now fails the build if it is missing. Lesson: test the thing you ship.

Render's free server also sleeps after 15 idle minutes, even with health checks running. The first request then takes about a minute, and background jobs won't run while it sleeps. That must be planned before the job work in Milestone 4. Render's free Redis also loses its data when it restarts, which starts to matter when the job queue moves into it.

To find problems, I would look at the health page first, then Render's Logs and Events, and Neon's Monitoring page for database activity.
## Interview questions I can now answer

- Why cursor pagination over offset: 
- A Staff user calling delete shift with Postman: 
- A stolen access token: 
- The proration calculation for adding 3 seats with 12 days left: 
- The same webhook three times: 
- Quiet hours changed offline on two devices: 
- Why team_id as shard key: 
- Why push is sent from a job instead of the request: 
