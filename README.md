# RLS Visualizer

A PostgreSQL Row Level Security (RLS) policy visualizer and auditor. Connect to any Postgres database and get a visual breakdown of which roles can access which tables, filtered by CRUD operation.

## Features

- **Access Matrix** — grid of roles × tables × commands, showing `open` / `conditional` / `denied` verdicts at a glance
- **Security Audit** — highlights tables with no RLS, overly-permissive policies, and roles with unexpected access
- **Policy Browser** — searchable list of all policies with their USING and WITH CHECK expressions
- **Inherited roles** — BFS through `inherit=true` membership edges so access is computed correctly for role hierarchies
- **Inline filters** — hover the column headers to filter by table name, RLS on/off, verdict (open/conditional/deny), and CRUD command

## How it works

1. Paste a Postgres connection string and hit Connect
2. The server queries `pg_catalog` for roles, memberships, tables, policies, and grants
3. Access verdicts are computed locally in the browser for each (role, table, command) triple:
   - `open` — role has the grant and no applicable policy restricts it (or RLS is off)
   - `conditional` — role has the grant and a PERMISSIVE policy with a predicate applies
   - `denied` — no grant, or RLS is enabled with no matching policy

The connection string is never stored — it lives only for the duration of the introspection request.

## Stack

- [Next.js](https://nextjs.org) App Router
- [Tailwind CSS v4](https://tailwindcss.com)
- [node-postgres](https://node-postgres.com) (`pg`)

## Running locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and paste a `postgres://` connection string.

SSL is enabled by default; append `?sslmode=disable` to the connection string for local databases.

## Deploying

The `/api/introspect` route runs server-side Node.js to connect to Postgres, so this app requires a Node.js host — it cannot be deployed as a static site. [Vercel](https://vercel.com) is the simplest option:

```bash
npx vercel
```

Or deploy to any platform that supports Next.js (Railway, Render, Fly.io, etc.).
