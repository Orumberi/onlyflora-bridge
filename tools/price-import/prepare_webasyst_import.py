#!/usr/bin/env python3
"""Fail-closed pre-import gate for native Shop-Script CSV files."""
from __future__ import annotations

import argparse
import collections
import csv
import hashlib
import io
import json
import os
import tempfile
from pathlib import Path

from price_guard import FIELDS, classify_title, norm, num, scan

REQUIRED = {"Тип строки", "Наименование", "Код артикула", "Цена",
            "Остаток у поставщика", "В наличии", "Питомник", "Размер растения",
            "Контейнер / форма поставки", "Обхват ствола", "Исходное название поставщика"}

def rows(data, required):
    reader = csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""), delimiter=";", strict=True)
    fields = reader.fieldnames or []
    if len(fields) != len(set(fields)) or not required <= set(fields):
        raise ValueError("Неподдерживаемые заголовки CSV")
    for row in reader:
        if None in row or any(v is None for v in row.values()):
            raise ValueError(f"CSV: неверное количество столбцов, строка {reader.line_num}")
        yield reader.line_num, row

def verify_export(data, normalized, source_file):
    problems = []
    by_code = {}
    seen = set()
    products = set()
    variants = set()
    def fail(line, reason, **extra):
        problems.append({"line": line, "reason": reason, **extra})
    for line, row in rows(normalized, FIELDS):
        if row["active"] not in ("0", "1"):
            fail(line, "invalid_active")
        if row["active"] != "1":
            continue
        code = row["supplier_sku"]
        if not code or code in by_code:
            fail(line, "ambiguous_source_sku", sku=code)
        by_code[code] = row
        if row["source_file"] != source_file:
            fail(line, "unverified_source_profile", sku=code)
    if not by_code:
        fail(0, "no_active_source_rows")
    if not data.startswith(b"\xef\xbb\xbf"):
        fail(0, "webasyst_csv_requires_utf8_bom")
    current = None
    for line, row in rows(data, REQUIRED):
        kind = row["Тип строки"]
        title = row["Наименование"]
        if kind == "category":
            current = None
            continue
        if kind not in ("product", "variant"):
            fail(line, "unknown_row_type")
            continue
        if classify_title(title):
            fail(line, "name_requires_review", title=title)
        if kind == "product":
            current = norm(title)
            if current in products:
                fail(line, "duplicate_master_title", title=title)
            products.add(current)
            continue
        if current != norm(title):
            fail(line, "variant_not_under_matching_master", title=title)
        variants.add(norm(title))
        code = row["Код артикула"]
        if not code or code in seen:
            fail(line, "duplicate_or_missing_sku", sku=code)
        seen.add(code)
        src = by_code.get(code)
        if not src:
            fail(line, "no_exact_source_sku_match", sku=code)
            continue
        for target, source in (
            ("Наименование", "canonical_name"),
            ("Питомник", "supplier"),
            ("Исходное название поставщика", "original_name"),
            ("Размер растения", "height"),
            ("Контейнер / форма поставки", "container"),
            ("Обхват ствола", "girth"),
        ):
            if norm(row[target]) != norm(src[source]):
                fail(line, "source_value_mismatch", sku=code, field=target)
        for target, source in (("Цена", "sell_price"),
                               ("Остаток у поставщика", "stock"),
                               ("В наличии", "stock")):
            try:
                if num(row[target]) != num(src[source]):
                    fail(line, "source_numeric_mismatch", sku=code, field=target)
            except (ArithmeticError, ValueError):
                fail(line, "invalid_numeric_value", sku=code, field=target)
    for title in products - variants:
        fail(0, "master_without_variant", title=title)
    for code in by_code.keys() - seen:
        fail(0, "active_source_sku_missing_from_export", sku=code)
    if not seen:
        fail(0, "no_variants")
    return problems, len(seen)

def prepare(normalized, source, candidate, output, report_path):
    paths = [Path(p) for p in (normalized, source, candidate, output, report_path)]
    if len({p.resolve() for p in paths}) != len(paths):
        raise ValueError("Все входные и выходные пути должны различаться")
    if output.exists() or report_path.exists():
        raise FileExistsError("Используйте новые пути для результата и отчёта")
    report = {"status": "BLOCKED", "upload_ready": False}
    try:
        # Verify exactly the bytes that would be copied into the upload file.
        data = candidate.read_bytes()
        normalized_data = normalized.read_bytes()
        report["candidate_sha256"] = hashlib.sha256(data).hexdigest()
        report["normalized_sha256"] = hashlib.sha256(normalized_data).hexdigest()
        source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
        report["source_sha256"] = source_hash
        audit = scan(normalized, source)
        report["preflight_summary"] = audit["summary"]
        report["preflight_blockers"] = {k: len(audit[k]) for k in (
            "source_verified_patches", "title_review", "review", "dedup_review")}
        if not audit["summary"].get("profile_rows"):
            raise ValueError("В исходнике нет строк подтверждённого профиля")
        problems, count = verify_export(data, normalized_data, source.name)
        report["variant_count"] = count
        report["export_issues"] = dict(collections.Counter(p["reason"] for p in problems))
        report["export_examples"] = problems[:100]
        if (normalized.read_bytes() != normalized_data
                or hashlib.sha256(source.read_bytes()).hexdigest() != source_hash):
            raise ValueError("Исходники изменились во время проверки")
        if not problems and not any(report["preflight_blockers"].values()):
            # Publish atomically and exclusively; never leave partial CSVs.
            with tempfile.NamedTemporaryFile(dir=output.parent) as temp:
                temp.write(data)
                temp.flush()
                os.fsync(temp.fileno())
                os.link(temp.name, output)
            report["status"] = "READY"
            report["upload_ready"] = True
    except Exception as exc:
        report["error"] = str(exc)
    try:
        with report_path.open("x", encoding="utf-8") as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
    except Exception:
        if report["upload_ready"]:
            output.unlink()
        raise
    return report

def main():
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("normalized", "webasyst-csv", "out", "report"):
        p.add_argument("--"+name, required=True, type=Path)
    p.add_argument("--source", "--savvateev-xls", dest="savvateev_xls", required=True, type=Path)
    a = p.parse_args()
    result = prepare(a.normalized, a.savvateev_xls, a.webasyst_csv, a.out, a.report)
    print(json.dumps({k:v for k,v in result.items() if k != "export_examples"}, ensure_ascii=False))
    return 0 if result["upload_ready"] else 2

if __name__ == "__main__":
    raise SystemExit(main())
