#ifndef MIRROR_UI_DIFF_H
#define MIRROR_UI_DIFF_H
#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>
struct ui_diff_stats { uint64_t considered, converted, equal, alpha_zero, alpha_fractional, alpha_opaque; };
/* Bounds are validated/clipped by the caller. Previous/canonical are complete
 * retained images; source is held under wl_shm read access for this call. */
static inline void ui_diff_rect(const uint8_t *source, size_t source_stride,
 uint8_t *previous, uint8_t *canonical, size_t retained_stride,
 int x1, int y1, int x2, int y2, bool force,
 const uint8_t unpremultiply[256][256], int *changed_min, int *changed_max,
 struct ui_diff_stats *stats) {
 for(int y=y1;y<y2;y++) {
  const uint8_t *input=source+(size_t)y*source_stride;
  uint8_t *prior=previous+(size_t)y*retained_stride;
  uint8_t *output=canonical+(size_t)y*retained_stride;
  stats->considered+=(uint64_t)(x2-x1);
  if(!force && memcmp(input+(size_t)x1*4,prior+(size_t)x1*4,(size_t)(x2-x1)*4)==0) {
   stats->equal+=(uint64_t)(x2-x1);continue;
  }
  for(int start=x1;start<x2;start+=32) {
   int end=start+32<x2 ? start+32 : x2;
   size_t offset=(size_t)start*4, bytes=(size_t)(end-start)*4;
   if(!force && memcmp(input+offset,prior+offset,bytes)==0) {stats->equal+=(uint64_t)(end-start);continue;}
   memcpy(prior+offset,input+offset,bytes);
   for(int x=start;x<end;x++) {
    const uint8_t *in=input+(size_t)x*4;uint8_t *out=output+(size_t)x*4;uint8_t a=in[3];
    if(a==255){memcpy(out,in,4);}else if(a==0){memset(out,0,4);}else{
     out[0]=unpremultiply[a][in[0]];out[1]=unpremultiply[a][in[1]];out[2]=unpremultiply[a][in[2]];out[3]=a;
    }
    if(force){if(!a)stats->alpha_zero++;else if(a==255)stats->alpha_opaque++;else stats->alpha_fractional++;}
   }
   stats->converted+=(uint64_t)(end-start);
   if(start<changed_min[y])changed_min[y]=start;
   if(end>changed_max[y])changed_max[y]=end;
  }
 }
}
#endif
