import csv
from collections import defaultdict
from pathlib import Path
from statistics import mean, pstdev

BASE_DIR = Path(__file__).resolve().parent


def ask_csv(prompt):
    """Ask for a CSV path; empty input means 'skip'. Path must stay inside the script folder."""
    raw = input(prompt).strip().strip('"')
    if not raw:
        return None
    path = (BASE_DIR / raw).resolve()
    if not path.is_relative_to(BASE_DIR) or path.suffix != ".csv":
        raise SystemExit("The CSV file must be inside the script folder.")
    return path


def hm(hours):
    total_min = round(hours * 60)
    return f"{total_min // 60}h {total_min % 60:02d}m"


# ---------- Estimate vs spent ----------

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


def show(title, s):
    print(f"\n=== {title} ===")
    print(f"Tasks (Done):                     {s['n']}")
    print(f"Total time    estimated / spent: {hm(s['est_tot'])} / {hm(s['spent_tot'])}")
    print(f"Avg time      estimated / spent: {hm(s['est_avg'])} / {hm(s['spent_avg'])}")
    print(f"Std dev       estimated / spent: {hm(s['est_std'])} / {hm(s['spent_std'])}")
    print(f"Total task estimation error ratio:       {s['total_error_ratio']:+.2%}")
    print(f"Absolute relative task estimation error: {s['abs_rel_error']:.2%}")


def estimate_vs_spent_report(path):
    tasks = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            if not row["Item"]:                               # skip group subtotal rows
                continue
            tasks.append({
                "parent": row["Group name"],
                "est": float(row["Estimation time"]) / 60,    # minutes -> hours
                "spent": float(row["Spent time"]) / 60,
            })

    print("\n########## ESTIMATE VS SPENT ##########")
    show("ALL DONE TASKS", stats(tasks))

    groups = defaultdict(list)
    for t in tasks:
        groups[t["parent"]].append(t)
    for parent, items in groups.items():
        show(parent, stats(items))


# ---------- Quality: estimate vs spent per work type ----------


def quality_report(path):
    issues = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            if not row["Item"]:                               # skip group subtotal rows
                continue
            issues.append({
                "work_type": row["Group name"],
                "est": float(row["Estimation"] or 0) / 60,
                "spent": float(row["Spent time"] or 0) / 60,
            })

    print("\n########## WORK TYPE ##########")
    totals = defaultdict(lambda: defaultdict(float))
    for issue in issues:
        totals[issue["work_type"]]["est"] += issue["est"]
        totals[issue["work_type"]]["spent"] += issue["spent"]

    print(f"{'Work type':<20} Estimated / Spent")
    for work_type, t in totals.items():
        print(f"{work_type:<20} {hm(t['est'])} / {hm(t['spent'])}")


# ---------- Main ----------

est_path = ask_csv("Estimate vs spent CSV (Enter to skip): ")
quality_path = ask_csv("Quality CSV (Enter to skip): ")

if est_path:
    estimate_vs_spent_report(est_path)
if quality_path:
    quality_report(quality_path)
if not (est_path or quality_path):
    print("No file given, nothing to do.")
