#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
project="${1:-}"
if [[ -z "$project" ]]; then
  project="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' riscvcourse-frontend)"
fi
if [[ -z "$project" || "$project" == '<no value>' ]]; then
  printf '%s\n' 'Specify the existing platform Compose project name.' >&2
  exit 1
fi

compose() {
  docker compose -p "$project" -f docker-compose.yml -f compose.agent-network.yml "$@"
}

for service in frontend contest-service; do
  printf '%s\n' "Checking Bravo from $service"
  compose exec -T "$service" node -e '
    const upstream = process.env.AGENT_API_UPSTREAM;
    if (!upstream) {
      console.error("AGENT_API_UPSTREAM is missing");
      process.exit(1);
    }
    (async () => {
      const url = new URL("readyz", upstream.endsWith("/") ? upstream : upstream + "/");
      const result = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
      if (!result.ok) throw new Error(`HTTP ${result.status}`);
      if ((await result.json()).status !== "ready") throw new Error("Bravo response is not ready");
      console.log("Bravo ready");
    })().catch(error => {
      console.error(error.cause?.code ?? error.message);
      process.exitCode = 1;
    });
  '
done

printf '%s\n' 'Checking the public course catalog through the frontend proxy'
compose exec -T frontend node -e '
  (async () => {
    const result = await fetch("http://127.0.0.1:3000/api/agent/courses", { signal: AbortSignal.timeout(5000) });
    if (!result.ok) throw new Error(`HTTP ${result.status}`);
    const courses = await result.json();
    if (!Array.isArray(courses)) throw new Error("Course catalog response is not a list");
    console.log(`Catalog reachable. Published paid courses: ${courses.length}`);
  })().catch(error => {
    console.error(error.cause?.code ?? error.message);
    process.exitCode = 1;
  });
'
