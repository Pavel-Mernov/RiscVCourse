# RiscVCourse

**An online platform for learning RISC-V architecture and assembly language.**

RiscVCourse helps instructors create and manage learning materials, assignments, and contests for RISC-V assembly courses. Students can study theory, answer questions, submit assembly programs, and track their results. Programming submissions are compiled and tested automatically in an isolated RARS-based execution service.

**Live platform:** [www.riscvcourse.ru](https://www.riscvcourse.ru)

## Features

- Browse contests and filter them by title. Public contests are available to visitors; access to restricted contests requires authentication.
- Organize course activities into contests containing theory, multiple-choice, short-answer, and programming tasks.
- Create and edit contests, tasks, answer options, deadlines, scoring, attempt limits, test cases, and programming resource limits as an instructor.
- Submit RISC-V assembly programs and receive automated verdicts, including accepted, wrong answer, runtime error, or time limit exceeded.
- View submission history and earned points; instructors can review learner progress.
- Try assembly programs in the playground without submitting them to a contest.

## Architecture and technology

The repository contains a React and TypeScript single-page client, an Express and TypeScript API built as separate services, PostgreSQL storage for contests and submissions, and Redis-backed mock authentication. Traefik routes API requests. Code execution is handled by a separate sandbox service that runs the RARS RISC-V assembler and simulator.

| Component | Responsibility |
| --- | --- |
| `client_app/` | React, TypeScript, Vite, and Material UI web client |
| `contest_service/` | Contest, task, and test-case management |
| `submission_service/` | Submission records, verdicts, and points |
| `compilation_service/` | Compilation requests and automated test execution |
| `rars_sandbox/` | Isolated RARS execution service |
| `mock_auth_service/` | Authentication support used by the deployed stack |
| `auth_service/` | Separate authentication service implementation |
| `docker-compose.yml` | Local service orchestration and Traefik configuration |
| `k8s/` | Kubernetes manifests for selected services |

## Requirements

- Node.js and npm for developing the client.
- Docker with Docker Compose for running the containerized services.
- Configuration values and external infrastructure appropriate to the chosen local or production setup.

## Run the web client

From the repository root:

```bash
cd client_app
npm install
npm run dev
```

Vite prints the local development URL when the server starts. The client connects to backend endpoints configured in the application, so a working local setup also needs the corresponding API services and their configuration.

To create a production client build:

```bash
cd client_app
npm run build
```

## Run the containerized services

Review `docker-compose.yml` and configure the required secrets, authentication, database, and service settings for your environment before starting the stack. Do not commit `.env` files, real credentials, or production secrets.

```bash
docker compose up --build
```

The Compose file includes the contest and submission databases, Redis, the RARS sandbox, the API services, and Traefik. Its routing configuration uses the `api.riscvcourse.ru` production hostname; for local development, adapt the host rules and the client API configuration to your local environment. The authentication and Keycloak services are commented out in the Compose file and require separate setup if needed.

## Run service tests

Services that define npm test scripts can be tested from their own directories. For example:

```bash
cd contest_service
npm install
npm test
```

Other service directories may have their own test suites and setup requirements.

## API documentation

OpenAPI specifications are included at the repository root and alongside individual services as `swagger.yaml` files.

## Project information

- **Project:** Online Platform for Learning RISC-V Architecture and Assembly Language
- **Author:** Pavel Mernov
- **Website:** [www.riscvcourse.ru](https://www.riscvcourse.ru)
- **Repository:** [Pavel-Mernov/RiscVCourse](https://github.com/Pavel-Mernov/RiscVCourse)
