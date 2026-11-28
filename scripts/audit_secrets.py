#!/usr/bin/env python3
"""Contrôle heuristique de tous les blobs texte des refs Git présentes.
Ne jamais imprimer les valeurs détectées. Ce contrôle n'est pas un audit exhaustif.
"""
import base64
import json
import re
import subprocess
import sys

RULES = {
    "private-pem": re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----"),
    "openai": re.compile(rb"sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}"),
    "github-token": re.compile(rb"(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})"),
    "aws-access-key": re.compile(rb"(?:AKIA|ASIA)[0-9A-Z]{16}"),
    "supabase-secret": re.compile(rb"sb_secret_[A-Za-z0-9_-]{20,}"),
    "private-jwk": re.compile(rb"""["']d["']\s*:\s*["'][A-Za-z0-9_-]{43,}["']"""),
}
JWT = re.compile(rb"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{20,}")
MAX = 2 * 1024 * 1024

def findings(data):
    result = {name for name, pattern in RULES.items() if pattern.search(data)}
    for token in JWT.findall(data):
        try:
            payload = token.split(b".")[1]
            decoded = json.loads(base64.urlsafe_b64decode(payload + b"=" * (-len(payload) % 4)))
            if decoded.get("role") in ("service_role", "authenticated"):
                result.add("privileged-jwt")
        except (ValueError, TypeError, AttributeError):
            continue
    return result

def git(*args, input_data=None):
    return subprocess.run(["git", *args], input=input_data, stdout=subprocess.PIPE, check=True).stdout

def main():
    if not findings(("sk-"+"A"*40).encode()) or not findings(('{"d":"'+'B'*43+'"}').encode()):
        raise RuntimeError("Autotest du détecteur échoué")
    objects = git("rev-list", "--objects", "--all").splitlines()
    hashes = sorted({line.split(b" ",1)[0] for line in objects})
    metadata = git("cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)",
                   input_data=b"\n".join(hashes)+b"\n").splitlines()
    scanned = skipped = hits = 0
    for line in metadata:
        sha, kind, size = line.split()
        if kind != b"blob":
            continue
        if int(size) > MAX:
            skipped += 1
            continue
        data = git("cat-file", "blob", sha.decode())
        if b"\0" in data:
            skipped += 1
            continue
        scanned += 1
        for rule in sorted(findings(data)):
            hits += 1
            print("Signalement potentiel:", rule, "blob", sha.decode()[:12])
    print(f"Blobs texte analysés: {scanned}; binaires/grands ignorés: {skipped}; signalements: {hits}")
    print("Portée limitée aux motifs connus, blobs texte <= 2 Mio et refs locales; aucune garantie exhaustive.")
    return 1 if hits else 0

if __name__ == "__main__":
    sys.exit(main())
