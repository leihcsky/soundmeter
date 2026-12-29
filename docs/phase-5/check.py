"""Offline consistency check. Run with Python 3 without -O."""
import csv
from decimal import Decimal as D
from pathlib import Path

with Path(__file__).with_name("observations.csv").open(encoding="utf-8", newline="") as stream:
    rows = list(csv.DictReader(stream))
data = {row["id"]: row for row in rows}
assert len(data) == len(rows) == 37
for row in rows:
    assert None not in row and None not in row.values()
    if row["niosh_laeq"]:
        assert D(row["web_avg"]) - D(row["niosh_laeq"]) == D(row["delta_db"])
    if row["frames"]:
        assert 0 <= int(row["below_counter"]) <= int(row["frames"])
        assert row["offset"] == "110"
for key in ("D3", "E3-B", "F1-A", "F1-B"):
    row = data[key]
    ratio = 100 * D(row["below_counter"]) / D(row["frames"])
    print(key, row["enhancements"], f"{ratio:.2f}%")
    assert ratio > 80 if row["enhancements"] == "on" else ratio == 0
g = [D(r["delta_db"]) for r in rows if r["id"].startswith("G")]
assert len(g) == 8 and sum(map(abs, g)) / len(g) == D("11.5375")
for offset in (110, 118, 122, 126):
    errors = [abs(x + offset - 110) for x in g]
    print("G simulation", offset, "MAE", sum(errors)/len(g), "within 5", sum(x <= 5 for x in errors))
for prefix in ("H", "F2-"):
    group = [r for r in rows if r["id"].startswith(prefix)]
    assert len(group) == 6
    for field in ("web_avg", "niosh_laeq"):
        vals = [D(r[field]) for r in group]
        print(prefix, field, "range", max(vals) - min(vals))
assert data["H5"]["diag_leq"] == ""
for row in rows:
    if row["web_avg"] and row["diag_leq"]:
        assert abs(D(row["web_avg"]) - D(row["diag_leq"])) <= D("0.06"), row["id"]
