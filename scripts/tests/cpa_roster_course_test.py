"""Testes locais, exclusivamente sintéticos, do importador CPA matrícula + curso."""
import contextlib
import csv
import io
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]))
from cpa_prepare_student_roster import digest, generate

CAMPAIGN = "11111111-1111-4111-8111-111111111111"
INSTITUTION = "22222222-2222-4222-8222-222222222222"
SECRET = "a"*64

class CourseRosterTests(unittest.TestCase):
    def sql(self, rows, total):
        with tempfile.TemporaryDirectory() as folder:
            path=pathlib.Path(folder)/"synthetic.csv"
            with path.open("w",encoding="utf-8-sig",newline="") as file:
                writer=csv.writer(file)
                writer.writerow(["Matrícula", "Nome", "Curso"])
                writer.writerows(rows)
            out=io.StringIO()
            with contextlib.redirect_stdout(out),contextlib.redirect_stderr(io.StringIO()):
                generate(path,CAMPAIGN,INSTITUTION,"2026/2","TESTE",total,SECRET)
            return out.getvalue()

    def test_uses_only_enrollment_and_course(self):
        sql=self.sql([("00001234","NOME SINTÉTICO"," Direito ")],1)
        good=digest(SECRET,"cpa-enrollment-course-v2",CAMPAIGN,"00001234","DIREITO")
        wrong=digest(SECRET,"cpa-enrollment-course-v2",CAMPAIGN,"00001234","ENFERMAGEM")
        single=digest(SECRET,"cpa-enrollment-v2",CAMPAIGN,"00001234")
        self.assertIn(good,sql)
        self.assertIn(single,sql)
        self.assertIn("'DIREITO'",sql)
        self.assertNotIn(wrong,sql)
        self.assertNotIn("'00001234'",sql)
        self.assertNotIn("NOME SINTÉTICO",sql)
        self.assertNotIn("cpf",sql.lower())
    def test_unicode_course(self):
        sql=self.sql([("00001234","IGNORADO","nutric\u0327a\u0303o")],1)
        self.assertIn(digest(SECRET,"cpa-enrollment-course-v2",CAMPAIGN,"00001234","NUTRIÇÃO"),sql)
    def test_duplicate_enrollment_different_course(self):
        with self.assertRaises(ValueError):
            self.sql([("00001234","X","DIREITO"),("00001234","Y","ENFERMAGEM")],2)
    def test_missing_course(self):
        with self.assertRaises(ValueError):
            self.sql([("00001234","X","")],1)
    def test_total_mismatch(self):
        with self.assertRaises(ValueError):
            self.sql([("00001234","X","DIREITO")],2)

if __name__=="__main__":
    unittest.main()
