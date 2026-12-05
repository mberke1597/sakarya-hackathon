import shutil
from pathlib import Path
root=Path(__file__).resolve().parents[1]/"outputs"
if root.exists():
    for item in root.iterdir():
        if item.is_dir(): shutil.rmtree(item,ignore_errors=False)
        else: item.unlink()
print(f"Temizlendi: {root}")
