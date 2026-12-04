"""Breaks one guard at a time and requires a real test failure each time.

A test suite that stays green after a guard is removed is not testing that guard. Each mutant edits one
source file in place, runs the unit tests or the emulator end to end test, expects a failure, and always
restores the file. Run it from firebase/functions (it edits source files in place, so use a copy if you have
uncommitted work there):

    python scripts/mutation_check.py unit     # pure guards, a few seconds
    python scripts/mutation_check.py e2e      # guards that need the emulators, about 40 seconds each
    python scripts/mutation_check.py all
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RULES = ROOT.parent / "firestore.rules"

# (layer, label, file, text to find, replacement)
MUTANTS = [
    ("unit", "setUserRole no longer needs an administrator", "src/roles.ts",
     "if (caller.role !== 'admin') return 'not-admin';", ""),
    ("unit", "an administrator may change their own role", "src/roles.ts",
     "if (targetUid === caller.uid) return 'own-role';", ""),
    ("unit", "any role string is accepted", "src/roles.ts",
     "|| !(ROLES as readonly string[]).includes(role)", ""),
    ("unit", "a missing sign in is reported as the wrong refusal", "src/roles.ts",
     "if (!caller) return 'unauthenticated';", "if (!caller) return 'not-admin';"),
    ("unit", "the old copy of an edited item is not taken out", "src/stats.ts",
     "add(weigh(before), -1);", ""),
    ("unit", "a folder counts as a file", "src/stats.ts",
     "return { uid: item.userId, files: 0, folders: 1, bytes: 0 };", "return { uid: item.userId, files: 1, folders: 0, bytes: 0 };"),
    ("e2e", "a repeated event id is applied twice", "src/apply.ts",
     "if ((await tx.get(seen)).exists) return false;", ""),
    ("e2e", "the first administrator can be claimed again", "src/index.ts",
     "if ((await tx.get(marker)).exists) return false;", ""),
    ("e2e", "adminSummary no longer needs an administrator", "src/index.ts",
     "if (request.auth.token.role !== 'admin') throw new HttpsError('permission-denied', 'Administrators only.');", ""),
    ("e2e", "setUserRole lets a member through", "src/index.ts",
     "if (refusal) throw new HttpsError(...REFUSALS[refusal]);", "if (refusal && refusal !== 'not-admin') throw new HttpsError(...REFUSALS[refusal]);"),
    ("e2e", "any signed in person reads anyone's counters", str(RULES),
     "allow read: if ownsUser(uid) || (signedIn() && request.auth.token.role == 'admin');", "allow read: if signedIn();"),
    ("e2e", "a client may write counters", str(RULES),
     "      allow write: if false;\n    }\n\n    // Anything else", "      allow write: if signedIn();\n    }\n\n    // Anything else"),
]


def path_of(name):
    p = Path(name)
    return p if p.is_absolute() else ROOT / name


def builds():
    return subprocess.run("npx tsc", cwd=ROOT, shell=True, capture_output=True, text=True, timeout=200).returncode == 0


def run(layer):
    cmd = "npm run test:unit" if layer == "unit" else "npm run test:e2e"
    return subprocess.run(cmd, cwd=ROOT, shell=True, capture_output=True, text=True, timeout=500).returncode


def main():
    layer_arg = sys.argv[1] if len(sys.argv) > 1 else "all"
    chosen = [m for m in MUTANTS if layer_arg in ("all", m[0])]
    caught = 0
    for layer, label, name, old, new in chosen:
        p = path_of(name)
        original = p.read_text(encoding="utf-8")
        if old not in original:
            print(f"BROKEN MUTANT  {label}: text not found in {name}")
            sys.exit(2)
        try:
            p.write_text(original.replace(old, new, 1), encoding="utf-8")
            if name.endswith(".ts") and not builds():
                print(f"BROKEN MUTANT  {label}: the edit does not compile, so a failure would prove nothing")
                sys.exit(2)
            code = run(layer)
        finally:
            p.write_text(original, encoding="utf-8")
        status = "caught" if code != 0 else "SURVIVED"
        caught += code != 0
        print(f"{status:9}{layer:5}{label}")
    print(f"\n{caught} of {len(chosen)} caught")
    sys.exit(0 if caught == len(chosen) else 1)


if __name__ == "__main__":
    main()
