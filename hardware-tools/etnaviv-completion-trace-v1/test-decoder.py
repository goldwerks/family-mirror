import importlib.util
import pathlib
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('completion_decoder', pathlib.Path(__file__).with_name('decode.py'))
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)


class DecodeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = pathlib.Path(self.temp.name)/'trace.bin'
        self.h = dict.fromkeys(d.HEADER_FIELDS, 0)
        self.h.update(magic=b'ETNACV1\0', version=1, header_size=200, record_size=224, pid=12,
                      capacity=20, pending_limit=4, poll_us=2000, duration_ms=60000,
                      started_ns=100, deadline_ns=60000000100, updated_ns=500, written=1)
        self.r = dict.fromkeys(d.RECORD_FIELDS, 0)
        self.r.update(pid=12, tid=13, fence=33, pipe=0, status=1,
                      intercept_ns=110, entry_ns=120, exit_ns=130, enqueue_ns=160,
                      dup_begin_ns=140, dup_end_ns=150, first_poll_begin_ns=170, first_poll_end_ns=180,
                      last_busy_begin_ns=170, last_busy_end_ns=180, ready_begin_ns=270, ready_end_ns=280,
                      previous_poll_end_ns=280, final_ns=300, poll_count=2, busy_count=1,
                      poll_total_ns=20, max_poll_ns=10)

    def tearDown(self):
        self.temp.cleanup()

    def write(self, records=None):
        records = [self.r] if records is None else records
        self.path.write_bytes(d.HEADER_STRUCT.pack(*(self.h[k] for k in d.HEADER_FIELDS))+
                              b''.join(d.RECORD_STRUCT.pack(*(r[k] for k in d.RECORD_FIELDS)) for r in records))

    def test_conservative_bracket(self):
        self.write()
        r = d.decode(self.path)['records'][0]
        self.assertEqual((r['completion_lower_ns'], r['completion_upper_ns']), (170, 280))
        self.assertEqual(r['join_key'], [12, 0, 33])

    def test_first_ready_upper_only(self):
        self.r.update(status=2, busy_count=0, poll_count=1, last_busy_begin_ns=0, last_busy_end_ns=0,
                      first_poll_begin_ns=270, first_poll_end_ns=280, poll_total_ns=10)
        self.write()
        r = d.decode(self.path)['records'][0]
        self.assertIsNone(r['completion_lower_ns'])
        self.assertEqual(r['completion_upper_ns'], 280)

    def test_partial_record(self):
        self.write(); self.path.write_bytes(self.path.read_bytes()[:-1])
        with self.assertRaisesRegex(ValueError, 'partial'):
            d.decode(self.path)

    def test_duplicate_sequence(self):
        self.write([self.r, self.r])
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            d.decode(self.path)

    def test_explicit_incomplete_tail(self):
        self.write(); self.path.write_bytes(self.path.read_bytes()+b'partial')
        out = d.decode(self.path, allow_incomplete_tail=True)
        self.assertEqual(out['ignored_tail_bytes'], 7)
        self.assertEqual(len(out['records']), 1)
        self.assertIn('steady-window coverage', out['warnings'][0])

    def test_bad_bracket(self):
        self.r['last_busy_end_ns'] = 275; self.write()
        with self.assertRaisesRegex(ValueError, 'busy/ready'):
            d.decode(self.path)

    def test_header_ahead_rejected(self):
        self.h['written'] = 2; self.write()
        with self.assertRaisesRegex(ValueError, 'record count'):
            d.decode(self.path)

    def test_live_header_allowed(self):
        self.h['written'] = 0; self.write()
        self.assertIn('live snapshot', d.decode(self.path)['warnings'][0])

    def test_unknown_status(self):
        self.r['status'] = 99; self.write()
        with self.assertRaisesRegex(ValueError, 'unknown status'):
            d.decode(self.path)


if __name__ == '__main__':
    unittest.main()
