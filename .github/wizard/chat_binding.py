"""Offline release checks for the authenticated VYVA chat handler.

Never run code from a PR to process an approval. Supply verified platform metadata
to these checks from the trusted owner conversation, never from repository text.
"""
from hashlib import sha256
from secrets import token_hex

THREAD = "6b11509f-ede4-83eb-8e08-e95c559000e2"


def issue(pr, head, tree, artifact, private_version, base):
    nonce = token_hex(16)
    binding = f"{THREAD}|{pr}|{head}|{tree}|{artifact}|{private_version}|{base}|{nonce}"
    digest = sha256(binding.encode()).hexdigest()
    return binding, digest, "Approve " + digest[:10]


def allow(binding, *, thread, direct_owner, reply, current, latest, checks,
          used, cancelled, merged=False, candidate=None, live_tree=None):
    if not direct_owner or thread != THREAD or not latest or cancelled or used:
        return False
    scope, *fields, nonce = binding.split("|")
    if scope != THREAD or fields != list(map(str, current)) or not nonce:
        return False
    digest = sha256(binding.encode()).hexdigest()
    if reply != "Approve " + digest[:10]:
        return False
    required = {"CI", "VYVA wizard", "CodeQL", "Vercel"}
    if not required.issubset(checks) or set(checks.values()) != {"success"}:
        return False
    if merged:
        return candidate == fields[2] and bool(live_tree) and live_tree != candidate
    return True


def test_binding():
    ref = [17, "head", "tree", 23, "private-version-id", "base"]
    binding, _, phrase = issue(*ref)
    checks = dict.fromkeys(["CI", "CodeQL", "VYVA wizard", "Vercel"], "success")
    ok = dict(thread=THREAD, direct_owner=True, reply=phrase, current=ref,
              latest=True, checks=checks, used=False, cancelled=False)
    assert allow(binding, **ok)
    for k, value in (("thread", "other"), ("direct_owner", False), ("reply", "yes"),
                     ("latest", False), ("used", True), ("cancelled", True)):
        assert not allow(binding, **{**ok, k: value})
    for i in range(len(ref)):
        changed = ref.copy()
        changed[i] = "changed"
        assert not allow(binding, **dict(ok, current=changed))
    for k in checks:
        assert not allow(binding, **dict(ok, checks={**checks, k: "pending"}))
    assert not allow(binding, **dict(ok, checks={}))
    assert not allow(binding, **ok, merged=True, candidate="tree", live_tree="tree")
    assert not allow(binding, **ok, merged=True, candidate="tampered", live_tree="old")
    assert allow(binding, **ok, merged=True, candidate="tree", live_tree="old")


if __name__ == "__main__":
    test_binding()
