"""Detect common Portuguese prose in tracked text; not a language classifier."""
import re
import subprocess
from pathlib import Path
from collections import Counter
import json
import sys

ROOT = Path(__file__).resolve().parents[1]
MARKERS = re.compile(r"[ãõçáéíóúâêôà]|\b(?:arquivo[s]?|falha[s]?|falhou|erro[s]?|nao|instalar|executando|executar|senha[s]?|usuario[s]?|caminho[s]?|parametro[s]?|vazio[s]?|validar|somente|deve|removido|verifique|informe|baixar|bloqueado|configuracao|exemplo[s]?|saida[s]?|relatorio[s]?|preparada|nenhum[a]?|encontrado|informado|omitido|teste[s]?|sucesso|versao|diretorio|obrigatorio|publicacao|reposit[oó]rio|instalacao|respostas?|ausentes?|bibliotecas?|copiad[oa]s?|amb[oa]s|para|sem|dados|resultados?|propriedades|gerar|gerado|valores|ambiente|severidade|corrigido|vulneravel|disponivel|obter|aguarde|todos|apenas|antes|depois|tarefas?|processando|alterar|mensagem|carregando|escolha|selecione|filtro|pesquisa|limpar|concluido|atualizacao|verificacao|comando|opcoes|opcao|seguranca|origem|destino|pacotes?|pasta|cada|qualquer|nunca|sempre|mesmo|necessario|requer|sao|estao|esta|este|isso|uma|das|dos|entre|outros|neste|sendo|manter|usar|iniciar|verificar|realizar|retornar|entrada|obrigatoria|recebido|chave|conteudo|servico|definir|lista|padrao|implementacao|extensao)\b", re.I)
SELF = {"tools/check-english.py", "tools/english-exceptions.json"}
URL = re.compile(r"https?://[^\s\"'\x60<>]+", re.I)
TEXT_SUFFIXES = {".md", ".txt", ".groovy", ".gradle", ".json", ".yml", ".yaml",
                 ".ps1", ".java", ".js", ".cjs", ".mjs", ".ts", ".tsx", ".html",
                 ".css", ".py", ".sh", ".properties", ".xml", ".toml", ".conf", ".example"}

def has_marker(line):
    return bool(MARKERS.search(URL.sub("", line)))

def load_exceptions(entries):
    allowed = Counter((e["path"], e["line"]) for e in entries)
    if len(allowed) != len(entries) or any(not e.get("reason", "").strip() for e in entries):
        raise ValueError("Invalid or duplicate language exceptions")
    return allowed

def scan_text(name, lines, allowed):
    errors = []
    for i, line in enumerate(lines, 1):
        if has_marker(line):
            key = (name, line.strip())
            if allowed[key]:
                allowed[key] -= 1
            else:
                errors.append(f"{name}:{i}: possible non-English prose")
    return errors

def self_test():
    for sample in ("Resposta de release do Flyway sem tag_name.",
                   "Bibliotecas independentes copiadas para ambas as tasks Node24.",
                   "MIT LICENSE ausente do VSIX", "Ação"):
        assert has_marker(sample), sample
    for sample in ("Flyway release response is missing tag_name.",
                   "Independent libraries copied to both Node 24 tasks.",
                   "MIT LICENSE missing from VSIX", "https://example.com/para"):
        assert not has_marker(sample), sample
    for name in ("docs/IMPLEMENTACAO.md", "docs/PUBLICACAO.md", "docs/USO-DA-EXTENSAO.md"):
        assert MARKERS.search(name), name
    fixture = {"path": "test.txt", "line": "Ação", "reason": "Encoding fixture"}
    allowed = load_exceptions([fixture])
    assert not scan_text("test.txt", ["Ação"], allowed)
    assert not any(allowed.values())
    assert scan_text("test.txt", ["Ação"], allowed)
    assert scan_text("other.txt", ["Ação"], load_exceptions([fixture]))
    try:
        load_exceptions([fixture, fixture])
    except ValueError:
        pass
    else:
        raise AssertionError("Duplicate exception accepted")
    print("English language checker self-test passed")

def main():
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        return
    exceptions = json.loads((ROOT / "tools/english-exceptions.json").read_text(encoding="utf-8"))
    allowed = load_exceptions(exceptions)
    files = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode("utf-8").split("\0")
    errors = []
    for name in filter(None, files):
        if name in SELF:
            continue
        if MARKERS.search(name):
            errors.append(f"{name}: non-English filename")
        raw = (ROOT / name).read_bytes()
        if b"\0" in raw:
            if Path(name).suffix.lower() in TEXT_SUFFIXES:
                errors.append(f"{name}: expected UTF-8 text, found NUL")
            continue
        try:
            lines = raw.decode("utf-8-sig").splitlines()
        except UnicodeDecodeError:
            if Path(name).suffix.lower() in TEXT_SUFFIXES:
                errors.append(f"{name}: expected UTF-8 text")
            continue
        errors.extend(scan_text(name, lines, allowed))
    if any(allowed.values()):
        errors.append("Unused language exception; remove or review it")
    if errors:
        raise SystemExit("\n".join(errors))
    print("English language regression check passed")
if __name__ == "__main__":
    main()
