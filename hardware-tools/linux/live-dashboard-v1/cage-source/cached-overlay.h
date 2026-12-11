/* Private, bounded hardware-plane experiment. Not a production Cage feature. */
#ifndef CG_CACHED_OVERLAY_H
#define CG_CACHED_OVERLAY_H
#include <stdbool.h>
struct cg_output;
struct cg_cached_overlay;
void cg_cached_overlay_init(struct cg_output *output);
void cg_cached_overlay_finish(struct cg_output *output);
/* Return true when the experiment handled this frame (including a failure). */
bool cg_cached_overlay_frame(struct cg_output *output);
bool cg_cached_overlay_failed(void);
#endif
