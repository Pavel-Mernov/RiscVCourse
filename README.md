# RiscVCourse

**An online platform for learning RISC-V architecture and assembly language.**

RiscVCourse helps instructors teach RISC-V by bringing course materials, assignments, and automated programming checks into one platform. Instructors can create tasks and group them into contests; students can study theory, solve assignments, submit RISC-V assembly programs, and track their results. Automatic compilation and testing reduce the manual effort involved in checking programming solutions.

**Live platform:** [www.riscvcourse.ru](https://www.riscvcourse.ru)

## Why RiscVCourse

RISC-V assembly is not readily supported by many general-purpose online learning and programming-contest platforms. This makes it harder to provide students with hands-on exercises and can leave instructors checking solutions manually. RiscVCourse addresses this by combining contest-based learning with an automated RISC-V assembly evaluation workflow.

## What you can do

- Browse public contests; authenticated users can access contests available to them and search by title.
- Create and manage contests with descriptions, visibility settings, deadlines, and ordered tasks.
- Add theory, multiple-choice, short-answer, and programming tasks.
- Configure answer options, correct answers, scoring, attempt limits, test cases, and execution limits where applicable.
- Submit answers and RISC-V assembly solutions, then review programming verdicts and submission history.
- Use the assembly playground to try code outside a contest.
- Review learner progress and contest results with teacher reports.

## How it works

Instructors prepare learning materials and assignments as tasks, then organize them into contests. Students work through the available material and submit their answers on the platform. For programming tasks, submissions are sent to a compilation service and tested against instructor-provided cases. The RARS-based execution service runs the assembly program in an isolated container and returns the result for the submission history and scoring workflow.

## Architecture and technology

The project consists of a Next.js web client and separate Node.js/TypeScript backend services. PostgreSQL stores contest and submission data; Redis supports the mock authentication service. Traefik routes requests to the services. Compilation and code execution are handled by separate services.

| Directory | Responsibility | Main technologies |
| --- | --- | --- |
| `client_app/` | Web interface, contest pages, task editors, playground, and reports | Next.js, React, TypeScript, Material UI |
| `contest_service/` | Contests, tasks, task content, and test cases | Node.js, TypeScript, Express, PostgreSQL |
| `submission_service/` | Submission records, results, and scoring | Node.js, TypeScript, Express, PostgreSQL |
| `RiscVCourse-Compile-Services` (separate repository) | RARS compilation API | Spring Boot, Kotlin, RARS |
| `mock_auth_service/` | Mock authentication used by the current Compose stack | Node.js, TypeScript, Express, Redis |
| `auth_service/`, `keycloak/` | Separate authentication implementation and Keycloak configuration | Node.js, Keycloak |
| `docker-compose.yml`, `traefik.yml` | Local service orchestration and HTTP routing | Docker Compose, Traefik |
| `k8s/` | Kubernetes manifests for selected services | Kubernetes |

API contracts are documented in the root `swagger.yaml` and in service-specific Swagger files.

## Requirements

- Node.js 22 and npm for frontend development.
- Docker with the Docker Compose plugin for the containerized services.
- Environment-specific service configuration for databases, authentication, API URLs, and routing.

## Run the frontend

```bash
cd client_app
npm ci
npm run dev
```

The Next.js development server runs at http://localhost:5173. The frontend requires the backend services it uses to be available and configured for the chosen environment.

If npm is configured for offline mode and the dependencies are missing from its cache, run `npm ci --offline=false --prefer-offline` from `client_app/` with network access. You can rerun the same command after an interrupted registry download to reuse the packages npm already cached.

Create a production build from `client_app/` with:

```bash
npm run build
npm start
```

## Run the services with Docker Compose

Review `docker-compose.yml` and service configuration before starting the stack. The Compose routing rules target `api.riscvcourse.ru`, so adapt the host rules, frontend API URL, and TLS settings for local use. Authentication and Keycloak services are not enabled in the Compose stack as checked into this repository; the active stack includes the mock authentication service. Configure credentials and secrets for your own environment.

```bash
docker compose up --build
```

The Compose stack defines Traefik, the containerized frontend, contest and submission services and databases, Redis, and mock authentication. The compilation service is deployed separately at `riscv.riscvcourse.ru`.

## API documentation

- [Root API specification](swagger.yaml)
- Service specifications: `contest_service/swagger.yaml`, `submission_service/swagger.yaml`, `compilation_service/swagger.yaml`, `auth_service/swagger.yaml`, and `mock_auth_service/swagger.yaml`

## Project information

- **Project:** Online Platform for Learning RISC-V Architecture and Assembly Language
- **Author:** Pavel Mernov
- **Website:** [www.riscvcourse.ru](https://www.riscvcourse.ru)
- **Repository:** [Pavel-Mernov/RiscVCourse](https://github.com/Pavel-Mernov/RiscVCourse)
