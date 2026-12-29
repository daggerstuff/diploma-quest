#!/usr/bin/env python3
"""Start the Codemagic iOS build for the commit under test and report its verdict.

GitHub-hosted macOS runners do not start on this account, so the only host that can compile the
SwiftUI widget and the Live Activity is Codemagic. That app has automatic builds switched off,
which made the compile a step somebody had to remember to start in the Codemagic UI - and a gate
nobody starts is not a gate. This script starts `ios-simulator` for the commit being checked and
exits non-zero unless that build finished green, so a Swift change is compiled by the pipeline
instead of by hand.

Exit codes: 0 the build finished, 1 it did not (or could not be started), 2 the gate is not
configured. 2 is a failure on purpose: reporting success without compiling is the exact bug this
gate exists to catch, so a missing token has to be loud rather than quiet.
"""

import argparse
import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

API = "https://api.codemagic.io"
# The Codemagic app that owns codemagic.yaml. Not a secret: it is in every Codemagic URL, and the
# token below is what actually authorises the request.
DEFAULT_APP = "6b229e80ba2ba6a5dd5529e0"
DEFAULT_WORKFLOW = "ios-simulator"
DONE = {"finished"}
FAILED = {"failed", "canceled", "cancelled", "timeout", "skipped", "stopped"}
# The machine has taken the build: from here the wait is for the compile, so the budget that
# bounds it starts. `queued`, `waiting` and `initializing` are deliberately absent, because none
# of them means a machine is working on the build, and an unknown status reads the same way: the
# queue budget can never turn an unfinished compile into a pass.
STARTED = {"preparing", "building", "testing", "publishing"}
# A build id returned by POST /builds is not readable for a moment, and a busy API is not a
# verdict; both are retried until the deadline. Everything else, a bad token above all, is final.
RETRYABLE = {404, 429, 500, 502, 503, 504}

SETUP = """\
::error::CODEMAGIC_API_TOKEN is not set, so the iOS build cannot be started and this gate refuses to report success.
Add a Codemagic API token (Codemagic -> Teams -> Personal account -> API tokens, scope "apps") as
the repository secret CODEMAGIC_API_TOKEN, and optionally CODEMAGIC_APP_ID to override the app.
The token only needs to start and read builds of the app above; see docs/APP_UPDATES.md."""


class GateError(RuntimeError):
    """A request the gate cannot turn into a verdict, with the HTTP status when there was one."""

    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


def call(method, path, token, payload=None, timeout=60):
    """One Codemagic API request, with the API's own error text kept in the message."""
    body = None if payload is None else json.dumps(payload).encode()
    request = urllib.request.Request(API + path, data=body, method=method)
    request.add_header("x-auth-token", token)
    request.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            answer = response.read()
    except urllib.error.HTTPError as error:
        detail = error.read()[:400].decode("utf-8", "replace")
        raise GateError("%s %s answered %s: %s" % (method, path, error.code, detail), error.code)
    except urllib.error.URLError as error:
        raise GateError("%s %s could not be reached: %s" % (method, path, error.reason))
    try:
        return json.loads(answer or b"{}")
    except ValueError:
        raise GateError("%s %s did not answer JSON: %r" % (method, path, answer[:200]))


def start_build(token, app, workflow, branch):
    """Queue one build and return its id."""
    answer = call("POST", "/builds", token, {"appId": app, "workflowId": workflow, "branch": branch})
    build_id = answer.get("buildId")
    if not build_id:
        # Without an id there is nothing to wait for, and treating that as success is how a
        # misconfigured workflow id would green the gate forever.
        raise GateError("Codemagic accepted the request but returned no buildId: %r" % (answer,))
    return build_id


def build_of(token, build_id):
    """The current state of one build."""
    return call("GET", "/builds/" + build_id, token).get("build") or {}


def cancel_build(token, build_id):
    """Cancel a build the gate is abandoning, releasing the machine it would hold.

    A build left waiting at the deadline keeps its place in the shared queue and starves the
    next attempt, so giving up cancels it. A build that already ended answers 409, which is
    not an error: there is nothing left to release.
    """
    try:
        call("POST", "/builds/" + build_id + "/cancel", token)
    except GateError as error:
        if error.status == 409:
            return "it had already ended"
        print("build %s: cancel answered %s" % (build_id, error), flush=True)
        return "the cancel did not go through"
    return "cancelled"


def same_commit(left, right):
    """Codemagic reports the full SHA, the caller may pass a short one, so prefixes match both ways."""
    if not left or not right:
        return True
    return left.startswith(right) or right.startswith(left)


def commit_hash(build):
    """The SHA a build compiled.

    The API answers `commit` as an object (`hash`, `commitMessage`, `authorName`, ...), not as a
    string. Reading it with `str()` compares the object's repr against a SHA, so every finished
    build failed the gate with a message that began `the build compiled {'authorAvat`.
    """
    commit = build.get("commit")
    if isinstance(commit, dict):
        return str(commit.get("hash") or "")
    return str(commit or "")


# The paths the iOS compile reads. A later commit may only vouch for the commit under test when
# it changed none of them, so a green build of a moved master still proves what was tested.
COMPILE_INPUTS = ("ios", "codemagic.yaml")


def _git(repo, arguments, env=None, timeout=120):
    """One git command in `repo`; a missing git or a hang is a failed check, never a pass."""
    environment = dict(os.environ, GIT_TERMINAL_PROMPT="0")
    environment.update(env or {})
    try:
        return subprocess.run(
            ["git", "-C", repo] + arguments,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            env=environment,
            timeout=timeout,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None


def is_ancestor(repo, ancestor, descendant):
    """True when `descendant` contains `ancestor`.

    Codemagic can only build a branch, so a push to master can be compiled as a later master
    commit when another push lands while the build queues. A commit git does not know, or an
    unavailable git, is not an ancestor; fetch_branch brings a tip that landed after checkout.
    """
    if not ancestor or not descendant:
        return False
    result = _git(repo, ["merge-base", "--is-ancestor", ancestor, descendant])
    return result is not None and result.returncode == 0


def same_compile_inputs(repo, expected, built):
    """True when nothing the iOS compile reads changed between the two commits.

    Ancestry alone would let a later commit that edits `ios/**` vouch for an earlier one: the
    earlier commit was never compiled, and its own run is the one that has to say so. The diff is
    asked over the compile-input pathspec and answered by its exit code, because parsing
    `--name-only` misses two cases: rename detection reports only the destination of a file moved
    out of `ios/`, and Git quotes a non-ASCII path so a prefix test no longer matches it. Unknown
    commits, an unreadable diff and a missing git all fail closed.
    """
    if not expected or not built:
        return False
    result = _git(
        repo,
        ["diff", "--quiet", "--no-ext-diff", "--no-renames", expected, built, "--"] + list(COMPILE_INPUTS),
    )
    return result is not None and result.returncode == 0


def auth_env(token):
    """Git config that authenticates one command, kept out of argv and .git/config."""
    if not token:
        return {}
    header = base64.b64encode(("x-access-token:%s" % token).encode()).decode()
    return {
        "GIT_CONFIG_COUNT": "1",
        "GIT_CONFIG_KEY_0": "http.extraheader",
        "GIT_CONFIG_VALUE_0": "AUTHORIZATION: basic %s" % header,
    }


def fetch_branch(repo, branch, token=""):
    """Bring the branch tip the build may have compiled into the checkout.

    The build queues for minutes, so master can advance after this job's checkout; without the
    fetch, a green build of the new tip is rejected for a commit the runner never saw. A fetch
    that fails leaves the verdict fail-closed.
    """
    if not branch:
        return False
    refspec = "+refs/heads/%s:refs/remotes/origin/%s" % (branch, branch)
    result = _git(repo, ["fetch", "--quiet", "--no-tags", "origin", refspec], env=auth_env(token))
    return result is not None and result.returncode == 0


def verdict(build, expected_sha="", contains=None):
    """(state, reason) where state is "pass", "fail" or "pending".

    `contains(expected, built)` may vouch for a build of a later commit; without it the build has
    to be of the commit under test, because a green build of an unrelated commit proves nothing.
    """
    status = str(build.get("status") or "").lower()
    if status not in DONE and status not in FAILED:
        return "pending", "Codemagic is %s" % (status or "unreachable")
    commit = commit_hash(build)
    if expected_sha and not commit:
        # A build that names no commit proves nothing about the one under test.
        return "fail", "the build reported no commit, so the commit under test %s is unproven" % (
            expected_sha[:12],
        )
    same = same_commit(commit, expected_sha)
    moved_on = not same and bool(contains and contains(expected_sha, commit))
    if not same and not moved_on:
        return "fail", "the build compiled %s, not the commit under test %s" % (
            commit[:12] or "an unknown commit",
            expected_sha[:12],
        )
    if status in FAILED:
        return "fail", "Codemagic reported %s" % status
    if moved_on:
        return "pass", "Codemagic reported finished on %s, which contains the commit under test %s" % (
            commit[:12],
            expected_sha[:12],
        )
    return "pass", "Codemagic reported finished"


def failed_steps(build):
    """The build actions that did not finish green, so a red gate names the step it died in.

    A failed build otherwise answers "Codemagic reported failed" and nothing else, which is a
    dead end for whoever has to fix it: the step is in the build's own `buildActions`, and the
    gate is already holding the build when it reports.
    """
    steps = []
    for action in (build or {}).get("buildActions") or []:
        status = str(action.get("status") or "").lower()
        if status in ("success", "skipped"):
            continue
        steps.append("%s: %s" % (action.get("name") or "an unnamed step", status or "no status"))
    return steps


def wait_for(
    token,
    build_id,
    expected_sha="",
    timeout=3600,
    interval=20,
    clock=time.monotonic,
    sleep=time.sleep,
    contains=None,
    cancel=None,
    queue_timeout=None,
):
    """Poll until the build reaches a verdict or a budget runs out.

    Two budgets, because the two waits answer different questions. `queue_timeout` bounds the wait
    for a machine; `timeout` bounds the compile, which starts at the poll that first reports a
    status in STARTED. Codemagic's mac_mini_m2 is shared and not reservable, and on 2026-12-01
    this very gate spent 38 of its 40 minutes queued and was killed mid-compile: one budget spent
    on the queue reports a starved account as a failing commit.
    `queue_timeout=None` keeps a single budget for both, the behaviour callers had before.

    `cancel()` is called once when a budget runs out with the build unproven, so an abandoned build
    does not sit in the queue holding a machine the next attempt needs.
    """
    if queue_timeout is None:
        queue_timeout = timeout
    queue_deadline = clock() + queue_timeout
    build_deadline = None
    while True:
        try:
            build = build_of(token, build_id)
        except GateError as error:
            if error.status not in RETRYABLE:
                raise
            # The 2026-11-26 master run died here: POST /builds answered with an id and the
            # first GET answered 404 milliseconds later, so the gate failed on a build that
            # existed and then ran green. Unregistered is pending, not a verdict.
            print("build %s: %s" % (build_id, error), flush=True)
            build = None
        if build is not None:
            state, reason = verdict(build, expected_sha, contains)
            print("build %s: %s" % (build_id, reason), flush=True)
            if state != "pending":
                return state, reason, build
        now = clock()
        if build_deadline is None and build is not None:
            # The machine picked the build up between polls; from here the compile is what is being
            # waited for, and the queue in front of it is a spent cost rather than part of this
            # budget. The clock read is the one the deadline check needs anyway.
            #
            # Membership, not exclusion: a build record Codemagic has made and not yet given a
            # machine reports `initializing`, and on 2026-12-01 a run that read it once
            # and then `queued` for 179 polls was reported as "the build did not finish within
            # 3600 seconds" - an hour of queue time charged to the compile budget, and a starved
            # account named as a compile failure of the commit under test.
            if str(build.get("status") or "").lower() in STARTED:
                build_deadline = now + timeout
        # A build still running, still queued, or still unreadable at its budget is not a pass; it
        # is an unanswered gate. The sleep is clamped so one last poll cannot land an interval past
        # the budget and turn a timeout into a verdict.
        if build_deadline is None:
            if now < queue_deadline:
                sleep(min(interval, max(0.0, queue_deadline - clock())))
                continue
            if build is None:
                return "fail", "the build could not be read within %d seconds" % queue_timeout, {}
            released = ""
            if cancel is not None:
                released = " after cancelling it: %s" % cancel()
            # No machine ever picked the build up, so this run says nothing about the commit under
            # test; naming the queue keeps a starved account from reading like a compile failure.
            return (
                "fail",
                "the build never started within %d seconds: the shared build queue had "
                "no free machine%s" % (queue_timeout, released),
                build,
            )
        if now >= build_deadline:
            released = ""
            if cancel is not None:
                released = " after cancelling it: %s" % cancel()
            return "fail", "the build did not finish within %d seconds%s" % (timeout, released), build
        sleep(min(interval, max(0.0, build_deadline - clock())))


def main(argv=None, environ=None):
    parser = argparse.ArgumentParser(description="Compile the iOS app on Codemagic and gate on the verdict.")
    parser.add_argument("--app", help="Codemagic app id (default: $CODEMAGIC_APP_ID or the project app)")
    parser.add_argument("--workflow", default=DEFAULT_WORKFLOW, help="workflow id from codemagic.yaml")
    parser.add_argument("--branch", help="branch to build (default: $GITHUB_HEAD_REF, $GITHUB_REF_NAME, master)")
    parser.add_argument("--sha", default="", help="commit the build must compile (default: $GATE_SHA, then $GITHUB_SHA)")
    parser.add_argument("--timeout", type=int, default=3600, help="seconds to wait for the build")
    parser.add_argument(
        "--queue-timeout",
        type=int,
        default=3600,
        help="seconds to wait for a free machine before the build starts",
    )
    parser.add_argument("--interval", type=int, default=20, help="seconds between polls")
    parser.add_argument(
        "--repo", default=".", help="checkout used to tell whether the built commit contains the tested one"
    )
    arguments = parser.parse_args(argv)
    environ = os.environ if environ is None else environ

    token = environ.get("CODEMAGIC_API_TOKEN", "")
    if not token:
        print(SETUP, file=sys.stderr)
        return 2
    app = arguments.app or environ.get("CODEMAGIC_APP_ID") or DEFAULT_APP
    branch = (
        arguments.branch
        or environ.get("GITHUB_HEAD_REF")
        or environ.get("GITHUB_REF_NAME")
        or "master"
    )
    # GATE_SHA wins because on a pull request GitHub's own GITHUB_SHA is the merge commit, which
    # does not exist on the head branch Codemagic builds.
    expected_sha = arguments.sha or environ.get("GATE_SHA") or environ.get("GITHUB_SHA", "")

    # A push to the default branch may be compiled as a later master commit (see is_ancestor); a
    # pull request is only ever proven by its own head commit, which the next push re-checks anyway.
    repo, github_token = arguments.repo, environ.get("GITHUB_TOKEN", "")

    def contains(expected, built):
        if not is_ancestor(repo, expected, built) and not fetch_branch(repo, branch, github_token):
            return False
        return is_ancestor(repo, expected, built) and same_compile_inputs(repo, expected, built)

    vouch = contains if environ.get("GITHUB_EVENT_NAME") == "push" else None

    try:
        build_id = start_build(token, app, arguments.workflow, branch)
        print("started %s on %s for %s" % (arguments.workflow, branch, build_id), flush=True)
        print("https://codemagic.io/app/%s/build/%s" % (app, build_id), flush=True)
        state, reason, build = wait_for(
            token,
            build_id,
            expected_sha,
            timeout=arguments.timeout,
            queue_timeout=arguments.queue_timeout,
            interval=arguments.interval,
            contains=vouch,
            cancel=lambda: cancel_build(token, build_id),
        )
    except GateError as error:
        print("::error::%s" % error, file=sys.stderr)
        return 1
    if state != "pass":
        for step in failed_steps(build):
            print("build %s: failed at %s" % (build_id, step), flush=True)
        print("::error::iOS compile gate: %s" % reason, file=sys.stderr)
        return 1
    print("iOS compile gate: %s" % reason)
    return 0


if __name__ == "__main__":
    sys.exit(main())
