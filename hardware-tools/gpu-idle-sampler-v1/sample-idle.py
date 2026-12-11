"""Bounded debugfs status sampling; no submissions, counters, or raw DMA logs."""
from pathlib import Path
import json
import random
import re
import threading
import time


def parse_status(text):
    result = {}
    matches = list(re.finditer(r'^([0-9a-f]+\.gpu) Status:\s*$', text, re.M))
    for index, match in enumerate(matches):
        name = match.group(1)
        if name in result:
            raise ValueError('Duplicate GPU section')
        section = text[match.end():matches[index + 1].start() if index + 1 < len(matches) else len(text)]
        idle = re.findall(r'^\s*idle:\s*(0x[0-9a-f]+)\s*$', section, re.M)
        model = re.findall(r'^\s*model:\s*(0x[0-9a-f]+)\s*$', section, re.M)
        if len(idle) != 1 or len(model) != 1:
            raise ValueError('Missing or duplicate status fields: ' + name)
        modules = sorted(set(re.findall(r'^\s*([A-Z0-9]+) is not idle\s*$', section, re.M)))
        rendering = [v for v in modules if v not in ('FE', 'MC')]
        result[name] = {
            'model': int(model[0], 16), 'idle_raw': int(idle[0], 16),
            'nonidle_modules': modules, 'nonidle_render_modules': rendering,
            'classification': 'render_blocks_active' if rendering else (
                'front_end_or_memory_only' if modules else 'all_reported_blocks_idle'),
        }
    if '38000000.gpu' not in result or result['38000000.gpu']['model'] != 0x600:
        raise ValueError('Expected GC600 section missing')
    return result


class IdleSampler:
    def __init__(self, path='/sys/kernel/debug/dri/0/gpu', period_ms=40, seed=20261210):
        if not 20 <= period_ms <= 1000:
            raise ValueError('Sample period outside bounds')
        self.path = Path(path)
        self.period_ms = period_ms
        self.seed = seed
        self.records = []
        self.stop_event = threading.Event()
        self.thread = None
        self.started_ns = None
        self.stopped_ns = None
        self.termination = None

    def start(self):
        if self.thread is not None:
            raise RuntimeError('Sampler already started')
        self.started_ns = time.monotonic_ns()
        self.thread = threading.Thread(target=self._run, name='gpu-idle-sampler', daemon=True)
        self.thread.start()

    def _run(self):
        rng = random.Random(self.seed)
        due = time.monotonic_ns()
        failures = 0
        while not self.stop_event.is_set():
            if len(self.records) >= 4000 or time.monotonic_ns() - self.started_ns > 120_000_000_000:
                self.termination = 'bounded_limit'
                break
            wait = (due - time.monotonic_ns()) / 1e9
            if wait > 0 and self.stop_event.wait(wait):
                break
            begin = time.monotonic_ns()
            try:
                text = self.path.read_text()
                end = time.monotonic_ns()
                gpus = parse_status(text)
                row = {'planned_ns': due, 'read_begin_ns': begin, 'read_end_ns': end,
                       'parse_end_ns': time.monotonic_ns(), 'gpus': gpus}
                failures = 0
            except Exception as error:
                row = {'planned_ns': due, 'read_begin_ns': begin,
                       'read_end_ns': time.monotonic_ns(), 'error': type(error).__name__ + ': ' + str(error)}
                failures += 1
            self.records.append(row)
            if failures >= 3:
                self.termination = 'three_read_errors'
                break
            due += int(self.period_ms * 1e6 * rng.uniform(.8, 1.2))
            if due < time.monotonic_ns():
                due = time.monotonic_ns() + int(self.period_ms * 1e6)
        self.stopped_ns = time.monotonic_ns()
        if self.termination is None:
            self.termination = 'stopped'

    def stop(self, output):
        self.stop_event.set()
        if self.thread is not None:
            self.thread.join(timeout=5)
        complete = self.thread is None or not self.thread.is_alive()
        report = {
            'format': 'GPU_IDLE_STATUS_V1', 'path': str(self.path),
            'period_ms': self.period_ms, 'jitter_fraction': .2, 'seed': self.seed,
            'started_ns': self.started_ns, 'stopped_ns': self.stopped_ns,
            'termination': self.termination, 'thread_stopped': complete,
            'interpretation': 'Global status samples, not per-job execution time. Read brackets include all GPU sections. FE and MC alone are separate from rendering-block activity. Debugfs reads can wake GPUs and postpone autosuspend.',
            'samples': list(self.records),
        }
        Path(output).write_text(json.dumps(report, separators=(',', ':')))
        return {'samples': len(self.records), 'thread_stopped': complete, 'termination': self.termination}


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('output')
    parser.add_argument('--seconds', type=float, default=1)
    args = parser.parse_args()
    if not 0 < args.seconds <= 120:
        parser.error('Duration must be between 0 and 120 seconds')
    sampler = IdleSampler()
    sampler.start()
    try:
        time.sleep(args.seconds)
    finally:
        print(json.dumps(sampler.stop(args.output)))
