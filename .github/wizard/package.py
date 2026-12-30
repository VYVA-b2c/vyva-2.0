"""Static wizard handoff. No Sites credentials or provider calls."""
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
from datetime import datetime

REPO = "VYVA-b2c/vyva-2.0"
OWNER = 210085775
DIST = Path("sites/vyva-demo/dist")


def run(*args):
    return subprocess.check_output(args, encoding="utf-8").strip()


def output(key, value):
    with open(os.environ["GITHUB_OUTPUT"], "a") as f:
        print(f"{key}={value}", file=f)


def approved(comments, head, uploaded, merged):
    # The last owner command wins. Edits cannot become approvals.
    commands = [c for c in comments if c["user"]["id"] == OWNER
                and c["body"].strip().startswith("/publish-vyva")]
    if not commands:
        return False
    last = max(commands, key=lambda c: c["id"])
    return (last["body"] == "/publish-vyva " + head
            and last["created_at"] == last["updated_at"]
            and datetime.fromisoformat(uploaded) < datetime.fromisoformat(last["created_at"])
            <= datetime.fromisoformat(merged))


def test_gate():
    def case(comments):
        return approved(comments, "abc", "2026-01-01T10:00:00Z", "2026-01-01T12:00:00Z")
    t = "2026-01-01T11:00:00Z"
    ok = dict(id=1, user={"id": OWNER}, body="/publish-vyva abc", created_at=t, updated_at=t)
    assert case([ok]) and not case([])
    for change in (dict(user={"id": 1}), dict(body="/publish-vyva old"),
                   dict(updated_at="2026-01-01T11:02:00Z"),
                   dict(body="/publish-vyva cancel"), dict(body="/publish-vyva abc\nx")):
        assert not case([dict(ok, **change)])
    for wrong in ("09", "13"):
        date = t.replace("T11", "T" + wrong)
        assert not case([dict(ok, created_at=date, updated_at=date)])
    assert not case([ok, dict(ok, id=2, body="/publish-vyva cancel")])


def api(path):
    return json.loads(run("gh", "api", "repos/" + REPO + "/" + path))


POLICY = """<meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'none'; form-action 'none'; object-src 'none'; base-uri 'none'; worker-src 'none'; frame-src 'self'">"""
BLOCK_MIC = """<script>
(() => {
  function lock(target, key, value) {
    Object.defineProperty(target, key, {value, writable:false, configurable:false});
    if (target[key] !== value) throw Error('Review guard');
  }
  try {
    for (const key of ['SpeechRecognition','webkitSpeechRecognition',
                       'speechSynthesis','SpeechSynthesisUtterance'])
      lock(window, key, undefined);
    // The local activity picker is a srcdoc frame with its own Window.
    // Install the same guard before its first script, including on reload.
    if (typeof HTMLIFrameElement !== 'undefined') {
      const proto = HTMLIFrameElement.prototype;
      const native = Object.getOwnPropertyDescriptor(proto, 'srcdoc');
      const code = document.currentScript.textContent;
      if (!native?.set || !code) throw Error('Review frame guard');
      Object.defineProperty(proto, 'srcdoc', {
        configurable:false, enumerable:native.enumerable, get:native.get,
        set(html) {
          const content=String(html).trimStart().replace(/^<!doctype html>/i,'');
          native.set.call(this, '<!doctype html><script>'+code+'<'+'/script>'+content);
        }
      });
    }
    const deny = () => Promise.reject(new Error('Private preview'));
    if (navigator.mediaDevices) lock(navigator.mediaDevices, 'getUserMedia', deny);
    for (const key of ['getUserMedia','webkitGetUserMedia','mozGetUserMedia'])
      if (key in navigator) lock(navigator, key, undefined);
  } catch {
    const policy = document.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    policy.content = "default-src 'none'; script-src 'none'";
    document.head.append(policy);
    window.stop();
    document.documentElement.textContent = 'Private review unavailable';
  }
})();
</script>"""


def review_copy(folder):
    for page in folder.rglob("*.html"):
        data = page.read_bytes()
        mark = re.search(rb'<meta\s+charset=["\']?utf-8["\']?\s*/?>', data, re.I)
        if not mark or b"<script" in data[:mark.end()].lower():
            raise ValueError(f"No safe insertion point in {page}")
        offset = mark.end()
        page.write_bytes(data[:offset] + (POLICY + BLOCK_MIC).encode() + data[offset:])


def receipt_ok(pr, artifact, tree, commit):
    """Require the connected owner to merge this exact reviewed revision."""
    sha = pr["head"]["sha"]
    number = pr["number"]
    if not (pr["merged_by"]["id"] == OWNER and pr["merge_commit_sha"] == commit["sha"]
            and len(commit["parents"]) == 2 and commit["parents"][1]["sha"] == sha
            and datetime.fromisoformat(artifact["created_at"]) < datetime.fromisoformat(pr["merged_at"])):
        return False
    prefix = f"VYVA chat relay v1 PR={number} head={sha} dist={tree} artifact={artifact['id']} review="
    body = commit["commit"]["message"].strip().partition("\n\n")[2]
    # The digest identifies a private review. Never put the chat reply or code in Git.
    return re.fullmatch(re.escape(prefix) + r"[0-9a-f]{64}", body) is not None


def test_receipt():
    head = "b" * 40
    tree = "a" * 40
    pr = dict(number=7, head=dict(sha=head), merged_by=dict(id=OWNER),
              merge_commit_sha="m", merged_at="2026-01-02T00:00:00Z")
    a = dict(id=14, created_at="2026-01-01T00:00:00Z")
    msg = f"Merge\n\nVYVA chat relay v1 PR=7 head={head} dist={tree} artifact=14 review=" + "c"*64
    commit = dict(sha="m", parents=[{}, dict(sha=head)], commit=dict(message=msg))
    assert receipt_ok(pr, a, tree, commit)
    for change in (dict(number=8), dict(head=dict(sha="x")), dict(merged_by=dict(id=1)),
                   dict(merge_commit_sha="other"), dict(merged_at=a["created_at"])):
        assert not receipt_ok(dict(pr, **change), a, tree, commit)
    assert not receipt_ok(pr, dict(a, id=15), tree, commit)
    assert not receipt_ok(pr, a, "other", commit)
    for text in ("Merge", msg + " extra", msg[:-1]):
        assert not receipt_ok(pr, a, tree, dict(commit, commit=dict(message=text)))


def preview_matches_pr(pr, artifact, preview_run, merge, *, fetch=api):
    number = pr["number"]
    associations = preview_run.get("pull_requests")
    if associations != []:
        return any(link["number"] == number for link in associations or ())

    # GitHub can clear the workflow run's PR associations after a merge.
    # Require the exact head to point independently to this one merged PR.
    head = pr["head"]["sha"]
    branch = pr["head"]["ref"]
    source = artifact["workflow_run"]
    repo = preview_run["repository"]
    if (preview_run["head_branch"] != branch or source["head_branch"] != branch
            or source["head_sha"] != head or source["id"] != preview_run["id"]
            or repo["full_name"] != REPO or preview_run["head_repository"]["full_name"] != REPO
            or source["repository_id"] != repo["id"] or source["head_repository_id"] != repo["id"]
            or merge["sha"] != pr["merge_commit_sha"]
            or len(merge["parents"]) != 2 or merge["parents"][1]["sha"] != head
            or not (datetime.fromisoformat(pr["created_at"])
                    <= datetime.fromisoformat(preview_run["created_at"])
                    <= datetime.fromisoformat(artifact["created_at"])
                    < datetime.fromisoformat(pr["merged_at"]))):
        return False
    linked = fetch(f"commits/{head}/pulls?per_page=2")
    if len(linked) != 1:
        return False
    match = linked[0]
    return (match["number"] == number and match["merge_commit_sha"] == merge["sha"]
            and match["head"]["sha"] == head and match["head"]["ref"] == branch
            and (match["head"]["repo"] or {}).get("full_name") == REPO
            and match["base"]["ref"] == "main")


def test_preview_matches_pr():
    head = "b" * 40
    pr = dict(number=7, head=dict(sha=head, ref="feature", repo=dict(full_name=REPO)),
              base=dict(ref="main"), merge_commit_sha="m",
              created_at="2026-01-01T10:00:00Z", merged_at="2026-01-01T13:00:00Z")
    repo = dict(id=14, full_name=REPO)
    preview_run = dict(id=15, pull_requests=[], repository=repo, head_repository=repo,
                       head_branch="feature", created_at="2026-01-01T11:00:00Z")
    artifact = dict(created_at="2026-01-01T12:00:00Z",
                    workflow_run=dict(id=15, head_sha=head, head_branch="feature",
                                      repository_id=14, head_repository_id=14))
    merge = dict(sha="m", parents=[{}, dict(sha=head)])

    def case(run=preview_run, asset=artifact, commit=merge, linked=None):
        def fetch(path):
            assert path == f"commits/{head}/pulls?per_page=2"
            return [pr] if linked is None else linked
        return preview_matches_pr(pr, asset, run, commit, fetch=fetch)

    assert case()
    assert case(run=dict(preview_run, pull_requests=[dict(number=7)]), linked=[])
    assert not case(run=dict(preview_run, pull_requests=[dict(number=8)]))
    assert not case(run=dict(preview_run, pull_requests=None))
    assert not case(run=dict(preview_run, head_branch="other"))
    assert not case(asset=dict(artifact, created_at=pr["merged_at"]))
    assert not case(asset=dict(artifact, workflow_run=dict(artifact["workflow_run"], head_repository_id=99)))
    assert not case(commit=dict(merge, parents=[{}, dict(sha="other")]))
    assert not case(linked=[])
    assert not case(linked=[pr, dict(pr, number=8)])
    assert not case(linked=[dict(pr, number=8)])
    assert not case(linked=[dict(pr, merge_commit_sha="other")])


def verify_release(sha, tree, *, allow_chat_receipt=True):
    prs = [p for p in api(f"commits/{sha}/pulls") if p["merged_at"]
           and p["merge_commit_sha"] == sha and p["base"]["ref"] == "main"
           and (p["head"]["repo"] or {}).get("full_name") == REPO]
    if len(prs) != 1:
        return False
    pr = prs[0]
    head = pr["head"]["sha"]
    number = pr["number"]
    name = f"wizard-preview-{head}-{tree}"
    candidates = api(f"actions/artifacts?name={name}&per_page=100")["artifacts"]
    for a in sorted(candidates, key=lambda x: x["id"], reverse=True):
        if a["expired"] or a["name"] != name:
            continue
        r = api("actions/runs/" + str(a["workflow_run"]["id"]))
        if (r["head_sha"] != head or r["event"] != "pull_request"
                or r["path"] != ".github/workflows/vyva-wizard.yml"
                or r["conclusion"] != "success"):
            continue
        merge = api(f"commits/{sha}")
        if not preview_matches_pr(pr, a, r, merge):
            continue
        if allow_chat_receipt and receipt_ok(api(f"pulls/{number}"), a, tree, merge):
            output("chat_candidate", "yes")
            return False
        comments = json.loads(run("gh", "api", "--paginate", "--slurp",
                              f"repos/{REPO}/issues/{number}/comments?per_page=100"))
        return approved([c for page in comments for c in page], head,
                        a["created_at"], pr["merged_at"])
    return False


def recover_release(merge_sha, head, tree):
    if (os.environ["GITHUB_EVENT_NAME"] != "workflow_dispatch"
            or os.environ["GITHUB_REF"] != "refs/heads/main"
            or not re.fullmatch(r"[0-9a-f]{40}", merge_sha)):
        raise SystemExit("Recovery requires a full merge SHA and a manual run on main.")
    if (api("git/ref/heads/main")["object"]["sha"] != head
            or subprocess.run(["git", "merge-base", "--is-ancestor", merge_sha, head]).returncode != 0
            or run("git", "rev-parse", f"{merge_sha}:{DIST.as_posix()}") != tree):
        raise SystemExit("The requested merge is not on current main with the same demo files.")
    if not verify_release(merge_sha, tree, allow_chat_receipt=False):
        raise SystemExit("No matching approved preview was found for the requested merge.")
    output("approved", "yes")
    output("release_sha", merge_sha)


def main():
    test_gate()
    test_receipt()
    test_preview_matches_pr()
    sha = run("git", "rev-parse", "HEAD")
    tree = run("git", "rev-parse", f"HEAD:{DIST.as_posix()}")
    if sys.argv[1:] == ["gate"]:
        if (os.environ["GITHUB_EVENT_NAME"] == "push"
                and os.environ["GITHUB_REF"] == "refs/heads/main"
                and verify_release(sha, tree)):
            output("approved", "yes")
        else:
            print("No legacy GitHub approval. No automatic release.")
        return
    if sys.argv[1:] == ["recover"]:
        recover_release(os.environ.get("RELEASE_MERGE_SHA", ""), sha, tree)
        return
    for part in (DIST, *DIST.parents, *DIST.rglob("*")):
        if part.is_symlink():
            raise ValueError(f"Unexpected symlink {part}")
    for name in ("index.html", "welcome.html", "activities56.js", "entry59.js", "voice-public.js"):
        if not (DIST / name).stat().st_size:
            raise ValueError(name)
    if os.environ["GITHUB_EVENT_NAME"] == "pull_request":
        out = Path("wizard-out")
        out.mkdir()
        shutil.copytree(DIST, out / "dist")
        shutil.copytree(DIST, out / "review")
        review_copy(out / "review")
        shutil.copyfile(".github/wizard/preview.py", out / "preview.py")
        (out / "REVIEW.txt").write_text(
            f"VYVA wizard {sha}\nStatic tree {tree}\n"
            "From the extracted folder run python3 -I preview.py and open the printed URL.\n"
            "Review the manual flow. External connections and microphone access are blocked.\n"
            "Stop with Ctrl+C. Do not enter real personal data.\n")
    output("sha", sha)
    output("tree", tree)


if __name__ == "__main__":
    main()
