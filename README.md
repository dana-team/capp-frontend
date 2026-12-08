# capp-frontend

`capp-frontend` is a web management console for managing [**Capp**](https://github.com/dana-team/container-app-operator) (ContainerApp) custom resources on Kubernetes clusters. It communicates exclusively with [`capp-backend`](https://github.com/dana-team/capp-backend) — it never talks to the Kubernetes API directly.

It provides a clean, dark-themed UI for signing in with a bearer token, OpenShift OAuth, or LDAP credentials, then performing full lifecycle management of `Capp` resources — create, view, edit, and delete — without needing `kubectl` or deep Kubernetes knowledge.

## Features

- **Authentication** — Supports the `capp-backend` v0.12.1 modes: `passthrough` bearer tokens, `openshift` OAuth, and `ldap` username/password login. OpenShift sessions refresh automatically; expired LDAP sessions require signing in again.
- **Multi-Cluster Support** — The backend exposes multiple clusters; the UI selects a default healthy cluster on login and allows switching from the navigation bar.
- **Capp List View** — Browse, search, sort, and paginate `Capp` resources across namespaces.
- **Capp Detail View** — Inspect the full spec and live conditions (Knative, logging, routing, certificate) of a `Capp`.
- **Create / Edit Capps** — Form-driven workflow with sections for:
  - Container image, replicas, and scaling metrics (concurrency, RPS, CPU, memory)
  - Environment variables and container configuration
  - HTTP/HTTPS route with custom hostname
  - NFS volume mounts
  - Elasticsearch log output
- **Namespace Selector** — Switch the active namespace from the navigation bar.

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | React 18, TypeScript 5 |
| Build | Vite 5 |
| Routing | React Router v6 |
| Server state | TanStack React Query v5 |
| Global state | Zustand |
| Forms | React Hook Form + Zod |
| UI components | shadcn/ui (Radix UI primitives) |
| Styling | Tailwind CSS 3 |
| Icons | Lucide React |
| Animations | Motion |

## Prerequisites

- **Node.js** 20 LTS or later
- **npm** 9 or later
- A running [`capp-backend`](https://github.com/dana-team/capp-backend) instance (defaults to `http://localhost:8080` in development)

## Getting Started

### Install dependencies

```bash
npm install
```

### Start the development server

```bash
npm run dev
```

The application will be available at `http://localhost:3000`.

In dev mode, all `/api` requests are reverse-proxied to the `capp-backend`. The proxy reads an `X-Backend-Url` header (injected automatically by the API client) to route requests to the correct backend. You can set `VITE_BACKEND_URL` to override the default `http://localhost:8080`.

The Function form asks users to give a system user read access to their Git repository. Set its name with the `GIT_SYSTEM_USER` container environment variable (Helm value `gitSystemUser`), or `VITE_GIT_SYSTEM_USER` in development.

### Build for production

```bash
npm run build
```

This runs `tsc` for type-checking and then `vite build`. The output is placed in the `dist/` directory. In production, the frontend is served as a static bundle and calls the `capp-backend` URL entered at login directly (no dev proxy).

### Preview the production build

```bash
npm run preview
```

### Lint

```bash
npm run lint
```

Runs ESLint over all `*.ts` and `*.tsx` files in `src/`.

## Run without a backend (mock server)

A stateful in-memory mock of `capp-backend` lives in `mock-server/`. It generates fresh fake clusters, namespaces, capps (with revision history), configmaps and secrets on every start, so no cluster is needed.

```bash
npm run mock        # mock backend on http://localhost:8080 (the default backend URL)
npm run mock:watch  # same, restarting on mock-server changes (one more Node process, ~45 MB)
npm run dev:mock    # mock backend + Vite dev server together
npm run typecheck:mock
```

Sign in with any token (default `passthrough` mode) and keep the default backend URL.

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | Listen port |
| `MOCK_SEED` | random | Integer seed; the same value gives identical data (the seed in use is logged on boot) |
| `MOCK_AUTH_MODE` | `passthrough` | `passthrough`, `openshift` or `ldap` |
| `MOCK_TOKEN_TTL` | `900` | Access-token lifetime in seconds (OpenShift refresh tokens last 24h); set to `2` to exercise OpenShift refresh or LDAP expiry |
| `MOCK_LATENCY_MS` | `0` | Artificial delay per request |
| `MOCK_NAMESPACE_SCOPED` | unset | `1` simulates a user with access to only the first 2 namespaces of each cluster: other namespaces are hidden and return 403, as do the all-namespaces lists |
| `MOCK_CFUNC` | `on` | `off` leaves out every cfunc route, `pools` leaves out the function routes, like a backend with the feature off: the Functions tab hides, or shows only its Pools view |
| `MOCK_DESIRED_STATE` | `on` | Desired state and drift. `off`: the feature is disabled (no `drift` in responses, 501 from the drift endpoints). `down`: MongoDB is unreachable (reads report `unavailable`; writes succeed with a `DESIRED_STATE_FAILED` warning and are not recorded; requests about the desired state answer 503) |
| `MOCK_FRONTEND_URL` | `http://localhost:3000` | Where the `openshift` authorize URL redirects back to |

Everything starts in sync with its desired state, except for drift that is seeded in each cluster:

- In the first namespace, a Capp, ConfigMap and Secret each named `drift-changed`, `drift-missing` and `drift-unmanaged`.
- The second namespace's quota and users were changed, and the third namespace is unmanaged. A namespace named `drift-missing` is missing.

The UI shows the state as a backup badge on the detail pages. Next to Edit in the header, "Review drift" opens a dialog with the differing fields and the choice to restore the backup or keep the cluster version, and "Back up now" backs up an object that has no backup yet. Updating a changed object answers 409 until the request carries `onDrift=accept` or `onDrift=revert`; the UI asks before it sends `accept`. Deleted objects are listed under "Deleted from cluster" on their list page, and their detail page offers the same choice: restore (revert, which creates them again from the backup) or forget (accept, which archives the backup). Deleted namespaces are under "Restore deleted" in the namespace selector, for users who can create namespaces. Restart the mock to get the drift back.

Auth modes:

- `passthrough`: no login; any non-empty Bearer token is accepted.
- `ldap`: login with any username and password, except password `wrong` which returns 401. Returns an access token without a refresh token.
- `openshift`: `/auth/openshift/authorize` redirects straight back to `/login?code=mock-code&state=...`, then `/callback` exchanges it for a token pair.

In non-passthrough modes expired or unknown access tokens get 401, and `/auth/refresh` rotates the pair only in OpenShift mode. LDAP sessions require signing in again after expiry. One cluster is always unhealthy (503 on its resources). Data and sessions live in memory only and reset on every restart.

## Project Structure

```
src/
├── api/            # Backend API client and CRUD wrappers (capps, namespaces, clusters)
├── components/     # Shared and feature-specific React components
│   ├── capps/      # Capp form, detail view, section accordions
│   ├── layout/     # AppShell, TopNav (cluster switcher)
│   └── ui/         # Generic UI primitives (Button, Input, Select, …)
├── context/        # NamespaceContext — selected namespace across pages
├── hooks/          # React Query hooks (useCapps, useNamespaces, …)
├── pages/          # Top-level page components
├── store/          # Zustand stores (auth — backend URL, cluster, access/refresh JWTs)
├── types/          # Shared TypeScript types
└── utils/          # cappBuilder and other utilities
```

## Authentication

1. Navigate to `/login`.
2. Enter the `capp-backend` URL (e.g. `http://localhost:8080`), your username, and your password.
3. The frontend exchanges credentials with the backend (`POST /api/v1/auth/login`), which authenticates against Dex and returns a short-lived **access JWT** and a long-lived **refresh JWT**.
4. Both tokens and the selected cluster are persisted in `localStorage` via Zustand.
5. All API calls include the access JWT as a `Bearer` token. On a `401` response, the client automatically calls `POST /api/v1/auth/refresh` and retries the request; if the refresh also fails, the user is redirected to `/login`.
6. All non-login routes are protected and redirect to `/login` when unauthenticated.

## Routing

| Path | Page |
|---|---|
| `/login` | LoginPage |
| `/capps` | CappListPage |
| `/capps/new` | CreateCappPage |
| `/capps/:namespace/:name` | CappDetailPage |
| `/capps/:namespace/:name/edit` | EditCappPage |

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

### Development tips

- Path alias `@/*` resolves to `src/*` — use it for all internal imports.
- The `cn()` utility (`src/lib/utils.ts`) combines `clsx` and `tailwind-merge` for conditional class names.
- New shadcn/ui components can be scaffolded with `npx shadcn add <component>`.
