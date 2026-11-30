import csv
from collections import defaultdict
from statistics import mean, pstdev
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent

path = (BASE_DIR / input("CSV path: ").strip().strip('"')).resolve()
if not path.is_relative_to(BASE_DIR) or path.suffix != ".csv":
    raise SystemExit("The CSV file must be inside the script folder.")

tasks = []
with open(path, newline="", encoding="utf-8-sig") as f:
    for row in csv.DictReader(f):
        if row["State"].strip() != "Done":
            continue
        tasks.append({
            "parent": row["Group name"],
            "id": row["Item"],
            "est": float(row["Estimation time"]) / 60,    # minutes -> hours
            "spent": float(row["Spent time"]) / 60,
        })


def stats(items):
    est = [t["est"] for t in items]
    spent = [t["spent"] for t in items]
    return {
        "n": len(items),
        "est_tot": sum(est),
        "spent_tot": sum(spent),
        "est_avg": mean(est),
        "spent_avg": mean(spent),
        "est_std": pstdev(est),
        "spent_std": pstdev(spent),
        "total_error_ratio": sum(spent) / sum(est) - 1,
        "abs_rel_error": mean(abs(t["spent"] / t["est"] - 1) for t in items),
    }


def hm(hours):
    total_min = round(hours * 60)
    return f"{total_min // 60}h {total_min % 60:02d}m"


def show(title, s):
    print(f"\n=== {title} ===")
    print(f"Tasks (Done):                     {s['n']}")
    print(f"Total time    estimated / actual: {hm(s['est_tot'])} / {hm(s['spent_tot'])}")
    print(f"Avg time      estimated / actual: {hm(s['est_avg'])} / {hm(s['spent_avg'])}")
    print(f"Std dev       estimated / actual: {hm(s['est_std'])} / {hm(s['spent_std'])}")
    print(f"Total task estimation error ratio:    {s['total_error_ratio']:+.2%}")
    print(f"Absolute relative task estimation error: {s['abs_rel_error']:.2%}")


show("ALL DONE TASKS", stats(tasks))

groups = defaultdict(list)
for t in tasks:
    groups[t["parent"]].append(t)

for parent, items in groups.items():
    show(parent, stats(items))