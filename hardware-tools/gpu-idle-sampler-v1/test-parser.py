import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('sampler', Path(__file__).with_name('sample-idle.py'))
sampler = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sampler)


class ParserTest(unittest.TestCase):
    base = '38000000.gpu Status:\n model: 0x600\n idle: 0x7fffffff\n'

    def test_all_idle(self):
        self.assertEqual(sampler.parse_status(self.base)['38000000.gpu']['classification'], 'all_reported_blocks_idle')

    def test_front_end_and_memory_separate(self):
        value = sampler.parse_status(self.base + ' FE is not idle\n MC is not idle\n')['38000000.gpu']
        self.assertEqual(value['classification'], 'front_end_or_memory_only')
        self.assertEqual(value['nonidle_render_modules'], [])

    def test_render_and_second_gpu(self):
        text = self.base + ' SH is not idle\n TX is not idle\n DMA seems to be stuck\n last fetch 64 bit word: 0xaabb 0xccdd\n'
        text += '38008000.gpu Status:\n model: 0x520\n idle: 0x7fffffff\n'
        value = sampler.parse_status(text)
        self.assertEqual(value['38000000.gpu']['nonidle_render_modules'], ['SH', 'TX'])
        self.assertEqual(value['38008000.gpu']['classification'], 'all_reported_blocks_idle')
        self.assertNotIn('aabb', str(value))

    def test_bad_fields_fail(self):
        for text in ['', self.base.replace('model: 0x600', 'model: 0x520'), self.base.replace('idle: 0x7fffffff', ''), self.base + self.base]:
            with self.assertRaises(ValueError):
                sampler.parse_status(text)


unittest.main()
