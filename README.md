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
- **Studio (beta)** — With an [RCS Studio](https://github.com/dana-team/studio) URL configured, a Studio section builds apps by chatting with a coding agent: create an app in the selected namespace, edit it in a session (chat, files, live preview), and publish it. The console also serves `/app-login`, where published studio apps send their users to log in. See [Studio](#studio).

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

### Test

```bash
npm test                # Vitest unit tests (test/), in happy-dom
npm run typecheck:test
```

Vitest needs Node 22.12 or later.

## Run without a backend (mock server)

A stateful in-memory mock of `capp-backend` lives in `mock-server/`. It generates fresh fake clusters, namespaces, capps (with revision history), configmaps and secrets on every start, so no cluster is needed.

```bash
npm run mock        # mock backend on http://localhost:8080 (the default backend URL)
npm run mock:watch  # same, restarting on mock-server changes (one more Node process, ~45 MB)
npm run dev:mock    # mock backend + Vite dev server together
npm run typecheck:mock
```

Sign in with any token (default `passthrough` mode) and keep the default backend URL.

The mock also serves a studio mock on `http://localhost:8090` (see [Studio](#studio)); `npm run dev:mock` points the console at it. It takes the console's logins, lists the console mock's clusters and namespaces, and has two apps in the first namespace of the first cluster: `tickets` (live) and `billing` (edited by `bob`, so it is locked). The second namespace is missing a prerequisite, which its Fix button sets up. Namespaces named `*-readonly` refuse changes. A message to the coding agent writes a file after a few steps; one containing "fail" fails its checks. Open a live app's address to go through `/app-login`: log in as `carol` (`ldap` mode) to be refused.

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
| `MOCK_FRONTEND_URL` | `http://localhost:3000` | Where the `openshift` authorize URL redirects back to, and where the studio mock's apps send their users (`/app-login`) |
| `MOCK_STUDIO_PORT` | `8090` | Listen port of the studio mock; `0` turns it off |

Everything starts in sync with its desired state, except for drift that is seeded in each cluster:

- In the first namespace, a Capp, ConfigMap and Secret each named `drift-changed`, `drift-missing` and `drift-unmanaged`.
- The second namespace's quota and users were changed, and the third namespace is unmanaged. A namespace named `drift-missing` is missing.

The UI shows the state as a backup badge on the detail pages. Next to Edit in the header, "Review drift" opens a dialog with the differing fields and the choice to restore the backup or keep the cluster version, and "Back up now" backs up an object that has no backup yet. Updating a changed object answers 409 until the request carries `onDrift=accept` or `onDrift=revert`; the UI asks before it sends `accept`. Deleted objects are listed under "Deleted from cluster" on their list page, and their detail page offers the same choice: restore (revert, which creates them again from the backup) or forget (accept, which archives the backup). Deleted namespaces are under "Restore deleted" in the namespace selector, for users who can create namespaces. Restart the mock to get the drift back.

Auth modes:

- `passthrough`: no login; any non-empty Bearer token is accepted.
- `ldap`: login with any username and password, except password `wrong` which returns 401. Returns an access token without a refresh token.
- `openshift`: `/auth/openshift/authorize` redirects straight back to `/login?code=mock-code&state=...`, then `/callback` exchanges it for a token pair.

In non-passthrough modes expired or unknown access tokens get 401, and `/auth/refresh` rotates the pair only in OpenShift mode. LDAP sessions require signing in again after expiry. One cluster is always unhealthy (503 on its resources). Data and sessions live in memory only and reset on every restart.

## Studio

[RCS Studio](https://github.com/dana-team/studio) builds apps with a coding agent and publishes them as Capps. Its UI is this console's Studio section (`src/studio/`); studio itself is an API.

- **Configure** it with the studio URL: `studioUrl` in the Helm chart, which becomes the `STUDIO_URL` environment variable and `window.CAPP_STUDIO_URL` in `/config.js`. For `npm run dev`, set `VITE_STUDIO_URL`. The URL is also Studio's on/off switch: without it (the default) there is no Studio nav item, no Studio routes and no `/app-login`, so an environment can run this image with Studio off.

Optional resource documentation links can be configured with Helm values `documentationLinks.capps`, `documentationLinks.functions`, `documentationLinks.imageBuilds`, and `documentationLinks.studio`. Each URL is shown as a Docs link on its resource pages when set. For local Vite development, use `VITE_CAPP_DOCS_URL`, `VITE_FUNCTION_DOCS_URL`, `VITE_IMAGEBUILDS_DOCS_URL`, and `VITE_STUDIO_DOCS_URL`.
- Studio's `console.url` must be this console's URL: the browser calls studio directly, and studio allows only that origin (CORS).
- Studio accepts the console's capp-backend tokens, so there is no second login. capp-backend must run in `openshift` or `ldap` mode: in `passthrough` it cannot tell studio who the user is. (The studio mock does not mind: in `passthrough` everyone is `mock-user`.) It serves the clusters listed by its `GET /api/v1/clusters`; on other clusters the section says so.
- **Pages:** `/studio` lists the apps of the namespace selected in the top bar; `/studio/apps/:namespace/:app` shows an app and its publishes; `/studio/sessions/:id` is the editor.
- **`/app-login`** is where a published app sends a user who has no session (`?app=&state=&return=`). The page has no form of its own: it sends a logged-out user to `/login` and back, asks studio for the app's login token, and posts it to the app. The console is never framed (`Content-Security-Policy: frame-ancestors 'none'` in the Caddyfile).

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
├── studio/         # The Studio section: its API client, event stream, pages and components
├── types/          # Shared TypeScript types
└── utils/          # cappBuilder and other utilities
```

## Authentication

1. Navigate to `/login`.
2. Enter the `capp-backend` URL (e.g. `http://localhost:8080`), your username, and your password.
3. The frontend exchanges credentials with the backend (`POST /api/v1/auth/login`), which authenticates against Dex and returns a short-lived **access JWT** and a long-lived **refresh JWT**.
4. Both tokens and the selected cluster are persisted in `localStorage` via Zustand.
5. All API calls include the access JWT as a `Bearer` token. On a `401` response, the client automatically calls `POST /api/v1/auth/refresh` and retries the request; if the refresh also fails, the user is redirected to `/login`.
6. All non-login routes are protected and redirect to `/login` when unauthenticated. The login page then returns to the page that sent it there (`/login?return=<path>`, same-origin paths only, kept across the OpenShift redirect).

## Routing

| Path | Page |
|---|---|
| `/login` | LoginPage |
| `/capps` | CappListPage |
| `/capps/new` | CreateCappPage |
| `/capps/:namespace/:name` | CappDetailPage |
| `/capps/:namespace/:name/edit` | EditCappPage |
| `/studio` | StudioHomePage (when a studio URL is set) |
| `/studio/apps/:namespace/:app` | StudioAppPage |
| `/studio/sessions/:id` | StudioSessionPage |
| `/app-login` | AppLoginPage (no app shell) |

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

### Development tips

- Path alias `@/*` resolves to `src/*` — use it for all internal imports.
- The `cn()` utility (`src/lib/utils.ts`) combines `clsx` and `tailwind-merge` for conditional class names.
- New shadcn/ui components can be scaffolded with `npx shadcn add <component>`.

### Configure and inspect ImageBuilds

Select a cluster and open **ImageBuilds** to browse independent builds across all accessible namespaces, or choose a namespace in the top bar to narrow the list. Select a name to inspect its configuration and operator observations; the detail refreshes every eight seconds while open. A failed refresh marks retained observations as stale. Access and other API errors are separate from conditions reported by the operator.

Missing observations are unknown. The last successful image remains visible even if a later build fails; it does not indicate that a Capp has deployed that image. Backup drift and warnings describe the resource's recorded configuration, independently of build outcomes.

Create an ImageBuild from the scoped list, or choose **Edit configuration** on its detail page. Enter the Git source, then choose **Build from source code** to automatically detect how to build while ignoring build files, or **Use a build file** to follow a repository `Containerfile` or `Dockerfile`. Set the untagged output repository and enter any source or registry Secret names; Secret values are not retrieved. Existing rebuild and OnPush settings are preserved on edit. Saving configuration does not request a build.

On the ImageBuild detail page, enter an output tag and choose **Request build**. Acceptance means the backend recorded the request; it does not mean the build has started or succeeded. Inspect the refreshed operator observations for progress and the last successful image. If the request slot or queue is full, retry later.

To delete an ImageBuild, choose **Delete build** on its detail page and confirm the name, cluster, and namespace. This deletes the ImageBuild only; Capps and published images remain.

When configuring a Capp to track a registry image, optionally select an ImageBuild source cluster and namespace, then choose its configured output repository. The source can be in a different cluster. Configure the tracked container, registry credentials, and tag or SemVer separately. This copies only the repository into the Capp configuration; it does not link or change the ImageBuild. Build success, registry resolution, and Capp rollout are independent outcomes.
