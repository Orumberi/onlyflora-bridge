import csv, io, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from prepare_webasyst_import import REQUIRED, verify_export, prepare
from price_guard import FIELDS

def encode(fields, records):
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=sorted(fields), delimiter=";")
    writer.writeheader()
    writer.writerows(records)
    return stream.getvalue().encode("utf-8-sig")

SOURCE = {"active":"1","supplier_sku":"SKU-1","supplier":"Питомник","source_file":"source.xls",
          "canonical_name":"Клен гиннала","original_name":"Клен гиннала","height":"60–80 см",
          "girth":"14–16 см","container":"WRB","stock":"2","sell_price":"100"}
MASTER = {"Тип строки":"product", "Наименование":"Клен гиннала"}
VARIANT = {**MASTER,"Тип строки":"variant","Код артикула":"SKU-1","Питомник":"Питомник",
           "Исходное название поставщика":"Клен гиннала","Размер растения":"60–80 см",
           "Контейнер / форма поставки":"WRB","Обхват ствола":"14–16 см",
           "Цена":"100","Остаток у поставщика":"2","В наличии":"2"}
AUDIT = {k:[] for k in ("source_verified_patches","title_review","review","dedup_review")}
AUDIT["summary"] = {"profile_rows":1}

class GateTests(unittest.TestCase):
    def test_exact_matching(self):
        issues, count = verify_export(encode(REQUIRED,[MASTER,VARIANT]),encode(FIELDS,[SOURCE]), "source.xls")
        self.assertEqual((issues,count),([],1))
    def test_changes_are_blocked(self):
        for field,value in (("Размер растения","6–1 см"),("Код артикула","OTHER"),("Цена","101"),
                            ("В наличии","3"),("Наименование","Клен гиннала C3")):
            issues,_ = verify_export(encode(REQUIRED,[MASTER,{**VARIANT,field:value}]),encode(FIELDS,[SOURCE]),"source.xls")
            self.assertTrue(issues,field)
    def test_unknown_profile_and_duplicate(self):
        issues,_ = verify_export(encode(REQUIRED,[MASTER,VARIANT,VARIANT]),encode(FIELDS,[{**SOURCE,"source_file":"other.xls"}]),"source.xls")
        self.assertIn("unverified_source_profile",{i["reason"] for i in issues})
        self.assertIn("duplicate_or_missing_sku",{i["reason"] for i in issues})
    def test_gate_reads_same_bytes_and_never_outputs_blocked_file(self):
        with tempfile.TemporaryDirectory() as d:
            n,s,c,o,r = [Path(d)/x for x in ("normalized.csv","source.xls","candidate.csv","ready.csv","report.json")]
            n.write_bytes(encode(FIELDS,[SOURCE]));s.write_bytes(b"fixture");c.write_bytes(encode(REQUIRED,[MASTER,VARIANT]))
            with patch("prepare_webasyst_import.scan",return_value={**AUDIT,"title_review":[{}]}):
                self.assertFalse(prepare(n,s,c,o,r)["upload_ready"])
                self.assertFalse(o.exists())
            r.unlink()
            with patch("prepare_webasyst_import.scan",return_value=AUDIT):
                self.assertTrue(prepare(n,s,c,o,r)["upload_ready"])
            self.assertEqual(o.read_bytes(),c.read_bytes())

if __name__=="__main__":unittest.main()
