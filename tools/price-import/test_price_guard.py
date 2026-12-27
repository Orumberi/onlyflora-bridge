import csv,json,tempfile,unittest
from pathlib import Path
from price_guard import classify_title,dimension,savvateev_characteristic,scan,FIELDS,source_patch,open_source,container_column

class FakeSheet:
    nrows=2
    def row_values(self,i):
        return ["","","","Береза карельская КС-06-1","14-16_-_-_400-450_-_-_3xv_WRB-_-",2,"",45000,""]

class PriceGuardTests(unittest.TestCase):
    def test_sizes_from_columns_not_clone_numbers(self):
        val=savvateev_characteristic("14-16_-_-_400-450_-_-_3xv_WRB-_-")
        self.assertEqual((val["girth"],val["height"]),("14–16 см","400–450 см"))
        self.assertEqual(savvateev_characteristic("20-25_-_-_300-350_-_-_3xv_WRB-_-")["height"],"300–350 см")
        self.assertEqual(savvateev_characteristic("-_-_-_-_-_-_3xv_C3_-")["height"],"")
        self.assertEqual(dimension("060-080"),"60–80 см")
    def test_invalid_claims(self):
        for v in ["6-1", "abc", "0", "14-0"]:
            with self.assertRaises(ValueError): dimension(v)
        with self.assertRaises(ValueError): savvateev_characteristic("bad")
    def test_keep_sort_identifier_and_flag_technical_suffix(self):
        self.assertEqual(classify_title("Береза карельская КС-06-1")["kind"],"numeric_identity_or_unparsed_value")
        self.assertEqual(classify_title("Роза 'Rose Des 4 Vents'")["kind"],"numeric_identity_or_unparsed_value")
        self.assertEqual(classify_title("Лапчатка Пинк Парадайз P9")["field"],"container")
        self.assertEqual(classify_title("Абрикос 'Монастырский' (2-лет)")["field"],"age")
        self.assertEqual(classify_title("Ель сербская 60–80 см")["field"],"height")
        self.assertEqual(classify_title("#NAME?")["action"],"block")
        self.assertIsNone(classify_title("Клен гиннала"))
        for title in ("Осмунда королевская _", "Кочедыжник Металликум (", "♦Дерен"):
            self.assertEqual(classify_title(title)["kind"],"malformed_title")
    def test_explicit_xlsx_columns(self):
        import openpyxl
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"plants.xlsx"
            w=openpyxl.Workbook()
            s=w.active
            s.append(["Наименование","Латинское название","Высота, см","Обхват ствола, см","Вид упаковки","Цена с НДС, руб"])
            s.append(["Береза карельская КС-06-1","Betula","400-450","14/16","WRB",45000])
            w.save(p)
            row={"source_sheet":"Sheet","source_row":"2","original_name":"Береза карельская КС-06-1","purchase_price":"45000","stock":"","height":"6–1 см","girth":"14–16 см","container":"WRB"}
            parsed,changes=source_patch(row,open_source(p))
            self.assertEqual(changes,{"height":{"before":"6–1 см","after":"400–450 см"}})
            self.assertEqual(parsed["container"],"WRB")
            with self.assertRaises(ValueError):source_patch({**row,"stock":"12"},open_source(p))
            s.cell(1,3,"Размер")
            w.save(p)
            with self.assertRaises(ValueError):open_source(p)
        self.assertEqual(container_column("С2/3"),"C2-3")
        self.assertEqual(container_column("ОКС"),"ОКС")
        with self.assertRaises(ValueError): container_column("6-1")
    def test_missing_column_does_not_erase_unverified_values(self):
        from price_guard import XlsxSheet
        sheets={"Sheet":(XlsxSheet([[""],["Астильба","С2/3",100]]),0,{"name":0,"container":1,"price":2})}
        row={"source_sheet":"Sheet","source_row":"2","original_name":"Астильба","purchase_price":"100","stock":"","height":"","girth":"2–3 см","container":"C2"}
        _,changes=source_patch(row,sheets)
        self.assertEqual(changes,{"girth":{"before":"2–3 см","after":""},"container":{"before":"C2","after":"C2-3"}})
        with self.assertRaises(ValueError):source_patch({**row,"height":"20–40 см"},sheets)
    def test_source_patches_dimensions_only(self):
        row={"source_sheet":"ПОЛЕ","source_row":"2","original_name":"Береза карельская КС-06-1","purchase_price":"45000.0","stock":"2","height":"6–1 см","girth":"14–16 см"}
        val,changes=source_patch(row,{"ПОЛЕ":(FakeSheet(),0)})
        self.assertEqual(changes,{"height":{"before":"6–1 см","after":"400–450 см"}})
        self.assertEqual(row["height"],"6–1 см")
        with self.assertRaises(ValueError): source_patch({**row,"purchase_price":"10"},{"ПОЛЕ":(FakeSheet(),0)})
        with self.assertRaises(ValueError): source_patch({**row,"stock":"3"},{"ПОЛЕ":(FakeSheet(),0)})
        with self.assertRaises(ValueError): source_patch({**row,"original_name":"Береза другая"},{"ПОЛЕ":(FakeSheet(),0)})
    def test_csv_audit_preserves_source_and_blocks_bad_headers(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"input.csv"; fields=sorted(FIELDS)
            with p.open("w",encoding="utf-8",newline="") as f:
                w=csv.DictWriter(f,fieldnames=fields,delimiter=";");w.writeheader()
                w.writerow({"supplier":"Тест","source_file":"a.csv","source_sheet":"1","source_row":"2","canonical_name":"Ель 60–80 см","original_name":"Ель 60–80 см","supplier_sku":"TEST-1","height":"60–80 см","purchase_price":"20","sell_price":"30","stock":"2","active":"1"})
            before=p.read_bytes()
            r=scan(p)
            self.assertEqual(r["summary"]["title_technical_suffix"],1)
            self.assertEqual(r["source_verified_patches"],[])
            self.assertEqual(before,p.read_bytes())
            p.write_text("x;y\na;b",encoding="utf-8")
            with self.assertRaises(ValueError):scan(p)

if __name__=="__main__":unittest.main()
