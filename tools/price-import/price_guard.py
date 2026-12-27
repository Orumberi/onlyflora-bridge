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
    if name.count("(") != name.count(")") or name.count("[") != name.count("]") or re.search(r"[_♦◆�]|[,:;]+$", name):
        return {"kind": "malformed_title", "action": "review"}
    for field, regex in TITLE_RULES:
        m = regex.search(name)
        if m and m.start() > 0 and name[:m.start()].strip(",; —–"):
            return {"kind": "technical_suffix", "field": field, "value": m.group().strip(",; —–"),
                    "candidate_name": name[:m.start()].strip(",; —–"), "action": "review"}
    if re.search(r"\d", name):
        return {"kind": "numeric_identity_or_unparsed_value", "action": "review"}
    return None

def cell_text(value):
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()

# Exact header signatures. No column guessing or inference from a title.
# None means that the corresponding information is not supplied in a column.
XLSX_PROFILES = (
    (("Наименование", "Объем контейнера", "Цена, руб"), {"name": 0, "container": 1, "price": 2}),
    (("Наименование", "Латинское название", "Высота, см", "Обхват ствола, см", "Вид упаковки", "Цена с НДС, руб"), {"name": 0, "height": 2, "girth": 3, "container": 4, "price": 5}),
    (("№", "", "Наименование", "Контейнер", "Цена, ОПТ", "Цена ЛД", "Цена, Розница"), {"name": 2, "container": 3, "price": 4}),
    (("№", "Наименование", "Обхват ствола", "Высота", "Тип упаковки корневой системы", "Розничная цена, руб"), {"name": 1, "girth": 2, "height": 3, "container": 4, "price": 5}),
    (("№", "Наименование", "Высота (см)", "Стоимость", "Готовность к отгрузке"), {"name": 1, "height": 2, "price": 3}),
    (("№", "Наименование", "Упаковка", "Стоимость", "Готовность к отгрузке"), {"name": 1, "container": 2, "price": 3}),
)

class XlsxSheet:
    def __init__(self, rows):
        self.rows = rows
        self.nrows = len(rows)
    def row_values(self, i):
        return self.rows[i]

def open_xlsx_source(path):
    import openpyxl
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    sheets = {}
    try:
        for sheet in book:
            rows = list(sheet.values)
            matches = []
            for i, cells in enumerate(rows[:50]):
                for headers, columns in XLSX_PROFILES:
                    actual = tuple(norm(cell_text(v)) for v in cells[:len(headers)])
                    if actual == tuple(norm(v) for v in headers):
                        matches.append((i, columns))
            if len(matches) == 1:
                i, columns = matches[0]
                sheets[sheet.title] = (XlsxSheet(rows), i, columns)
    finally:
        book.close()
    if not sheets:
        raise ValueError("Не найден однозначный заголовок подтверждённого XLSX-профиля")
    return sheets

def container_column(value):
    value = cell_text(value).upper()
    if value in ("ОКС", "ЗКС"):
        return value
    value = value.replace("С", "C").replace("Р", "P")
    value = re.sub(r"\s+", "", value).replace(".", ",").replace("–", "-")
    if value in ("", "-", "—"):
        return ""
    if value == "КОМ":
        return "WRB"
    if re.fullmatch(r"[CP]\d+(?:,\d+)?(?:[-/][CP]?\d+(?:,\d+)?)?", value):
        return re.sub(r"[-/][CP]?", "-", value)
    if value in {"WRB", "RB", "ОКС", "ЗКС"}:
        return value
    raise ValueError(f"Неподтверждённая упаковка: {value}")

def explicit_dimension(value, *, girth=False):
    value = cell_text(value)
    if girth:
        value = value.replace("/", "-")
    return dimension(value)

def open_source(path):
    if Path(path).suffix.lower() == ".xlsx":
        return open_xlsx_source(path)
    if Path(path).suffix.lower() != ".xls":
        raise ValueError("Неподдерживаемый формат исходного прайса")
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
    profile = sheets[row["source_sheet"]]
    sheet, header = profile[:2]
    i = int(row["source_row"]) - 1
    if i <= header or i >= sheet.nrows:
        raise ValueError("Строка вне области прайса")
    cells = sheet.row_values(i)
    if len(profile) == 3:
        columns = profile[2]
        def cell(key):
            return cells[columns[key]] if key in columns else ""
        if cell_text(cell("name")) != row["original_name"]:
            raise ValueError("Не совпадает исходное название")
        if num(cell_text(cell("price"))) != num(row["purchase_price"]):
            raise ValueError("Не совпадает исходная цена")
        if num(cell_text(cell("stock"))) != num(row["stock"]):
            raise ValueError("Не совпадает исходный остаток")
        if any(row.get(k, "").strip() not in MISSING for k in ("age", "width", "stem_height", "rootball")):
            raise ValueError("Есть дополнительные характеристики без подтверждённых столбцов")
        parsed = {"height": explicit_dimension(cell("height")),
                  "girth": explicit_dimension(cell("girth"), girth=True),
                  "container": container_column(cell("container")),
                  "raw_characteristic": json.dumps({k: cell_text(cell(k)) for k in ("height", "girth", "container")}, ensure_ascii=False)}
        for field in ("height", "girth", "container"):
            if field in columns or row[field].strip() in MISSING:
                continue
            # A container range that was also parsed into the girth field is
            # an evidence-backed error. Other values without original column
            # evidence are not silently erased, even in a proposed patch.
            raw_package = cell_text(cell("container")).upper()
            package = re.fullmatch(r"[CСPР](\d+)[/-][CСPР]?(\d+)", raw_package)
            if field == "girth" and package and row[field] == dimension("-".join(package.groups())):
                continue
            raise ValueError(f"Нет подтверждённого столбца для характеристики {field}")
        changes = {k: {"before": row[k], "after": parsed[k]}
                   for k in ("height", "girth", "container") if row[k] != parsed[k]}
        return parsed, changes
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
                    fixed = {**r, **{k:parsed[k] for k in ("height", "girth", "container") if k in parsed}}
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
    parser.add_argument("--source", "--savvateev-xls", dest="savvateev_xls", type=Path)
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
