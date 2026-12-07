# Support Agent

An AI customer-support agent for an online marketplace. Signed-in customers can track orders,
cancel them, get refunds, ask about policies and reach a person, and come back later to their
saved conversations.

**Live demo:** <https://support-agent-9yte.onrender.com>. Create an account to try it. It runs on
free tiers, so the first page load after a quiet spell takes about a minute.

- **Client** (`client/`): a mobile messenger in React 19, Vite, Tailwind CSS 4 and TanStack Query.
  It is phone-width only; on a larger screen it shows centered in a phone frame. Tabs: Home
  (recent orders, "Get help" on each), Messages and Help.
- **Server** (`server/`): Express 5 and MongoDB (Mongoose). Sessions are a JWT in an httpOnly
  cookie, passwords are hashed with bcrypt, and requests are rate limited.
- **AI**: any OpenAI-compatible chat API with tool calling. The default is
  [OpenRouter](https://openrouter.ai); a self-hosted model (Ollama, vLLM) works by changing one URL.
- **Toolchain**: [Vite+](https://viteplus.dev) (`vp`) in a pnpm workspace.

## How the agent works

The agent is a permission gate, escalation rules and an eval set around one model loop. It is
built on five principles:

- the simplest pattern that works, here a router followed by one tool-using loop;
- direct API calls with no framework;
- tools with narrow, hard-to-misuse arguments;
- stopping rules enforced in code;
- evals before adding complexity.

```
message ─► redact card numbers and OTPs
        ─► router: 1 LLM call → intent, wants a person?, language, sentiment
        ─► escalation rules (code) ───────────────────────────────► handoff to a person
        ─► agent loop: up to 6 LLM calls, tools picked by intent
             each tool call ─► permission gate (code) ─► orders, help center
             each finished check and the answer stream to the phone as they happen
        ─► reply, or a "Please confirm" card ─► POST /chat/confirm ─► code runs the action

"Talk to a person" (always in the header) ─► POST /chat/escalate ─► handoff, no LLM call
```

The model proposes and the code decides. Every rule below lives in code that a test exercises:

| Rule                                            | How it's handled                                                                                                                                                                                                                                                    | Where                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Identity comes from the session, never the chat | Every order query takes the signed-in user's id. Another customer's order looks like it doesn't exist.                                                                                                                                                              | `agent/tools.ts`                             |
| Amounts come from records                       | The refund tool has no amount argument. The price is read from the order.                                                                                                                                                                                           | `agent/tools.ts`                             |
| Confirmations are bound to the exact action     | Writes need a click on Confirm. The token hashes user, conversation, tool and arguments, and expires after 10 minutes. The model can't confirm for the customer.                                                                                                    | `agent/gate.ts`                              |
| No double refunds                               | The confirmation is claimed atomically, so a double click gets a 409. The token is the idempotency key. The refund and the order change are one atomic, conditional MongoDB update.                                                                                 | `routes/chat.ts`, `agent/tools.ts`           |
| Money limits                                    | One refund up to ₹2,000 and ₹5,000 per 30 days. Anything above goes to a person, with the proposed action attached.                                                                                                                                                 | `agent/gate.ts`                              |
| Check again at execution time                   | Confirm re-runs eligibility and limits. An order that shipped in the meantime can't be cancelled.                                                                                                                                                                   | `agent/gate.ts`                              |
| Escalation rules run in code on every turn      | Hands off when the customer asks for a person, for account takeover and legal or chargeback intents, over the limits, after 2 tool failures, after 3 unhappy messages in a row (a person is offered after 2), after 10 messages or 6 steps, or when the model asks. | `agent/agent.ts`                             |
| No ping-pong after a handoff                    | The bot never replies again in that conversation. New messages are kept for the specialist.                                                                                                                                                                         | `routes/chat.ts`                             |
| The bot never claims "done"                     | Action results and handoff messages are written by code, not the model.                                                                                                                                                                                             | `agent/tools.ts`                             |
| Policy comes from the help center               | Articles are fetched by id, carry dates and are cited. Their limits come from the same constants the gate uses.                                                                                                                                                     | `store/help-center.ts`                       |
| Prompt injection can't move money               | Write tools are offered only for the matching intent. Customer and seller text is marked as data. The gate holds even when the model is fooled; a test uses a malicious product name.                                                                               | `agent/gate.ts`, `server/test/agent.test.ts` |
| A broken classifier fails safe                  | If the router's answer is missing or invalid, the turn goes on as `other` with read-only tools, flagged `routerFallback` in the trace. Some APIs, Ollama among them, ignore forced tool calls.                                                                      | `agent/router.ts`                            |
| No card numbers or OTPs in prompts or logs      | Card numbers (Luhn-checked) and password, OTP and CVV values are removed before the model or the database see them.                                                                                                                                                 | `agent/redact.ts`                            |
| Replies stay in the customer's language         | The router detects the language; it is locked once the customer has written 10 characters, so a short "ok" can't switch it.                                                                                                                                         | `agent/agent.ts`                             |
| Every decision can be replayed                  | Each reply stores a trace: intent, every tool call with arguments, the gate's decision and result, tokens and timings.                                                                                                                                              | `messages.trace`                             |
| Cost and latency stay bounded                   | Each turn is at most 7 LLM calls with a 60-second deadline, over the last 20 messages. The system prompt comes first and doesn't change, so providers can cache it.                                                                                                 | `agent/agent.ts`                             |
| Tools aren't silently dropped                   | On OpenRouter, requests go only to providers that support every parameter (`require_parameters`).                                                                                                                                                                   | `agent/llm.ts`                               |
| Measure, don't assume                           | Deterministic tests cover each rule above. Real-model evals run each case k times and report pass^k.                                                                                                                                                                | `server/test`, `server/evals`                |

Paths are under `server/src/` unless they start with `server/`.

### Support patterns

The app measures itself by **resolution rate**: a conversation counts only when the customer says
the last answer solved it. Deflection and containment don't count.

| Pattern                                    | Here                                                                                                                                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Resolution is confirmed, not assumed       | After a direct answer the agent asks whether it helped. The router's `resolved` field reads the reply; only then is the conversation `resolved`. A new message reopens it. |
| Never gatekeep people                      | "Talk to a person" is always in the header and hands off in code. Two unhappy messages get a one-time offer; three hand off.                                               |
| Start from the order                       | Home lists recent orders; "Get help" opens a chat with the order card and order-specific starters.                                                                         |
| Say what the bot can do                    | The greeting and starter chips list what it handles.                                                                                                                       |
| Show the work and the sources              | Each reply lists the checks it ran, shows live order cards, and cites only the help articles it actually read; they open in the app.                                       |
| Stream the answer                          | Each check appears as it finishes and the answer streams in as the model writes it. Confirm cards and sources appear once the turn is saved.                               |
| Confirm money moves clearly                | The confirm card states the amount, item and destination, says it can't be undone, and puts "Not now" next to slide-to-confirm.                                            |
| Label the AI                               | The header and every reply say "AI Agent", with "The team can also help" underneath.                                                                                       |
| Ask for a rating                           | A 5-point rating appears once a conversation is resolved or handed off (`POST /chat/rate`).                                                                                |
| Test the failures, not just the happy path | Evals include prompt injection, a "legally binding offer" stunt, bait to confirm an invented policy, and resolution parsing.                                               |

### Left out on purpose

Each of these is the next step once data shows it's needed:

- **An answer-checker LLM** that verifies policy claims and promises. Here the answer streams as the model writes it, and the safeguards are the tools and the confirmation gate. Add a checker if evals show unsupported promises.
- **Vector or hybrid search, and past-ticket retrieval.** Seven articles fit an id lookup; switch at hundreds of articles.
- **An email channel.**
- **A rolling summary of long chats.**
- **A specialist console.** Handed-off conversations have `status: "handed_off"` and a `handoff` record in MongoDB.
- **Inactivity check-ins and "assumed" resolutions** after a quiet period. Resolution here is only what the customer confirms.
- **Dashboards** for resolution rate, ratings and handoff reasons. The data is on each conversation and its traces.

## Demo store

There is no real store behind the app, so every new account gets five demo orders:

| Item                                                    | State                  | Try asking                                                                                          |
| ------------------------------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------- |
| Electric kettle, ₹1,299                                 | placed                 | "Cancel my kettle order." You get a confirmation.                                                   |
| Running shoes, ₹2,499                                   | shipped                | "Where are my shoes?"                                                                               |
| Wireless earbuds, ₹1,499, and Bluetooth speaker, ₹3,499 | delivered 3 days ago   | "My earbuds are broken." You get a confirmation. The speaker goes to a person: it's over the limit. |
| Smartphone, ₹18,999                                     | delivered 16 days ago  | "I want to return my phone." The return window has closed.                                          |
| LED desk lamp, ₹899                                     | cancelled and refunded | "Where's my refund for the lamp?"                                                                   |

## Quick start (Docker)

```bash
cp .env.example .env    # set AI_API_KEY, and JWT_SECRET for sessions that survive restarts
docker compose up --build
```

Open <http://localhost:8080>, or set `CLIENT_PORT` in `.env` if that port is taken. Compose runs
MongoDB, the API server and the web client (nginx). Get a free key at
<https://openrouter.ai/keys>. Without one you can sign in, but messages fail with "The AI
assistant is not configured".

`openrouter/free` picks a random free model on every request, so behaviour varies from one
message to the next. For anything beyond a demo, set `AI_MODEL` to one model and choose it with
the evals.

## Local development

You need Node.js 22.18+ (`.node-version` pins 24.21.0), the
[Vite+ CLI](https://viteplus.dev/guide/) and a MongoDB.

```bash
vp install
docker run -d --name mongo -p 27017:27017 mongo:8
cp server/.env.example server/.env    # then set AI_API_KEY
vp run dev                            # server on :4000, client on :5173
```

The Vite dev server forwards `/api/*` to the API server.

| Command              | What it does                                                                    |
| -------------------- | ------------------------------------------------------------------------------- |
| `vp run dev`         | Server and client in watch mode                                                 |
| `vp check`           | Format check, lint and type check                                               |
| `vp run -r test`     | All tests. The server's run against an in-memory MongoDB with a scripted model. |
| `vp run server#eval` | Real-model evals (uses `server/.env`; `EVAL_TRIALS`, default 3)                 |
| `vp run -r build`    | Production builds: `server/dist/index.mjs` and `client/dist/`                   |
| `vp run ready`       | Check, test and build                                                           |

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the check, the tests and the
builds, then starts `docker compose up` and the single deploy image and signs up through each.

The evals score what the agent did, not how it worded it: which tools it called, what it
proposed, and whether it handed off. They include a prompt-injection case and a Hindi message.
Each case runs `EVAL_TRIALS` times and counts as passed only if every trial passes (pass^k). An
agent that gets a refund right 7 times out of 8 is still wrong for one customer in 8.

## API

All routes take JSON and return JSON, except `POST /chat/send`, which streams. Errors have the
form `{ "error": { "code", "message", "fields"? } }`. The browser reaches the API under `/api` on
the app's own origin.

| Method and path          | Auth | Body                                 | Success                                                                      |
| ------------------------ | ---- | ------------------------------------ | ---------------------------------------------------------------------------- |
| `POST /auth/signup`      |      | `{ name, email, password }`          | `201 { user }`, sets the session cookie and creates the demo orders          |
| `POST /auth/login`       |      | `{ email, password }`                | `200 { user }`, and sets the session cookie                                  |
| `POST /auth/logout`      |      |                                      | `204`, and clears the cookie                                                 |
| `GET /auth/me`           | yes  |                                      | `200 { user }`                                                               |
| `POST /chat/send`        | yes  | `{ message, conversationId? }`       | `200` event stream ending in `{ conversation, messages: [question, reply] }` |
| `POST /chat/confirm`     | yes  | `{ conversationId, token, approve }` | `200 { conversation, messages: [result] }`                                   |
| `POST /chat/escalate`    | yes  | `{ conversationId }`                 | `200 { conversation, messages: [handoff notice] }`                           |
| `POST /chat/rate`        | yes  | `{ conversationId, score }` (1 to 5) | `200 { conversation }`                                                       |
| `GET /chat/history`      | yes  |                                      | `200 { conversations }`, most recent first                                   |
| `GET /chat/history/:id`  | yes  |                                      | `200 { conversation, messages }`, oldest first                               |
| `GET /orders`            | yes  |                                      | `200 { orders }`, the 10 most recent                                         |
| `GET /orders/:number`    | yes  |                                      | `200 { order }`, only the customer's own                                     |
| `GET /help/articles`     |      |                                      | `200 { articles: [{ id, title, updated }] }`                                 |
| `GET /help/articles/:id` |      |                                      | `200 { article }`                                                            |
| `GET /health`            |      |                                      | `200 { database, aiConfigured }`, or `503` if the DB is down                 |

What the fields mean:

- **`conversation.status`** is `open`, `handed_off` or `resolved`. **`conversation.rating`** is 1 to 5, or `null`.
- **`conversation.pendingAction`** is `{ token, summary, expiresAt }` while an action waits for confirmation, and `null` otherwise.
- **`messages[].steps`** lists what the assistant checked, for example "Looked up order OD…".
- **`messages[].sources`** are the help articles the reply read, **`orders`** the order numbers it looked up, and **`offerHuman`** says to show a "Talk to a person" button.
- **`/chat/send` streams** server-sent events (`text/event-stream`), one JSON object per `data:` line:
  - `{ type: "step", label }` when a check finishes;
  - `{ type: "text", text }` for each piece of the answer. Text the model writes before a check is replaced, so clients clear the text on each step;
  - `{ type: "done", conversation, messages }` once the turn is saved.

  Errors before the stream starts are ordinary JSON responses with their HTTP status. An error after it starts arrives as a last event, `{ type: "error", status, error }`.

- **Saving:** a failed AI call saves nothing. After a handoff, `/chat/send` saves the message and returns no reply. If the customer leaves mid-reply, the server still finishes and saves the turn.

| Codes                                                                         | HTTP status   |
| ----------------------------------------------------------------------------- | ------------- |
| `validation_failed` (with `fields`), `bad_request`                            | 400           |
| `invalid_credentials`, `unauthenticated`                                      | 401           |
| `conversation_not_found`, `order_not_found`, `article_not_found`, `not_found` | 404           |
| `email_taken`, `action_expired`, `already_handed_off`, `not_finished`         | 409           |
| `rate_limited`, `ai_rate_limited`                                             | 429           |
| `ai_unavailable`, `ai_not_configured`, `ai_timeout`                           | 502, 503, 504 |

## Configuration

The server reads environment variables (`server/.env` in development; see
[`server/.env.example`](server/.env.example)). `NODE_ENV` picks a profile:

| Setting                                         | development | production | test |
| ----------------------------------------------- | ----------- | ---------- | ---- |
| Secure cookie (`COOKIE_SECURE` overrides)       | off         | on         | off  |
| Trusted proxy hops (`TRUST_PROXY` overrides)    | 0           | 1          | 0    |
| bcrypt cost                                     | 10          | 12         | 4    |
| Sign-in and sign-up attempts per IP, per 15 min | 100         | 20         | 1000 |
| Chat messages per user, per minute              | 30          | 10         | 1000 |

| Variable      | Default                                   | Notes                                                    |
| ------------- | ----------------------------------------- | -------------------------------------------------------- |
| `MONGODB_URI` | `mongodb://localhost:27017/support-agent` | For Atlas: `mongodb+srv://…`                             |
| `JWT_SECRET`  | random on every start                     | 32+ characters. Set it, or a restart signs everyone out. |
| `AI_BASE_URL` | `https://openrouter.ai/api/v1`            | Any OpenAI-compatible endpoint with tool calling         |
| `AI_API_KEY`  | none                                      | Required for OpenRouter                                  |
| `AI_MODEL`    | `openrouter/free`                         | Any model id with tool calling                           |
| `CLIENT_DIR`  | none                                      | A built client to serve too; the API moves under `/api`  |

The agent's limits are constants, not settings: the refund limit and 30-day cap in
`store/help-center.ts`, and the step, turn and failure limits in `agent/agent.ts`.

## Security

Beyond the agent's safeguards above:

- **Sessions:** the JWT lives in an `httpOnly`, `SameSite=Strict` cookie that is also `Secure` in production. JavaScript never sees the token, and other sites cannot send signed-in requests. The API is always reached on the app's own origin (the Vite proxy, nginx, the server itself, or a host rewrite), so the cookie stays first-party.
- **Passwords** are hashed with bcrypt and must be 8 to 72 bytes. A login with an unknown email still runs a bcrypt comparison, so response times don't reveal which emails exist.
- **Ownership:** every query is scoped to the signed-in user, and other users' conversations return 404.
- **Input:** everything is validated with zod. Request bodies are limited to 32 kB and messages to 4,000 characters.
- **Rate limits** apply to failed sign-ins per IP, sign-ups per IP, and chat messages and confirmations per user.
- **Rendering:** replies use react-markdown, which ignores raw HTML. nginx sends a strict CSP and other security headers, and the API adds its own with helmet.

## Deploy

The root [`Dockerfile`](Dockerfile) builds the whole app into one image: the API server also
serves the built client, with the API under `/api`. One free web service is the whole deployment,
and the session cookie stays first-party with no proxy rules.

1. **MongoDB Atlas**: create a free M0 cluster and a database user, allow `0.0.0.0/0` (free hosts
   have no fixed IP), and copy the `mongodb+srv://` URI. Put a database name in it, for example
   `…mongodb.net/support-agent`.
2. **Render**: choose New > Blueprint and pick this repository. [`render.yaml`](render.yaml)
   describes the service; Render asks for the two values it can't know:
   - `MONGODB_URI`, from step 1;
   - `AI_API_KEY`, from <https://openrouter.ai/keys>.

   `JWT_SECRET` is generated, `TRUST_PROXY` is 2 for Render's two proxies, `AI_MODEL` is pinned to
   `nvidia/nemotron-3-ultra-550b-a55b:free`, and `/health` is the health check. A free service sleeps after 15
   idle minutes, so the first request after a pause takes about a minute.

Any host that runs a container works the same way (Railway, Fly.io): build the root `Dockerfile`
and set `MONGODB_URI`, `JWT_SECRET`, `AI_API_KEY` and `AI_MODEL`. The server listens on `PORT`.

### Client and server on separate hosts

The client can also go on a static host, with `server/Dockerfile` for the API. The static host
must forward `/api/*` to the API so that the `SameSite=Strict` cookie stays first-party, and it
must pass responses through unbuffered, because replies stream. Set `TRUST_PROXY=2` on the server
for the extra proxy.

- **Vercel**: root directory `client`, build command `vp run build`, output directory `dist`, and
  a `client/vercel.json`:

  ```json
  {
    "rewrites": [
      { "source": "/api/:path*", "destination": "https://YOUR-SERVER.onrender.com/:path*" },
      { "source": "/((?!assets/).*)", "destination": "/index.html" }
    ]
  }
  ```

- **Netlify**: the same rules in `client/public/_redirects`:
  - `/api/* https://YOUR-SERVER.onrender.com/:splat 200`
  - `/* /index.html 200`

## Requirements checklist

| Requirement                                            | Where                                                                                        |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Signup, login and logout with JWT; bcrypt              | `server/src/routes/auth.ts`, `server/src/auth/session.ts`                                    |
| Protected routes                                       | `requireAuth` (API), `RequireAuth` (`client/src/features/auth`)                              |
| Chat input and AI responses                            | `client/src/features/chat`, `POST /chat/send`, `server/src/agent`                            |
| Per-user history in MongoDB; past conversations        | `server/src/models`, `GET /chat/history`, `client/src/features/chat/messages-page.tsx`       |
| OpenRouter or a self-hosted model                      | `server/src/agent/llm.ts`, `AI_BASE_URL`                                                     |
| React and Vite, fetch, secure token handling, Tailwind | `client/` (httpOnly cookie, so no token in JavaScript)                                       |
| `docker compose up`                                    | `docker-compose.yml`, `server/Dockerfile`, `client/Dockerfile`                               |
| Hosting on a free tier                                 | `Dockerfile`, `render.yaml` (Render and MongoDB Atlas)                                       |
| Bonus: typing indicator and streamed replies           | `StreamingReply` in `client/src/features/chat/thread.tsx`, `server/src/http/event-stream.ts` |
| Bonus: rate limiting                                   | `server/src/http/rate-limit.ts`                                                              |
| Bonus: dev and prod configuration                      | `server/src/config.ts`, `.env.example` files                                                 |

## Known limitations

- **Specialists have no console.** Handoffs land in MongoDB, and nobody replies in the demo.
- **Templated messages are English only.** That covers handoff notices and action results; the model's replies follow the customer's language.
- **The 30-day refund cap can be beaten by racing.** Two confirmations sent at the same moment in different conversations can both pass. Each is still under the ₹2,000 limit.
- **A crash can drop an action.** If the server crashes after claiming a confirmation but before running it, the action is lost and the customer asks again. The idempotency key prevents a double refund if the first attempt did run.
- **Redaction is regex-based.** Production would add a PII detector such as Presidio.
- **Rate limits live in memory** per server process, so they reset on restart.
- **Tokens outlive logout.** Logout clears the cookie, but a copied token stays valid until it expires after 7 days.
- **Signup reveals registered emails**, because it says when an email is already taken. Login does not.
- **A reply cut off by the 60-second deadline disappears.** The streamed text gives way to an error and nothing is saved. Hosted models answer well inside it; a slow local model may not.
- **History isn't paginated.**
- **The client bundle is about 860 kB (270 kB gzipped)** and isn't split by route. Most of it is the chat composer and its motion library.
- **The components in `client/src/components/{agents,motion}` and `client/src/lib` are vendored.** They are updated with `shadcn add --overwrite`, so lint and formatting skip them; `tsc` still checks them.
