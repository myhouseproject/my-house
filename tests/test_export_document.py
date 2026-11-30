"""Importer dokumentu aplikacji: kompletność, unikalne id, pochodzenie każdego elementu."""
import unittest

from scripts.export_document import SCHEMA, build_document


class ExportDocumentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doc = build_document()

    def test_schema_and_element_counts(self):
        self.assertEqual(self.doc['schema'], SCHEMA)
        self.assertGreater(len(self.doc['walls']), 20)
        self.assertGreater(len(self.doc['openings']), 20)
        self.assertEqual(len(self.doc['rooms']), 15)

    def test_ids_unique_and_every_element_has_provenance(self):
        elements = self.doc['walls'] + self.doc['openings'] + self.doc['rooms']
        ids = [e['id'] for e in elements]
        self.assertEqual(len(ids), len(set(ids)))
        for e in elements:
            self.assertIn(e['provenance']['status'], {'measured', 'project', 'ordered', 'assumed', 'derived'}, e['id'])

    def test_as_built_measurements_are_carried_over(self):
        r07 = next(r for r in self.doc['rooms'] if r['id'] == 'R07')
        self.assertEqual(r07['provenance']['status'], 'measured')

    def test_openings_have_consistent_heights(self):
        for o in self.doc['openings']:
            self.assertLess(o['sill_mm'], o['top_mm'], o['id'])


if __name__ == '__main__':
    unittest.main()
