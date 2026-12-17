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
if (-not (Test-Path '.env')) { Copy-Item '.env.example' '.env' }
if (-not (Test-Path 'frontend\.env.local')) {
    Copy-Item 'frontend\.env.example' 'frontend\.env.local'
}
```

Generate a JWT secret of at least 32 characters and put it in `.env`. Add a
Gemini API key to enable AI generation and embeddings. Never commit `.env` or
`frontend\.env.local`.

To generate a random JWT secret in PowerShell:

```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$jwtSecret = [Convert]::ToBase64String($bytes)
$rng.Dispose()
$jwtSecret
```

Copy the printed value into the `JWT_SECRET_KEY` entry in your local `.env`.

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
