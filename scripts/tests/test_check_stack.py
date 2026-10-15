import importlib.util
import io
import json
from pathlib import Path
import re
import subprocess

import pytest


spec = importlib.util.spec_from_file_location("check_stack", Path(__file__).parents[1] / "check_stack.py")
stack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stack)


def states(project="test"):
    return [{"Project": project, "Service": name, "State": "running", "Health": "healthy"}
            for name in sorted(stack.SERVICES)]


@pytest.mark.parametrize("as_lines", [True, False])
def test_accepts_compose_json_lines_and_array(as_lines):
    rows = states()
    output = "\n".join(json.dumps(row) for row in rows) if as_lines else json.dumps(rows)
    assert stack.healthy_services(output, "test")


@pytest.mark.parametrize("change", ["missing", "duplicate", "stopped", "unhealthy", "foreign"])
def test_all_five_services_must_be_healthy_in_this_project(change):
    rows = states()
    if change == "missing":
        rows.pop()
    elif change == "duplicate":
        rows[-1] = rows[0]
    elif change == "stopped":
        rows[0]["State"] = "exited"
    elif change == "unhealthy":
        rows[0]["Health"] = "unhealthy"
    else:
        rows[0]["Project"] = "other"
    assert not stack.healthy_services(json.dumps(rows), "test")


def fake_commands(monkeypatch, *, changed_probe=False, build_fails=False, sql_fails=None):
    calls = []
    marker = None

    def command(args, **kwargs):
        nonlocal marker
        calls.append((args, kwargs))
        if args[:2] == ["git", "rev-parse"]:
            return "example-commit\n"
        if args[0] == "git" or args[1] == "info":
            return ""
        if "up" in args and build_fails:
            raise subprocess.CalledProcessError(1, args, stderr="driver password must not be published")
        if "ps" in args:
            project = args[args.index("--project-name") + 1]
            return json.dumps(states(project))
        statement = kwargs.get("input") or ""
        if ((sql_fails == "create" and "CREATE SCHEMA" in statement)
                or (sql_fails == "drop" and "DROP SCHEMA" in statement)):
            raise subprocess.CalledProcessError(1, args, stderr="private SQL error")
        if "INSERT INTO" in statement:
            marker = re.search(r"VALUES \('(probe_[0-9a-f]+)'\)", statement)[1]
        if "SELECT value" in statement:
            return "wrong\n" if changed_probe else marker + "\n"
        return ""

    monkeypatch.setattr(stack, "command", command)
    monkeypatch.setattr(stack, "http_checks", lambda *a: None)
    return calls


def test_full_sequence_uses_own_project_and_removes_only_own_probe(monkeypatch, tmp_path):
    env_file = tmp_path / ".env"
    env_file.write_text("POSTGRES_PASSWORD=example\n", encoding="utf-8")
    calls = fake_commands(monkeypatch)
    report = stack.run_checks(env_file, 18000, 15173)
    assert report["automated_checks"] == "passed"
    assert report["browser_check"] == report["another_participant_check"] == report["fresh_clone_check"] == "pending"
    compose_calls = [(args, kw) for args, kw in calls if args[:2] == ["docker", "compose"]]
    assert all(args[args.index("--project-name") + 1] == report["project"] for args, kw in compose_calls)
    assert report["project"].startswith("nutriai-s09-")
    commands = [args for args, kw in compose_calls]
    assert sum("up" in args for args in commands) == 2
    assert sum("stop" in args for args in commands) == 1
    assert all("down" not in args and "-v" not in args and "--volumes" not in args for args in commands)
    statements = [kw.get("input", "") for args, kw in compose_calls if kw.get("input")]
    assert "CREATE SCHEMA " + report["probe_schema"] in statements[0]
    assert statements[-1] == "DROP SCHEMA " + report["probe_schema"] + " CASCADE;"
    assert all(kw["env"]["CORS_ORIGINS"] == '["http://localhost:15173"]' for args, kw in compose_calls)


def test_changed_persistent_value_fails_and_still_cleans_probe(monkeypatch, tmp_path):
    env_file = tmp_path / ".env"
    env_file.touch()
    calls = fake_commands(monkeypatch, changed_probe=True)
    report = stack.run_checks(env_file, 18000, 15173)
    assert report["automated_checks"] == "failed"
    assert {"name": "persisted_probe", "status": "failed"} in report["steps"]
    assert any("DROP SCHEMA" in (kw.get("input") or "") for args, kw in calls)


def test_build_failure_never_stops_stack_or_drops_a_schema_and_hides_output(monkeypatch, tmp_path):
    env_file = tmp_path / ".env"
    env_file.touch()
    calls = fake_commands(monkeypatch, build_fails=True)
    report = stack.run_checks(env_file, 18000, 15173)
    assert report["automated_checks"] == "failed"
    assert all("stop" not in args and not kw.get("input") for args, kw in calls)
    assert "password" not in json.dumps(report)


def test_missing_docker_generates_failure_report_without_success(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(stack, "ROOT", tmp_path)
    monkeypatch.setattr(stack, "command", lambda *a, **kw: (_ for _ in ()).throw(FileNotFoundError("secret")))
    assert stack.main([]) == 1
    report = json.loads(next((tmp_path / "reports").glob("*.json")).read_text(encoding="utf-8"))
    assert report["steps"] == [{"name": "docker_engine", "status": "failed"}]
    assert report["automated_checks"] == "failed"
    assert "secret" not in json.dumps(report)
    assert "Automated checks passed" not in capsys.readouterr().out


@pytest.mark.parametrize("failure", ["create", "drop"])
def test_probe_creation_or_cleanup_failure_never_reports_success(monkeypatch, tmp_path, failure):
    env_file = tmp_path / ".env"
    env_file.touch()
    calls = fake_commands(monkeypatch, sql_fails=failure)
    report = stack.run_checks(env_file, 18000, 15173)
    assert report["automated_checks"] == "failed"
    drops = [kw["input"] for args, kw in calls if "DROP SCHEMA" in (kw.get("input") or "")]
    assert len(drops) == (1 if failure == "drop" else 0)
    assert "private SQL error" not in json.dumps(report)


@pytest.mark.parametrize("fault", [None, "cors", "bundle", "external"])
def test_http_checks_validate_cors_and_served_bundle(monkeypatch, fault):
    def request(url, **kwargs):
        url = url.full_url if hasattr(url, "full_url") else url
        if url.endswith("/health/db"):
            body = '{"status":"ok","database":"postgresql"}'
        elif url.endswith("/health"):
            body = '{"status":"ok","service":"nutriai-api"}'
        elif url.endswith(".js"):
            body = "wrong api" if fault == "bundle" else 'const url="http://localhost:18000";'
        else:
            source = "http://external.invalid/main.js" if fault == "external" else "/assets/main.js"
            body = '<div id="root"></div><script type="module" src="' + source + '"></script>'
        response = io.BytesIO(body.encode())
        response.status = 200
        response.headers = {"Access-Control-Allow-Origin": "bad" if fault == "cors" else "http://localhost:15173"}
        return response

    monkeypatch.setattr(stack, "urlopen", request)
    if fault:
        with pytest.raises(RuntimeError):
            stack.http_checks("http://localhost:15173", "http://localhost:18000")
    else:
        stack.http_checks("http://localhost:15173", "http://localhost:18000")
