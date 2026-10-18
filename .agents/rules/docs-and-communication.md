# Rule: Docs and communication

| | |
|---|---|
| Version | 1.0 (audited against PRD v1.1 and AGENTS.md v1.1) |
| Applies when | You write or update any document, a README section, a diagram, a report, a PR description, or when you talk to Angel |
| PRD requirements | FR-DEL-01 to 08, FR-STATE-03, FR-SEC-06, FR-SYS-01 to 09 (doc parts), FR-BILL-09, FR-ENG-04, FR-ENG-05 |
| AGENTS.md rules | N-17, N-19, sections 6, 14, 17 |

---

## 1. Who writes what

| File | Author | Notes |
|---|---|---|
| `README.md` | You write, Angel approves | Top section is part of the graded delivery |
| `docs/ARCHITECTURE.md` | You, from real results | |
| `docs/STATE.md` | You, from real results | |
| `docs/SECURITY.md` | You, from real results | |
| `docs/SHARDING.md` | You, from real results | |
| `docs/test-results.md` | You, from **real test output** | Never hand-typed numbers |
| `docs/load-test-report.md` | You, from **real k6 output** | |
| `docs/decisions/*` | You write, Angel approves | |
| Architecture diagram | You (Mermaid or Excalidraw, committed) | |
| `docs/LEARNING-LOG.md` | **Angel only** | N-19 |
| LinkedIn post, demo script, demo video | **Angel only** | N-19 |
| `docs/PRD.md`, `AGENTS.md`, rules, skills | Angel approves every change | |
| `docs/design-system/` | Angel | |

---

## 2. What each document must contain

### 2.1 `README.md` (FR-DEL-01, FR-BILL-09)

Top of the README, in this order: a one-line description, a GIF of the app, the Android build download link, the demo video link. (Angel supplies the GIF, links, and video. Leave clearly marked placeholders until he does. Do not invent links.)

Then: what Rota is, the stack, how to run each part on Windows, env setup (`.env.example`), scripts, links to the docs.

**App store billing section (FR-BILL-09):** how Apple and Google in-app purchase rules would affect Rota in production, and why the app uses the provider checkout in test mode. **Angel verifies current store policy before this is written**, because the rules change and treat business-to-business subscriptions differently from consumer ones. Do not write policy from memory. Ask Angel, or draft with clear "to verify" markers.

### 2.2 `docs/ARCHITECTURE.md` (FR-SYS-01 to 09)

One short section per item, each with the choice, the reason, and the proof (a test, a log, a report):

1. **Connection pooling:** the Little's law calculation, measured numbers from the load test, the chosen `connection_limit`, and the arithmetic that total possible connections stay under the database cap.
2. **Read and write routing:** what is routed where, read-your-own-writes, what changes in production if there is a real replica.
3. **Sharding:** short summary and a link to `SHARDING.md`.
4. **Caching:** the cache table (key, TTL, invalidation), the version counter, and the **never-cached list** with reasons.
5. **Rate limiting:** the limits table, Redis, failure modes (fail closed vs open) and why.
6. **Background jobs:** queues, retries, failed set, reconciler, workers in the web process, and the **free-tier spin-down trade-off**.
7. **Idempotency:** keys and webhook event ids.
8. **Observability:** log fields, redaction, Sentry, and a **worked trace** answering "What happened to this user's payment at 3:14pm?" using real log lines from a test payment.
9. **Load testing:** a link to the report.
10. The cost of the per-request primary lookup for membership and team status (from the load test), and the first option if it is too slow.

Also: the architecture diagram (app, API, global DB, both shards, Redis, workers, Flutterwave, Expo push, email).

### 2.3 `docs/STATE.md` (FR-STATE-01 to 03, FR-SET-02)

Every important piece of data, where it lives (secure store, persisted query cache, in-memory query cache, Zustand, server), and why. The cache times chosen per query with reasons. Why Zustand. The settings conflict rule and its **weakness**. A reason for FlatList if it is used anywhere.

### 2.4 `docs/SECURITY.md` (FR-SEC-06)

The 8 threats with the control and a link to the test or code. The `EXPO_PUBLIC_` list with reasons. Deep-link hijacking. The Redis-down trade-offs (revocation fails open, login/reset/payment fail closed) and why. The accepted risks from PRD Appendix C.6.

### 2.5 `docs/SHARDING.md` (FR-SYS-03)

See `database-and-sharding.md` section 10.

### 2.6 `docs/test-results.md` and `docs/load-test-report.md`

Real output only. Include the command, the date, the environment, and the result. The load report states the environment honestly, unexpected findings, and what was changed.

### 2.7 Decision records

See `git-and-workflow.md` section 4.

### 2.8 Interview questions (FR-DEL-08)

Angel must be able to answer the eight interview questions (PRD Appendix B). Make sure the docs and tests back each answer. Do not write Angel's answers for him.

---

## 3. Writing style (every document)

- Plain language. Short sentences. Active voice. No filler.
- **No em dashes.** Use a comma, a colon, or a new sentence.
- Say what is true. If something is not verified, say "not verified". If a number did not come from a real run, do not write it.
- Explain the **why** for every choice, in one or two sentences.
- Use tables for comparisons and lists for steps. Keep headings meaningful.
- Define a term the first time you use it. Angel is new to mobile.
- Do not copy large parts of the PRD into docs. Link to the requirement id instead.
- Do not leave `TODO`, lorem ipsum, or invented placeholders. If something is waiting on Angel, mark it `WAITING ON ANGEL:` with exactly what is needed.

---

## 4. Talking to Angel

- Start every task with what you will build, which requirement ids it covers, and what you will not touch.
- Ask when unsure. If Angel is away, follow AGENTS.md 14.1: take the safest reading, write it at the top of the report, and stop only for decisions that cannot be undone. A good question is short, quotes the conflicting lines or options, and says which option you recommend and why. One question at a time when possible.
- Do not ask Angel to make a choice the PRD already made.
- When you stop, say exactly what you need to continue.
- Report format: AGENTS.md 14.3 (**Done**, **Requirements covered**, **Changed files**, **Commands run and results**, **How Angel can verify manually**, **Deviations**, **Questions and risks**).
- Be honest about failure. "It failed with this error" is a good report. A hidden failure is the worst report.
- Teach as you go: when you use something new (secure store, EAS, deep links, BullMQ, Lua scripts), explain it in two sentences. He must be able to explain every line in the interview.
- Give exact steps and exact values for anything Angel must do by hand, in PowerShell-friendly form.
- Never claim you ran something you did not run, or tested something on a device you cannot reach.

---

## 5. Reject if

- [ ] A document contains an invented number, link, trace, or test result.
- [ ] `test-results.md` or `load-test-report.md` was not generated from a real run.
- [ ] You wrote `LEARNING-LOG.md`, a post, a demo script, or an interview answer as if it were Angel's.
- [ ] `ARCHITECTURE.md` is missing any of items 1 to 10 in section 2.2, the never-cached list, or the worked trace.
- [ ] `STATE.md` lacks the settings conflict weakness or the cache time reasons.
- [ ] `SECURITY.md` has fewer than 8 threats, or a threat with no link to proof.
- [ ] The README store billing section was written from memory instead of verified policy.
- [ ] A document uses an em dash, a vague claim, or leaves a `TODO`.
- [ ] A PRD section was copied into a doc instead of referenced by id.
- [ ] A report hides a failure, skips a heading, or says "done" without proof.
- [ ] You asked Angel to decide something the PRD already decided.
