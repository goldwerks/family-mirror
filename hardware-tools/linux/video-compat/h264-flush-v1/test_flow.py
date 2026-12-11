from pathlib import Path
import hashlib, re, subprocess, tarfile
root=Path(__file__).resolve().parent
src=root/'source/gst-plugins-bad-1.26.2'
name='sys/v4l2codecs/gstv4l2codech264dec.c'
s=(src/name).read_text()
# Verify that only H264 changed in the entire plugin source subtree.
changes=[]
with tarfile.open(root/'downloads/gst-plugins-bad1.0_1.26.2.orig.tar.xz') as tar:
 for member in tar:
  prefix='gst-plugins-bad-1.26.2/'
  if member.isfile() and member.name.startswith(prefix+'sys/v4l2codecs/'):
   rel=member.name[len(prefix):]
   old=tar.extractfile(member).read()
   if old!=(src/rel).read_bytes(): changes.append(rel)
assert changes==[name],changes
assert not any('v4l2codecs/' in p.read_text(errors='replace') for p in (root/'source/debian/patches').glob('*.patch'))

def function(name):
 match=re.search(r'static (?:gboolean|GstFlowReturn)\n'+name+r'\s*\(',s)
 assert match,name
 start=s.index('{',match.end()); depth=1; end=start+1
 while depth:
  if s[end]=='{':depth+=1
  if s[end]=='}':depth-=1
  end+=1
 return s[match.start():end]
ensure=function('gst_v4l2_codec_h264_dec_ensure_output_buffer')
submit=function('gst_v4l2_codec_h264_dec_submit_bitstream')
end=function('gst_v4l2_codec_h264_dec_end_picture')
slice_fn=function('gst_v4l2_codec_h264_dec_decode_slice')
assert ensure.startswith('static GstFlowReturn')
assert submit.startswith('static GstFlowReturn')
assert 'ret = flow_ret;' in submit and 'ret = GST_FLOW_OK;' in submit
assert 'g_return_val_if_fail (frame, GST_FLOW_ERROR)' in submit
assert 'return FALSE;' not in ensure+submit+end+slice_fn
assert '!gst_v4l2_codec_h264_dec_submit_bitstream' not in s
assert '!gst_v4l2_codec_h264_dec_ensure_output_buffer' not in s
preamble=r'''
#include <assert.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdio.h>
typedef int GstFlowReturn;
typedef unsigned int guint;
typedef struct { int unused; } GstBuffer;
typedef struct { void *src_pool; } GstV4l2CodecH264Dec;
typedef GstV4l2CodecH264Dec GstH264Decoder;
typedef struct { GstBuffer *output_buffer; } GstVideoCodecFrame;
typedef struct { int field; bool second_field; } GstH264Picture;
#define GST_FLOW_OK 0
#define GST_FLOW_FLUSHING (-2)
#define GST_FLOW_EOS (-3)
#define GST_FLOW_ERROR (-5)
#define GST_H264_PICTURE_FIELD_FRAME 0
#define V4L2_BUF_FLAG_M2M_HOLD_CAPTURE_BUF 0x200u
#define GST_BUFFER_POOL(x) (x)
#define GST_V4L2_CODEC_H264_DEC(x) (x)
#define GST_DEBUG_OBJECT(...) ((void)0)
#define GST_ELEMENT_ERROR(...) ((void)0)
static GstFlowReturn acquire_result, submit_result;
static guint seen_flags, acquire_calls;
static GstBuffer output_buffer;
static GstFlowReturn gst_buffer_pool_acquire_buffer(void *pool, GstBuffer **buffer, void *params) {
 (void)pool;(void)params; acquire_calls++;
 if(acquire_result==GST_FLOW_OK)*buffer=&output_buffer;
 return acquire_result;
}
static GstFlowReturn gst_v4l2_codec_h264_dec_submit_bitstream(GstV4l2CodecH264Dec *self, GstH264Picture *picture, guint flags) {
 (void)self;(void)picture;seen_flags=flags;return submit_result;
}
'''
main=r'''
int main(void) {
 GstV4l2CodecH264Dec decoder={0}; GstVideoCodecFrame frame={0};
 GstH264Picture picture={0};
 const int results[]={GST_FLOW_OK,GST_FLOW_FLUSHING,GST_FLOW_EOS,GST_FLOW_ERROR};
 for(unsigned i=0;i<4;i++) {
  acquire_result=results[i];frame.output_buffer=NULL;
  assert(gst_v4l2_codec_h264_dec_ensure_output_buffer(&decoder,&frame)==results[i]);
  assert((frame.output_buffer!=NULL)==(results[i]==GST_FLOW_OK));
  submit_result=results[i];
  assert(gst_v4l2_codec_h264_dec_end_picture(&decoder,&picture)==results[i]);
  assert(seen_flags==0);
 }
 frame.output_buffer=&output_buffer;unsigned before=acquire_calls;
 assert(gst_v4l2_codec_h264_dec_ensure_output_buffer(&decoder,&frame)==GST_FLOW_OK);
 assert(acquire_calls==before);
 picture.field=1;picture.second_field=false;submit_result=GST_FLOW_FLUSHING;
 assert(gst_v4l2_codec_h264_dec_end_picture(&decoder,&picture)==GST_FLOW_FLUSHING);
 assert(seen_flags==V4L2_BUF_FLAG_M2M_HOLD_CAPTURE_BUF);
 picture.second_field=true;
 assert(gst_v4l2_codec_h264_dec_end_picture(&decoder,&picture)==GST_FLOW_FLUSHING);
 assert(seen_flags==0);
 puts("PASS: extracted actual H264 helpers preserve OK/FLUSHING/EOS/ERROR; existing-buffer fast path and field flags unchanged");
}
'''
out=root/'build/test_flow.generated.c'
out.write_text(preamble+'\n'+ensure+'\n'+end+'\n'+main)
subprocess.run(['cc','-std=c11','-Wall','-Wextra','-Werror',str(out),'-o',str(root/'build/test_flow')],check=True)
subprocess.run([str(root/'build/test_flow')],check=True)
print('PASS: only H264 source changed; Debian carries no plugin patch; all changed flow-return call sites checked')
