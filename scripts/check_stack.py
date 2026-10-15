"""Run S09 against an isolated Compose project; Python standard library only."""

import argparse
from datetime import datetime, timezone
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen
from uuid import uuid4


ROOT = Path(__file__).resolve().parents[1]
SERVICES = {"frontend", "backend", "postgres", "redis", "worker"}


def command(args, *, env=None, input=None, timeout=60):
    return subprocess.run(
        args, cwd=ROOT, env=env, input=input, capture_output=True,
        text=True, encoding="utf-8", errors="replace", timeout=timeout, check=True,
    ).stdout


def healthy_services(output, project):
    """Compose versions emit either a JSON array or one JSON object per line."""
    text = output.strip()
    rows = json.loads(text) if text.startswith("[") else [json.loads(line) for line in text.splitlines()]
    return (
        len(rows) == 5
        and {row.get("Service") for row in rows} == SERVICES
        and all(row.get("State") == "running" and row.get("Health") == "healthy"
                and row.get("Project") == project for row in rows)
    )


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.root = False
        self.scripts = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.root |= attrs.get("id") == "root"
        if tag == "script" and attrs.get("type") == "module" and attrs.get("src"):
            self.scripts.append(attrs["src"])


def http_checks(frontend_url, api_url):
    for path, expected in (
        ("/health", {"status": "ok", "service": "nutriai-api"}),
        ("/health/db", {"status": "ok", "database": "postgresql"}),
    ):
        with urlopen(Request(api_url + path, headers={"Origin": frontend_url}), timeout=10) as response:
            if (response.status != 200 or json.load(response) != expected
                    or response.headers.get("Access-Control-Allow-Origin") != frontend_url):
                raise RuntimeError("Unexpected HTTP response or CORS")
    with urlopen(frontend_url, timeout=10) as response:
        if response.status != 200:
            raise RuntimeError("Frontend is not available")
        page = Page()
        page.feed(response.read().decode("utf-8"))
    if not page.root or not page.scripts:
        raise RuntimeError("Frontend HTML has no application root or module bundle")
    found_api_url = False
    for source in page.scripts:
        asset = urljoin(frontend_url + "/", source)
        if urlsplit(asset).netloc != urlsplit(frontend_url).netloc or urlsplit(asset).scheme != "http":
            raise RuntimeError("Unexpected external bundle")
        with urlopen(asset, timeout=10) as response:
            found_api_url |= response.status == 200 and api_url in response.read().decode("utf-8")
    if not found_api_url:
        raise RuntimeError("Built frontend does not contain the expected API URL")


def run_checks(env_file, backend_port, frontend_port):
    run_id = uuid4().hex
    project = "nutriai-s09-" + run_id[:12]
    schema = "s09_probe_" + run_id
    marker = "probe_" + run_id
    env = os.environ.copy()
    api_url, frontend_url = f"http://localhost:{backend_port}", f"http://localhost:{frontend_port}"
    env.update(BACKEND_PORT=str(backend_port), FRONTEND_PORT=str(frontend_port),
               VITE_API_BASE_URL=api_url, CORS_ORIGINS=json.dumps([frontend_url]))
    compose = ["docker", "compose", "--project-name", project, "--env-file", str(env_file),
               "-f", str(ROOT / "compose.yaml")]
    report = {
        "started_at": datetime.now(timezone.utc).isoformat(), "project": project,
        "probe_schema": schema, "frontend_url": frontend_url, "api_url": api_url,
        "automated_checks": "failed", "browser_check": "pending",
        "another_participant_check": "pending", "fresh_clone_check": "pending", "steps": [],
    }
    owned_schema = False

    def step(name, operation):
        record = {"name": name, "status": "failed"}
        report["steps"].append(record)
        result = operation()
        if result is False:
            raise RuntimeError("Check failed")
        record["status"] = "passed"
        print(name + ": OK", flush=True)
        return result

    def dc(*args, input=None, timeout=60):
        return command(compose + list(args), env=env, input=input, timeout=timeout)

    def sql(statement):
        # Identifiers/values below are generated UUID hex, never user-supplied SQL.
        return dc("exec", "-T", "postgres", "sh", "-c",
                  'exec psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" '
                  '--no-password --no-psqlrc --set ON_ERROR_STOP=1 --tuples-only --no-align',
                  input=statement)

    def components(phase):
        step(phase + ":healthy", lambda: healthy_services(dc("ps", "--all", "--format", "json"), project))
        step(phase + ":http_cors_frontend", lambda: http_checks(frontend_url, api_url))
        for module in ("check_database", "check_redis", "check_worker"):
            step(phase + ":" + module, lambda module=module: dc("exec", "-T", "backend", "python", "-m", "app." + module))

    try:
        step("docker_engine", lambda: command(["docker", "info", "--format", "{{.ServerVersion}}"], env=env))
        step("env_file", lambda: env_file.is_file())
        report["commit"] = step("source_commit", lambda: command(["git", "rev-parse", "HEAD"])).strip()
        report["tracked_changes"] = bool(step("source_tracked_changes", lambda: command(
            ["git", "status", "--porcelain", "--untracked-files=no"])).strip())
        step("compose_config", lambda: dc("config", "--quiet"))
        step("build_and_start", lambda: dc("up", "--build", "-d", "--wait", "--wait-timeout", "180", timeout=1200))
        components("before_restart")
        step("write_probe", lambda: sql(
            f"BEGIN; CREATE SCHEMA {schema}; CREATE TABLE {schema}.probe (value text NOT NULL); "
            f"INSERT INTO {schema}.probe VALUES ('{marker}'); COMMIT;"))
        owned_schema = True
        step("stop", lambda: dc("stop", timeout=90))
        step("restart", lambda: dc("up", "-d", "--wait", "--wait-timeout", "180", timeout=240))
        step("persisted_probe", lambda: sql(f"SELECT value FROM {schema}.probe;").strip() == marker)
        components("after_restart")
        report["automated_checks"] = "passed"
    except Exception:
        # Compose/driver errors can contain passwords; don't put raw output in reports.
        report["error"] = "Check failed; inspect the failed step and local Compose logs."
    finally:
        if owned_schema:
            try:
                step("remove_owned_probe", lambda: sql(f"DROP SCHEMA {schema} CASCADE;"))
            except Exception:
                report["automated_checks"] = "failed"
                report["error"] = "Could not remove this run's probe schema; inspect it before retrying."
        report["finished_at"] = datetime.now(timezone.utc).isoformat()
    return report


def port(value):
    value = int(value)
    if not 1 <= value <= 65535:
        raise argparse.ArgumentTypeError("port must be between 1 and 65535")
    return value


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=ROOT / ".env")
    parser.add_argument("--backend-port", type=port, default=18000)
    parser.add_argument("--frontend-port", type=port, default=15173)
    args = parser.parse_args(argv)
    if args.backend_port == args.frontend_port:
        parser.error("frontend and backend ports must differ")
    report = run_checks(args.env_file.resolve(), args.backend_port, args.frontend_port)
    output = ROOT / "reports" / (report["project"] + ".json")
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Report: {output}")
    print(f"Compose project: {report['project']}; any created containers and volumes are retained.")
    if report["automated_checks"] != "passed":
        print(report["error"], file=sys.stderr)
        return 1
    print("Automated checks passed. Browser, fresh-clone and peer checks still need human confirmation.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
