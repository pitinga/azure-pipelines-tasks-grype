"""Validate task input documentation against manifests."""
import json
from pathlib import Path
root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "vss-extension.json").read_text())
doc = (root / "docs/TASK-INPUTS.md").read_text(encoding="utf-8")
for contribution in manifest["contributions"]:
    name = contribution["properties"]["name"]
    paths = [root / "tasks" / name / "task.json", root / name / "task.json"]
    task = json.loads(next(p for p in paths if p.is_file()).read_text(encoding="utf-8"))
    heading = f"## {name}@{task['version']['Major']}\n"
    assert heading in doc, name
    section = doc.split(heading, 1)[1].split("\n## ", 1)[0]
    rows = [line for line in section.splitlines() if line.startswith("| \x60")]
    assert len(rows) == len(task["inputs"]), name + ": input count"
    for i in task["inputs"]:
        v = i.get("defaultValue", "")
        default = "''" if v == "" else str(v).lower() if isinstance(v, bool) else str(v)
        prefix = f"| \x60{i['name']}\x60 | \x60{i['type']}\x60 | {'Yes' if i.get('required') else 'No'} | \x60{default}\x60 | "
        assert sum(row.startswith(prefix) for row in rows) == 1, name + ": " + i["name"]
assert "docs/TASK-INPUTS.md" in (root / "README.md").read_text(encoding="utf-8")
print("Task input documentation check passed")
