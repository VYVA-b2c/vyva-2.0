"""Static wizard handoff. No Sites credentials or provider calls."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from datetime import datetime

REPO = "VYVA-b2c/vyva-2.0"
OWNER = 210085775
DIST = Path("sites/vyva-demo/dist")


def run(*args):
    return subprocess.check_output(args, text=True).strip()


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


def gate(sha, tree):
    if os.environ["GITHUB_EVENT_NAME"] != "push" or os.environ["GITHUB_REF"] != "refs/heads/main":
        return False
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
                or r["conclusion"] != "success"
                or number not in [p["number"] for p in r["pull_requests"]]):
            continue
        comments = json.loads(run("gh", "api", "--paginate", "--slurp",
                              f"repos/{REPO}/issues/{number}/comments?per_page=100"))
        return approved([c for page in comments for c in page], head,
                        a["created_at"], pr["merged_at"])
    return False


def main():
    test_gate()
    sha = run("git", "rev-parse", "HEAD")
    tree = run("git", "rev-parse", f"HEAD:{DIST}")
    if sys.argv[1:] == ["gate"]:
        if gate(sha, tree):
            output("approved", "yes")
        else:
            print("No matching approved preview. Skipping release.")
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
