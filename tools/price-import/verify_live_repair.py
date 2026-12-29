#!/usr/bin/env python3
"""Verify a native Shop-Script SKU-only correction against a fresh export.

Read only: this does not import, authorize, or prove botanical correctness.
Use only after independently checking the supplier's original price list.
"""
import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
from decimal import Decimal, InvalidOperation

FIELDS = ('Тип строки','ID товара','ID артикула','Наименование артикула',
          'Код артикула','Валюта','Цена','Закупочная цена','Зачеркнутая цена',
          'В наличии','Доступен для заказа','Видимость на витрине',
          'Размер растения','Контейнер / форма поставки','Питомник')
MUTABLE = {FIELDS[3], FIELDS[12]}
NUMERIC = set(FIELDS[6:10])

def read_rows(data, *, full):
    with io.StringIO(data.decode('utf-8-sig'), newline='') as f:
        reader = csv.DictReader(f, delimiter=';', strict=True)
        headers = reader.fieldnames or []
        if len(set(headers)) != len(headers) or not set(FIELDS) <= set(headers):
            raise ValueError('Missing or duplicate required CSV headers')
        if not full and tuple(headers) != FIELDS:
            raise ValueError('Correction CSV must have exactly the 15 supported columns')
        for row in reader:
            if None in row or any(v is None for v in row.values()):
                raise ValueError(f'Bad CSV column count at line {reader.line_num}')
            yield row

def number(value):
    try:
        v = Decimal(value.replace(',', '.'))
    except InvalidOperation as exc:
        raise ValueError('Invalid decimal') from exc
    if not v.is_finite() or v < 0:
        raise ValueError('Invalid decimal')
    return v

def unwrap(value):
    if not value.startswith('<{') or not value.endswith('}>') or not value[2:-2].strip():
        raise ValueError('Missing selectable feature wrapper/value')
    return value[2:-2]

def verify(baseline, candidate):
    baseline_bytes, candidate_bytes = baseline.read_bytes(), candidate.read_bytes()
    old = {}
    new = {}
    for row in read_rows(baseline_bytes, full=True):
        ident = row[FIELDS[2]]
        if not ident:
            continue
        if ident in old:
            raise ValueError(f'Duplicate baseline SKU {ident}')
        old[ident] = row
    if not old:
        raise ValueError('Empty baseline')
    for row in read_rows(candidate_bytes, full=False):
        ident = row[FIELDS[2]]
        if not ident.isdecimal() or ident in new or ident not in old:
            raise ValueError(f'Unknown or duplicate SKU {ident}')
        previous = old[ident]
        if row[FIELDS[0]] != 'variant' or previous[FIELDS[0]] != 'variant':
            raise ValueError(f'Not a supported variant: {ident}')
        if any(not row[k].strip() for k in FIELDS):
            raise ValueError(f'Empty required field: {ident}')
        # Webasyst can replace other selectable feature values on import.
        # Fail closed if there are additional populated feature columns.
        headers = list(previous)
        if 'Вес' not in headers:
            raise ValueError('Expected full export with feature columns')
        if any(previous[k] for k in headers[headers.index('Вес'):] if k not in FIELDS):
            raise ValueError(f'Additional features require separate handling: {ident}')
        for k in FIELDS:
            if k in MUTABLE:
                continue
            if (number(row[k]) != number(previous[k]) if k in NUMERIC else row[k] != previous[k]):
                raise ValueError(f'Protected field changed: {ident}, {k}')
        for k in FIELDS[12:]:
            unwrap(row[k])
        a,b = unwrap(previous[FIELDS[12]]),unwrap(row[FIELDS[12]])
        if a == b or previous[FIELDS[3]].count(a) != 1 or row[FIELDS[3]] != previous[FIELDS[3]].replace(a,b,1):
            raise ValueError(f'Size/name mismatch: {ident}')
        new[ident] = row
    if not new:
        raise ValueError('Empty correction')
    names = {}
    for ident,row in old.items():
        current = new.get(ident,row)
        key = (current[FIELDS[1]],current[FIELDS[3]])
        names.setdefault(key,[]).append(ident)
    if any(len(ids)>1 and any(i in new for i in ids) for ids in names.values()):
        raise ValueError('Corrected SKU name would collide within a product')
    return {'status':'READY_FOR_MANUAL_PREVIEW','sku_count':len(new),
            'product_count':len({r[FIELDS[1]] for r in new.values()}),
            'baseline_sha256':hashlib.sha256(baseline_bytes).hexdigest(),
            'candidate_sha256':hashlib.sha256(candidate_bytes).hexdigest()}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--baseline',required=True,type=Path)
    p.add_argument('--candidate',required=True,type=Path)
    a=p.parse_args()
    try:
        print(json.dumps(verify(a.baseline,a.candidate),ensure_ascii=False))
        return 0
    except (ValueError,OSError,csv.Error,UnicodeError) as e:
        print(json.dumps({'status':'BLOCKED','error':str(e)},ensure_ascii=False))
        return 2

if __name__ == '__main__':
    raise SystemExit(main())
