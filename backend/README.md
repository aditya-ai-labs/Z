# Z backend

This FastAPI service provides authentication, conversation chat, syllabus RAG,
interview and exam practice, telemetry, and recommendations.

For environment setup, database services, migrations, frontend startup, and
project-wide checks, see the [repository README](../README.md).

Run backend tests from this directory with:

```powershell
& '..\myenv\Scripts\python.exe' -m unittest discover -s tests -v
```

The API health check and interactive documentation are available at
`/health` and `/docs` on the backend host.
