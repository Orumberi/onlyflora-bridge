#!/usr/bin/env python3
"""OnlyFlora price-list import preflight. Read-only: never calls the shop API."""
from __future__ import annotations

import argparse
import collections
import csv
import decimal
import json
import re
from pathlib import Path

MISSING = {"", "-", "—", "–", "не указана", "не указан", "не указано"}
EXCEL_ERRORS = {"#NAME?", "#ИМЯ?", "#VALUE!", "#ЗНАЧ!", "#REF!", "#ССЫЛКА!", "#N/A", "#Н/Д", "#DIV/0!", "#ДЕЛ/0!", "#NUM!", "#ЧИСЛО!", "#NULL!"}
FIELDS = {"supplier", "source_file", "source_sheet", "source_row", "original_name",
          "canonical_name", "supplier_sku", "height", "width", "girth", "age",
          "stem_height", "form_type", "container", "rootball", "purchase_price",
          "sell_price", "stock", "active", "source_hash", "offer_key"}
TITLE_RULES = [
    ("container", re.compile(r"(?i)(?:[,;]\s*|\s+)(?:[cсpр]\s*\d+(?:[.,]\d+)?|(?:co|со|к[- ]|п)\s*\d+(?:[.,]\d+)?)(?:\s*\([A-ZА-ЯЁ]{2,3}\))?\s*$")),
    ("age", re.compile(r"(?i)(?:[,;]\s*|\s+)\(?\d+(?:\s*[-–]\s*\d+)?\s*[- ]?\s*(?:лет(?:ний|няя|ние)?|год(?:а|ов)?)\)?\s*$")),
    ("height", re.compile(r"(?i)(?:[,;]\s*|\s+)\(?\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\s*(?:см|м)\)?\s*$")),
    ("pack", re.compile(r"(?i)(?:[,;]\s*|\s+)\(?\d+\s*(?:кассет[аы]?|шт\.?|сорт[аов]*)\)?\s*$")),
]

def norm(s: str) -> str:
    return " ".join(s.casefold().replace("ё", "е").split())

def num(s):
    if str(s).strip() in MISSING:
        return None
    d = decimal.Decimal(str(s).strip().replace(",", "."))
    if not d.is_finite() or d < 0:
        raise ValueError(f"Недопустимое число: {s}")
    return d

def dimension(value: str) -> str:
    """Strict numeric centimetres, only for a documented field (not a plant title)."""
    value = value.strip()
    if value in MISSING:
        return ""
    if not re.fullmatch(r"\d+(?:[-–]\d+)?", value):
        raise ValueError(f"Непонятный размер: {value}")
    parts = [int(x) for x in re.split("[-–]", value)]
    if not all(parts) or parts != sorted(parts):
        raise ValueError(f"Некорректный диапазон: {value}")
    return "–".join(map(str, parts)) + " см"

def savvateev_characteristic(value: str) -> dict:
    """Profile for the verified nine-column underscore format only."""
    slots = value.split("_")
    if len(slots) != 9:
        raise ValueError("Характеристика не содержит 9 сегментов")
    # 1 = trunk circumference, 4 = height. Other unverified segments are preserved.
    return {"girth": dimension(slots[0]), "height": dimension(slots[3]),
            "raw_characteristic": value, "raw_segments": slots}

def classify_title(name: str) -> dict | None:
    name = name.strip()
    if not name or name.upper() in EXCEL_ERRORS:
        return {"kind": "invalid_name", "action": "block"}
    for field, regex in TITLE_RULES:
        m = regex.search(name)
        if m and m.start() > 0 and name[:m.start()].strip(",; —–"):
            return {"kind": "technical_suffix", "field": field, "value": m.group().strip(",; —–"),
                    "candidate_name": name[:m.start()].strip(",; —–"), "action": "review"}
    if re.search(r"\d", name):
        return {"kind": "numeric_identity_or_unparsed_value", "action": "review"}
    return None

def open_source(path):
    import xlrd
    book = xlrd.open_workbook(str(path))
    sheets = {}
    for sheet in book.sheets():
        # Require the known header mapping before trusting column positions.
        hdr = [i for i in range(min(sheet.nrows, 50))
               if sheet.ncols >= 8 and str(sheet.cell_value(i, 0)).strip() == "Номенклатура"
               and str(sheet.cell_value(i, 4)).strip() == "Характеристика"
               and "остаток" in str(sheet.cell_value(i,5)).casefold()
               and "цена" in str(sheet.cell_value(i,7)).casefold()]
        if len(hdr) == 1:
            sheets[sheet.name] = (sheet, hdr[0])
    if not sheets:
        raise ValueError("Не найден заголовок подтверждённого формата Савватеевых")
    return sheets

def source_patch(row, sheets):
    sheet, header = sheets[row["source_sheet"]]
    i = int(row["source_row"]) - 1
    if i <= header or i >= sheet.nrows:
        raise ValueError("Строка вне области прайса")
    cells = sheet.row_values(i)
    name = str(cells[3]).strip()
    if not name or name != row["original_name"]:
        raise ValueError("Не совпадает исходное название")
    if num(cells[7]) != num(row["purchase_price"]):
        raise ValueError("Не совпадает исходная цена")
    if num(cells[5]) != num(row["stock"]):
        raise ValueError("Не совпадает исходный остаток")
    parsed = savvateev_characteristic(str(cells[4]))
    changes = {k: {"before": row[k], "after": parsed[k]}
               for k in ("height", "girth") if row[k] != parsed[k]}
    return parsed, changes

def scan(normalized, source=None):
    raw = open_source(source) if source else {}
    names, patches, review, conflicts = [], [], [], []
    counters = collections.Counter()
    updated_keys = collections.defaultdict(list)
    by_hash = {}
    with open(normalized, encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, delimiter=";")
        if not reader.fieldnames or len(set(reader.fieldnames)) != len(reader.fieldnames) or not FIELDS <= set(reader.fieldnames):
            raise ValueError("Неизвестная структура нормализованного CSV")
        for r in reader:
            counters["rows"] += 1
            if None in r or any(v is None for v in r.values()):
                raise ValueError(f"Некорректное число столбцов в CSV: строка {reader.line_num}")
            if r["active"] == "1": counters["active"] += 1
            ref = {k: r[k] for k in ("supplier", "source_file", "source_sheet", "source_row", "supplier_sku", "source_hash", "active", "original_name", "canonical_name")}
            issue = classify_title(r["canonical_name"])
            if issue:
                names.append({**ref, **issue, "existing_fields": {k:r.get(k,"") for k in ("height","width","girth","age","container","form_type")}})
                counters[f"title_{issue['kind']}"] += 1
            for field in ("purchase_price", "sell_price", "stock"):
                try: num(r[field])
                except (ValueError, decimal.InvalidOperation):
                    review.append({**ref, "reason": "invalid_numeric_column", "field": field, "raw": r[field]})
            if source and r["source_file"] == Path(source).name:
                counters["profile_rows"] += 1
                try:
                    parsed, changes = source_patch(r, raw)
                    fixed = {**r, "height": parsed["height"], "girth": parsed["girth"]}
                    # Dedup only as review: distinguish physical variants, keep every source SKU.
                    key = tuple(norm(fixed[k]) for k in ("supplier","canonical_name","height","width","girth","age","stem_height","form_type","container","rootball")) + (parsed["raw_characteristic"],)
                    updated_keys[key].append(ref)
                    by_hash[r["source_hash"]] = (ref, key, r.get("superseded_by",""))
                    if changes:
                        patches.append({**ref,"changes": changes, "raw_characteristic": parsed["raw_characteristic"],
                                        "price_unchanged": r["purchase_price"], "stock_unchanged": r["stock"], "old_offer_key": r["offer_key"]})
                        counters["profile_changed"] += 1
                        if r["active"] == "1": counters["profile_active_changed"] += 1
                    else: counters["profile_unchanged"] += 1
                except (ValueError, KeyError, decimal.InvalidOperation) as e:
                    counters["profile_review"] += 1
                    review.append({**ref,"reason": str(e)})
    for ref, key, old in by_hash.values():
        if old in by_hash and by_hash[old][1] != key:
            conflicts.append({"reason":"existing_supersession_distinct_variants", "source":ref, "superseded_by":by_hash[old][0]})
    for key, refs in updated_keys.items():
        active = [r for r in refs if r["active"]=="1"]
        if len(active)>1:
            conflicts.append({"reason":"multiple_active_same_variant", "sources":active})
    counts = dict(counters)
    counts["title_distinct_numeric_or_invalid_names"] = len({r["canonical_name"] for r in names})
    counts["review_rows"] = len(review)
    counts["dedup_conflicts"] = len(conflicts)
    return {"mode":"DRY_RUN_ONLY","summary": counts, "source_verified_patches":patches, "title_review": names, "review": review, "dedup_review":conflicts,
            "policy":"No catalog writes, no automatic name deletion, merge, or reactivation. Only documented source columns can change values. Unverified formats are held for review."}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--normalized", required=True, type=Path)
    parser.add_argument("--savvateev-xls", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--strict", action="store_true", help="Fail closed when there are unreconciled findings")
    args = parser.parse_args()
    report = scan(args.normalized,args.savvateev_xls)
    # Exclusive create: never overwrite the original input or an older audit.
    with args.out.open("x", encoding="utf-8") as f:
        json.dump(report,f,ensure_ascii=False,indent=2)
    print(json.dumps(report["summary"],ensure_ascii=False))
    if args.strict and any(report[k] for k in ("source_verified_patches", "title_review", "review", "dedup_review")):
        raise SystemExit(2)
if __name__ == "__main__":
    main()
