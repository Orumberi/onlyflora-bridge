import csv
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from verify_live_repair import FIELDS, verify

class RepairTest(unittest.TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.old=Path(self.temp.name)/'old.csv'
        self.new=Path(self.temp.name)/'new.csv'
        self.row=dict(zip(FIELDS,['variant','10','20','Nursery · 12–14 см · WRB','SKU20','RUB','100','50','0','4','1','1','<{12–14 см}>','<{WRB}>','<{Nursery}>']))
        self.fix=dict(self.row)
        self.fix[FIELDS[3]]='Nursery · 400–450 см · WRB'
        self.fix[FIELDS[12]]='<{400–450 см}>'
    def write(self,path,rows,fields):
        with path.open('w',encoding='utf-8',newline='') as f:
            w=csv.DictWriter(f,fieldnames=fields,delimiter=';')
            w.writeheader();w.writerows(rows)
    def run_case(self,old=None,new=None):
        self.write(self.old,old if old is not None else [self.row],(*FIELDS,'Вес','Extra feature'))
        self.write(self.new,new if new is not None else [self.fix],FIELDS)
        return verify(self.old,self.new)
    def test_valid(self):
        self.assertEqual(self.run_case()['sku_count'],1)
    def test_price(self):
        self.fix[FIELDS[6]]='0'
        with self.assertRaises(ValueError): self.run_case()
    def test_stock(self):
        self.fix[FIELDS[9]]='0'
        with self.assertRaises(ValueError): self.run_case()
    def test_missing_feature(self):
        self.fix[FIELDS[13]]=''
        with self.assertRaises(ValueError): self.run_case()
    def test_extra_feature(self):
        self.row['Extra feature']='value'
        with self.assertRaises(ValueError): self.run_case()
    def test_unknown_id(self):
        self.fix[FIELDS[2]]='99'
        with self.assertRaises(ValueError): self.run_case()
    def test_duplicate(self):
        with self.assertRaises(ValueError): self.run_case(new=[self.fix,self.fix])
    def test_name_mismatch(self):
        self.fix[FIELDS[3]]='other'
        with self.assertRaises(ValueError): self.run_case()
    def test_collision(self):
        other=dict(self.fix);other[FIELDS[2]]='21';other[FIELDS[4]]='SKU21'
        with self.assertRaises(ValueError): self.run_case(old=[self.row,other])
    def test_single_variant(self):
        self.row[FIELDS[0]]='product_variant'
        with self.assertRaises(ValueError): self.run_case()
