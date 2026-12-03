"""Detect common Portuguese prose in tracked text; not a language classifier."""
import re
import subprocess
from pathlib import Path
from collections import Counter
import json

ROOT = Path(__file__).resolve().parents[1]
MARKERS = re.compile(r"[ãõçáéíóúâêôà]|\b(?:arquivo[s]?|falha[s]?|falhou|erro[s]?|nao|instalar|executando|executar|senha[s]?|usuario[s]?|caminho[s]?|parametro[s]?|vazio[s]?|validar|somente|deve|removido|verifique|informe|baixar|bloqueado|configuracao|exemplo[s]?|saida[s]?|relatorio[s]?|preparada|nenhum[a]?|encontrado|informado|omitido|teste[s]?|sucesso|versao|diretorio|obrigatorio|publicacao|reposit[oó]rio|instalacao)\b", re.I)
SELF = {"tools/check-english.py", "tools/english-exceptions.json"}
def main():
    exceptions = json.loads((ROOT / "tools/english-exceptions.json").read_text(encoding="utf-8"))
    allowed = Counter((e["path"], e["line"]) for e in exceptions)
    if len(allowed) != len(exceptions) or any(not e.get("reason") for e in exceptions):
        raise SystemExit("Invalid or duplicate language exceptions")
    files = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode("utf-8").split("\0")
    errors = []
    for name in filter(None, files):
        if name in SELF:
            continue
        if MARKERS.search(name):
            errors.append(f"{name}: non-English filename")
        raw = (ROOT / name).read_bytes()
        if b"\0" in raw:
            continue
        try:
            lines = raw.decode("utf-8-sig").splitlines()
        except UnicodeDecodeError:
            if Path(name).suffix.lower() in {".md", ".groovy", ".gradle", ".json", ".yml", ".yaml", ".ps1", ".java", ".js", ".cjs", ".py", ".sh", ".properties"}:
                errors.append(f"{name}: expected UTF-8 text")
            continue
        for i, line in enumerate(lines, 1):
            if MARKERS.search(line):
                key = (name, line.strip())
                if allowed[key]:
                    allowed[key] -= 1
                else:
                    errors.append(f"{name}:{i}: possible non-English prose")
    if any(allowed.values()):
        errors.append("Unused language exception; remove or review it")
    if errors:
        raise SystemExit("\n".join(errors))
    print("English language regression check passed")
if __name__ == "__main__":
    main()
