"""The deploy gate for DQ_PROXY_SECRET (DIP-195).

Compose defaults the shared secret to empty so a restart never breaks, which means an
operator who never sets it keeps the forgeable-header behaviour. The requirement is
enforced where a release is decided: do_deploy refuses to land a commit while the
deployment environment has no non-empty DQ_PROXY_SECRET.
"""

import runpy
from pathlib import Path

import pytest


REPO = Path(__file__).resolve().parents[2]


def _module():
    return runpy.run_path(str(Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"))


@pytest.mark.parametrize(
    "body,expected",
    [
        ("DQ_DOMAIN=quest.example\nDQ_PROXY_SECRET=s3cret-value\n", True),
        ('DQ_PROXY_SECRET="s3cret-value"\n', True),
        ("DQ_PROXY_SECRET='s3cret-value'\n", True),
        ("DQ_PROXY_SECRET=\n", False),
        ('DQ_PROXY_SECRET=""\n', False),
        ("DQ_PROXY_SECRET=   \n", False),
        ("DQ_DOMAIN=quest.example\n", False),
        ("# DQ_PROXY_SECRET=s3cret-value\n", False),
    ],
)
def test_a_non_empty_secret_in_the_environment_file_passes(tmp_path, body, expected):
    env_file = tmp_path / "deployment.env"
    env_file.write_text(body, encoding="utf-8")
    assert _module()["proxy_secret_configured"](str(env_file)) is expected


def test_a_missing_environment_file_is_not_configured(tmp_path):
    assert _module()["proxy_secret_configured"](str(tmp_path / "absent.env")) is False


def test_a_deploy_without_the_secret_is_refused_before_anything_runs(monkeypatch, tmp_path, capsys):
    module = _module()
    env_file = tmp_path / "deployment.env"
    env_file.write_text("DQ_DOMAIN=quest.example\n", encoding="utf-8")
    main = module["main"]
    monkeypatch.setitem(main.__globals__, "ENV_FILE", str(env_file))
    calls = []

    def fake_deploy(sha, **kwargs):
        calls.append(sha)

    monkeypatch.setitem(main.__globals__, "do_deploy", fake_deploy)
    monkeypatch.setattr("sys.argv", ["dq-ops.py", "deploy", "a" * 40])
    with pytest.raises(SystemExit) as refused:
        main()
    assert refused.value.code == 3, "the refusal carries the gate's exit code"
    assert calls == [], "do_deploy never runs without the secret"
    assert "DQ_PROXY_SECRET" in capsys.readouterr().out


def test_a_deploy_with_the_secret_reaches_do_deploy(monkeypatch, tmp_path):
    module = _module()
    env_file = tmp_path / "deployment.env"
    env_file.write_text("DQ_PROXY_SECRET=a-real-secret\n", encoding="utf-8")
    main = module["main"]
    monkeypatch.setitem(main.__globals__, "ENV_FILE", str(env_file))
    calls = []

    def fake_deploy(sha, **kwargs):
        calls.append(sha)

    monkeypatch.setitem(main.__globals__, "do_deploy", fake_deploy)
    monkeypatch.setattr("sys.argv", ["dq-ops.py", "deploy", "b" * 40])
    main()
    assert calls == ["b" * 40], "the deploy runs once the gate passes"
