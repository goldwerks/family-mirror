#!/usr/bin/env python3
"""Compile only the candidate's pure dimension helpers; no graphics or device I/O."""
import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', type=Path, default=Path(__file__).resolve().parents[1]/'cage-source'/'cached-overlay.c')
parser.add_argument('--cc', default='cc')
args = parser.parse_args()
compiler = shutil.which(args.cc)
if not compiler:
    parser.error('An existing C compiler is required; this test installs nothing.')
source = args.source.read_text()
start = '/* BEGIN tested NV12 geometry contract: dimensions refer to decoder storage. */'
end = '/* END tested NV12 geometry contract. */'
assert source.count(start) == source.count(end) == 1
helpers = source.split(start, 1)[1].split(end, 1)[0]
tests = r'''
static unsigned checks;
#define CHECK(expr) do { checks++; if (!(expr)) { fprintf(stderr, "FAIL line %d: %s\n", __LINE__, #expr); return 1; } } while (0)
int main(void) {
    int w = -1, h = -1;
    /* Every native style supports migration without widening the style contract. */
    const char *native_styles[] = {"ocean", "cyberpunk-retro", "digital-rise", "deep-sea", "aquarium"};
    for (unsigned i=0;i<sizeof(native_styles)/sizeof(native_styles[0]);i++) {
        const bool fullres = fullres_background_style(native_styles[i]);
        CHECK(fullres);
        CHECK(nv12_video_geometry(fullres,544,960,&w,&h) && w == 540 && h == 960);
        CHECK(nv12_video_geometry(fullres,1088,1920,&w,&h) && w == 1080 && h == 1920);
        CHECK(nv12_viewport_matches(fullres,1088,1920,true,true,0,0,1080,1920,1080,1920));
    }
    const char *invalid_styles[] = {NULL,"","base-style-1","fui-cyan","fui-cinematic","fui-amber",
        "Ocean","ocean "," aquarium","../deep-sea","deep-sea-test","aquarium;echo test",
        "https://example.test/video.mp4"};
    for (unsigned i=0;i<sizeof(invalid_styles)/sizeof(invalid_styles[0]);i++) {
        const bool fullres = fullres_background_style(invalid_styles[i]);
        CHECK(!fullres);
        CHECK(!nv12_video_geometry(fullres,1088,1920,&w,&h));
    }
    /* Established and new decoder padding contracts. */
    CHECK(nv12_video_geometry(false, 540, 960, &w, &h) && w == 540 && h == 960);
    CHECK(nv12_video_geometry(false, 544, 960, &w, &h) && w == 540 && h == 960);
    CHECK(nv12_video_geometry(true, 544, 960, &w, &h) && w == 540 && h == 960);
    CHECK(nv12_video_geometry(true, 1080, 1920, &w, &h) && w == 1080 && h == 1920);
    CHECK(nv12_video_geometry(true, 1088, 1920, &w, &h) && w == 1080 && h == 1920);
    CHECK(!nv12_video_geometry(false, 1080, 1920, &w, &h));
    CHECK(!nv12_video_geometry(false, 1088, 1920, &w, &h));
    /* Crossed families, unexplained extra rows/columns, zero and negative sizes fail. */
    const int rejected[][2] = {{540,1920},{544,1920},{1080,960},{1088,960},
        {1088,1936},{1081,1920},{1072,1920},{542,960},{544,976},{0,0},{-1,960},
        {1920,1080},{2160,3840}};
    for (unsigned i=0;i<sizeof(rejected)/sizeof(rejected[0]);i++)
        CHECK(!nv12_video_geometry(true,rejected[i][0],rejected[i][1],&w,&h));
    CHECK(nv12_viewport_matches(false,544,960,true,true,0,0,540,960,1080,1920));
    CHECK(nv12_viewport_matches(true,1088,1920,true,true,0,0,1080,1920,1080,1920));
    CHECK(nv12_viewport_matches(true,1080,1920,true,true,0,0,1080,1920,1080,1920));
    /* Storage and visible crop are paired, not two independent allowlists. */
    CHECK(!nv12_viewport_matches(true,544,960,true,true,0,0,1080,1920,1080,1920));
    CHECK(!nv12_viewport_matches(true,1088,1920,true,true,0,0,540,960,1080,1920));
    CHECK(!nv12_viewport_matches(false,1088,1920,true,true,0,0,1080,1920,1080,1920));
    CHECK(!nv12_viewport_matches(true,1088,1920,false,true,0,0,1080,1920,1080,1920));
    CHECK(!nv12_viewport_matches(true,1088,1920,true,false,0,0,1080,1920,1080,1920));
    CHECK(!nv12_viewport_matches(true,1088,1920,true,true,1,0,1080,1920,1080,1920));
    CHECK(!nv12_viewport_matches(true,1088,1920,true,true,0,1,1080,1920,1080,1920));
    CHECK(!nv12_viewport_matches(true,1088,1920,true,true,0,0,1088,1920,1080,1920));
    CHECK(!nv12_viewport_matches(true,1088,1920,true,true,0,0,1079.5,1920,1080,1920));
    CHECK(!nv12_viewport_matches(true,1088,1920,true,true,0,0,1080,1920,1080,1919));
    CHECK(!nv12_viewport_matches(true,1088,1920,true,true,0,0,1080,1920,1920,1080));
    printf("PASS %u native style and NV12 storage/crop contract checks (no device access)\n",checks);
    return 0;
}
'''
with tempfile.TemporaryDirectory(prefix='mirror-video-geometry-') as temp:
    root = Path(temp)
    unit = root/'geometry-test.c'
    binary = root/'geometry-test'
    unit.write_text('#include <stdbool.h>\n#include <stddef.h>\n#include <stdio.h>\n#include <string.h>\n'+helpers+tests)
    subprocess.run([compiler,'-std=c11','-O2','-Wall','-Wextra','-Werror',str(unit),'-o',str(binary)],check=True)
    subprocess.run([str(binary)],check=True)
