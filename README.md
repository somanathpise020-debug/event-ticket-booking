# Event Ticket Booking System

A full-stack event ticket booking application built for the Incubyte Software Craftsperson Apprentice assessment. The backend is an Express/TypeScript REST API with persistent SQLite storage. The frontend is a responsive React single-page application that uses the existing API.

## Application Screenshots

![Main Application Page](screenshots/main.png)

*Main Application Page*

![Registration Page](screenshots/create.png)

*Registration Page*

![Login Page](screenshots/log%20in%20.png)

*Login Page*

## Features

- User registration and login with bcrypt password hashing and signed JWT authentication.
- Public upcoming-event listing and combined event search.
- Admin event creation, editing, deletion, and seat inventory management.
- Authenticated ticket booking and booking cancellation.
- Booking history scoped to the signed-in user.
- Atomic SQLite booking and cancellation operations.
- Responsive event discovery, account, booking, and Admin pages.

## Requirements

- Node.js 22.12.0 or later
- npm

The project was tested in this workspace with Node.js v26.15.0. The minimum engine version is set for the resolved Vite 7 and built-in `node:sqlite` requirements; the build and test suites have not been run on Node.js 22.12.0.

## Setup

From the repository root:

```powershell
npm.cmd install
Copy-Item .env.example .env
Copy-Item frontend\.env.example frontend\.env.local
```

Generate a private 32-byte JWT secret:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Replace `JWT_SECRET=CHANGE_ME` in `.env` with the generated 64-character hex value before starting the API. The checked-in placeholder is intentionally too short to pass backend secret validation. Never commit `.env` or paste a real secret into `.env.example`. The SQLite database is persistent and defaults to `data/event-ticket-booking.sqlite`.

The frontend defaults to the Vite development proxy, which forwards `/api` requests to `http://localhost:3000`. To use a separately hosted API, set `VITE_API_BASE_URL` to its `/api` base URL and configure that API's exact frontend origin in `CORS_ORIGINS`.

Set `VITE_CURRENCY` in `frontend/.env.local` to an ISO 4217 currency code to show a currency symbol. If it is blank or absent, the frontend shows localized numeric amounts with two decimal places and no currency symbol. The API and database do not store currency metadata, so configure one currency consistently for all event prices and booking totals; changing it later changes how historical amounts are labelled, not their value.

## Run locally

Start the backend in one terminal:

```powershell
npm.cmd run dev
```

Start the frontend in another terminal:

```powershell
npm.cmd run dev:frontend
```

The API listens on **http://localhost:3000**. Vite serves the frontend on **http://localhost:5173**. The Vite proxy keeps local API calls same-origin from the browser; it does not require permissive CORS settings.

## Environment variables

| Variable | Used by | Default / purpose |
| --- | --- | --- |
| `JWT_SECRET` | Backend | Required for authentication; use at least 32 bytes and keep it private. |
| `EVENT_TICKET_DB_PATH` | Backend | SQLite file path; defaults to `./data/event-ticket-booking.sqlite`. |
| `CORS_ORIGINS` | Backend | Comma-separated exact browser origins allowed for direct cross-origin API calls. No wildcard or credentialed-cookie access is enabled. |
| `VITE_API_BASE_URL` | Frontend | API base ending in `/api`; defaults to `/api` and uses the Vite development proxy. |
| `VITE_CURRENCY` | Frontend | Optional ISO 4217 currency code. Unset means display amounts without a currency symbol; there is no USD or INR default. |

For example, a separately hosted frontend at `https://tickets.example.com` can use:

```text
CORS_ORIGINS=https://tickets.example.com
VITE_API_BASE_URL=https://api.example.com/api
```

Do not include a trailing slash in the configured origin. When deploying, serve the frontend over HTTPS and configure the API origin and CORS allowlist for the actual deployment domains.

## Initial Admin account

Public registration always creates a User account; there is no public Admin-registration route. To provision the first Admin safely:

1. Start the application and register the intended account normally.
2. Stop the backend so no process is concurrently using the SQLite file.
3. From the repository root, promote that existing account using the locally configured database:

   ```powershell
   npm.cmd run admin:promote -- admin@example.test
   ```

   Replace the example email with the registered account's email. The script refuses to create a database or user, changes only that existing user's role in a transaction, and does not accept or store passwords.
4. Restart the backend and sign in again to receive a JWT with the Admin role.

The command uses `EVENT_TICKET_DB_PATH` from `.env`, or the documented default if it is unset. Anyone who can run this command against the database already has local database access; keep that access restricted.

## Architecture

```text
src/
  app.ts                 Express routes and request validation
  auth/jwt.ts            JWT signing and verification
  database.ts            Persistent SQLite schema and connection
  middleware/            Authentication, Admin authorization, and CORS
  __tests__/              Backend API and database tests
scripts/
  promote-admin.cjs      Local-only promotion of an existing account
prompts/
  README.md              Instructions for genuine conversation exports
frontend/
  src/
    components/           Shared layout, event cards, notices, and route guards
    context/              Authentication session context
    pages/                Registration, login, events, bookings, Admin dashboard
    services/             API client and session-scoped token storage
    types/                API request/response types
    utils/                Date and money formatting helpers
```

The browser stores the bearer token in `sessionStorage` (not persistent `localStorage`), sends it only in the `Authorization` header for protected API requests, and clears the session on expiry or an authenticated `401`. The backend remains authoritative for authentication and authorization. Browser storage is still accessible to JavaScript, so protect the frontend from XSS and keep dependencies current.

The current event-listing API returns upcoming events only. Accordingly, the Admin dashboard manages upcoming events; the backend does not currently expose an Admin endpoint for listing past events.

## API overview

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Register a User account. |
| `POST` | `/api/auth/login` | Public | Get a JWT. |
| `GET` | `/api/events` | Public | List upcoming events. |
| `GET` | `/api/events/search` | Public | Search upcoming events by name, venue, category, date, and price. |
| `POST` | `/api/events` | Admin | Create an event. |
| `PUT` | `/api/events/:id` | Admin | Update event details. |
| `DELETE` | `/api/events/:id` | Admin | Delete an event when booking history allows it. |
| `POST` | `/api/events/:id/add-seats` | Admin | Add seat inventory. |
| `POST` | `/api/events/:id/book` | Authenticated | Book tickets. |
| `GET` | `/api/bookings/me` | Authenticated | List the signed-in user's bookings. |
| `POST` | `/api/bookings/:id/cancel` | Booking owner | Cancel a confirmed booking before the event starts. |

All protected routes use `Authorization: Bearer <token>`. Request validation and database constraints are enforced by the API, not only by frontend forms.

## Tests and builds

Run all backend and frontend tests:

```powershell
npm.cmd test
```

Run either suite independently:

```powershell
npm.cmd run test:backend
npm.cmd run test:frontend
```

Build the backend and frontend, including the frontend TypeScript check:

```powershell
npm.cmd run build
```

The production frontend output is written to `dist/frontend`.

## My AI Usage

ChatGPT was used for guidance, planning, debugging, and understanding implementation choices and existing project behavior. GitHub Copilot in VS Code was used for coding assistance, code suggestions, and project development. The developer remains responsible for reviewing the work and running the documented checks. This disclosure does not claim that either tool independently generated or completed the application. The backend API remains the source of truth for access control, validation, booking totals, and seat availability.

The six ChatGPT conversation links are provided in [prompts/CHATGPT_SESSIONS.md](prompts/CHATGPT_SESSIONS.md). The following files under `prompts/` contain manually copied conversation contents from those shared links; they are not original ChatGPT data export files:

- [CHATGPT_CONVERSATION_01.md](prompts/CHATGPT_CONVERSATION_01.md)
- [CHATGPT_CONVERSATION_02.md](prompts/CHATGPT_CONVERSATION_02.md)
- [CHATGPT_CONVERSATION_03.md](prompts/CHATGPT_CONVERSATION_03.md)
- [CHATGPT_CONVERSATION_04.md](prompts/CHATGPT_CONVERSATION_04.md)
- [CHATGPT_CONVERSATION_05.md](prompts/CHATGPT_CONVERSATION_05.md)
- [CHATGPT_CONVERSATION_06.md](prompts/CHATGPT_CONVERSATION_06.md)

An official ChatGPT data export was requested but had not yet been received at the time of submission. These manually copied files are not claimed to be official exports or a complete account history. Preserve their provenance and remove secrets or personal data before sharing.

### GitHub Copilot Chat History

GitHub Copilot was used for coding assistance and development support. Two original project-related Copilot session logs were recovered and are included in `prompts/copilot/`:

- [Session 09d186a0](prompts/copilot/09d186a0-28e8-45dd-9a99-a988202ee6a0/events.jsonl)
- [Session d9361587](prompts/copilot/d9361587-16b4-4aa3-9acc-b3d754588dc2/events.jsonl)

These are the two recovered original logs; this does not claim that every Copilot conversation was recovered. No conversations were recreated or fabricated.
