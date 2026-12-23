# Z

Z is a full-stack study workspace for syllabus-grounded tutoring, branching
conversations, mock interviews, exam practice, and learning analytics.

## Features

- Tutor chat with streamed responses, citations, and conversation branches
- Conversation-specific PDF syllabus uploads and semantic search
- Generated conversation titles and editable chat titles
- File-grounded MCQ mock interviews with grading, weak-point feedback, and saved history
- Exam practice workflows and topic readiness
- Reading telemetry, analytics, and adaptive recommendations
- JWT-authenticated API with PostgreSQL, pgvector, and Redis

## Tech stack

- Frontend: Next.js 16, React 19, TypeScript, Tailwind CSS
- Backend: FastAPI, SQLAlchemy async, Alembic, PostgreSQL/pgvector, Redis
- AI: Google Gemini for response generation, titles, and embeddings

## Project layout

```text
backend/      FastAPI application, migrations, and tests
frontend/     Next.js application
docker-compose.yml
```

## Local setup (Windows PowerShell)

Install Python 3.12+, `uv`, Node.js, and Docker Desktop. Clone the repository,
then open two PowerShell terminals in its root directory.

### Configure local environment

The example environment files contain placeholders only. Copy them locally and
replace the JWT secret and Gemini API key with your own values:

```powershell
if (-not (Test-Path 'backend\.env')) {
    Copy-Item 'backend\.env.example' 'backend\.env'
}
if (-not (Test-Path 'frontend\.env.local')) {
    Copy-Item 'frontend\.env.example' 'frontend\.env.local'
}
```

Generate a JWT secret of at least 32 characters and put it in
`backend\.env`. Add a Gemini API key to enable AI generation and embeddings.
Never commit `backend\.env` or `frontend\.env.local`.

To generate a random JWT secret in PowerShell:

```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$jwtSecret = [Convert]::ToBase64String($bytes)
$rng.Dispose()
$jwtSecret
```

Copy the printed value into the `JWT_SECRET_KEY` entry in your local
`backend\.env`.

### Terminal 1: start the backend

```powershell
$root = (Get-Location).Path
$env:UV_PROJECT_ENVIRONMENT = "$root\myenv"
$env:UV_LINK_MODE = 'copy'
uv sync --project "$root\backend" --link-mode=copy
docker compose up -d db redis
Set-Location "$root\backend"
& "$root\myenv\Scripts\python.exe" -m alembic upgrade head
& "$root\myenv\Scripts\python.exe" -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

The backend health check is at `http://127.0.0.1:8000/health`; interactive API
documentation is at `http://127.0.0.1:8000/docs`.

### Terminal 2: start the frontend

```powershell
$root = (Get-Location).Path
Set-Location "$root\frontend"
npm.cmd ci
npm.cmd run dev
```

Open `http://localhost:3000`. If you cloned the repository somewhere else,
update `$root` to that checkout path.

## Production Docker deployment

The production Compose stack publishes only Caddy on ports 80 and 443; the
database, Redis, API, and frontend stay on the private Compose network. Set a
DNS `A`/`AAAA` record for `DOMAIN` to the server and allow inbound TCP ports 80
and 443 (and UDP 443 for HTTP/3) so Caddy can provision HTTPS certificates.

Copy `.env.prod.example` to `.env.prod`, replace every placeholder, and set
`DATABASE_URL` to match the PostgreSQL credentials (URL-encode any reserved
characters in the password). Then deploy the published images with:

```powershell
docker compose --env-file .env.prod -f docker-compose.prod.yml pull
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d
```

The backend container runs `alembic upgrade head` before starting Uvicorn.
`Caddyfile` routes `/api/*` directly to the API with streaming flush enabled
and sends all other requests to Next.js. For raw-IP HTTP testing only, use the
documented `:80` alternative in `Caddyfile`; automatic HTTPS requires a domain.

### AWS Deploy Cheat Sheet

From the repository root, build and push both images for EC2's `linux/amd64`
architecture (the empty frontend API base URL keeps browser requests same-origin
so Caddy can route `/api/*`):

```sh
docker buildx build --platform linux/amd64 -t aiwithaadi/z-backend:latest --push backend
docker buildx build --platform linux/amd64 --build-arg NEXT_PUBLIC_API_BASE_URL="" -t aiwithaadi/z-frontend:latest --push frontend
```

On EC2, with `.env.prod` configured:

```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --wait
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f --tail=100
docker compose -f docker-compose.prod.yml --env-file .env.prod exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "CREATE EXTENSION IF NOT EXISTS vector;"'
```

## Tests and checks

Run the backend tests from the backend directory:

```powershell
$root = (Get-Location).Path
Set-Location "$root\backend"
& "$root\myenv\Scripts\python.exe" -m unittest discover -s tests -v
```

Run frontend checks from the frontend directory:

```powershell
$root = (Get-Location).Path
Set-Location "$root\frontend"
npm.cmd run lint
npm.cmd run build
```

## Data and credentials

PDFs uploaded in the tutor workspace belong to the selected conversation.
Starting a new chat starts with an empty syllabus library. PostgreSQL data is
stored in the Docker volume `postgres_data`; it persists when containers stop.

The Docker Compose database credentials are local-development defaults only.
Do not use them, the example JWT secret, or placeholder Gemini credentials in a
production deployment. Use a secret manager and production-specific settings.
