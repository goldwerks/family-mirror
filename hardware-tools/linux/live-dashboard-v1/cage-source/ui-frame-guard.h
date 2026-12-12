#ifndef MIRROR_UI_FRAME_GUARD_H
#define MIRROR_UI_FRAME_GUARD_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define UI_FRAME_RECOVERY_NS UINT64_C(5000000000)
struct ui_frame_guard { uint64_t deadline_ns; };
enum ui_frame_result { UI_FRAME_ACCEPT, UI_FRAME_HOLD, UI_FRAME_EXPIRED };

/* The caller validates ARGB8888 format, dimensions and stride, and holds read
 * access to the complete source buffer. This guard never modifies any pixels.
 * A rejected frame must not enter the retained image or its damage history.
 * The caller enforces deadline_ns from its timer even if commits stop, and
 * clears it only after a full accepted replacement has been committed. */
static inline enum ui_frame_result ui_frame_guard_check(struct ui_frame_guard *guard,
 const uint8_t *pixels, size_t stride, int width, int height, uint64_t now, bool ready) {
 if (guard->deadline_ns && now >= guard->deadline_ns) return UI_FRAME_EXPIRED;
 bool edge_clear = true;
 for (int x = 0; x < width; x++) {
  if (pixels[(size_t)x * 4 + 3]) { edge_clear = false; break; }
 }
 if (!edge_clear) {
  if (ready && !guard->deadline_ns) {
   guard->deadline_ns = now > UINT64_MAX - UI_FRAME_RECOVERY_NS ?
    UINT64_MAX : now + UI_FRAME_RECOVERY_NS;
  }
  return UI_FRAME_HOLD;
 }
 if (!guard->deadline_ns) return UI_FRAME_ACCEPT;

 /* Only recovery candidates need a full alpha scan. Keep a blank/opaque
  * loading buffer from replacing the last validated transparent dashboard.
  * These are the existing initial dashboard qualification thresholds. */
 uint64_t zero = 0, fractional = 0, opaque = 0;
 const uint64_t total = (uint64_t)width * (uint64_t)height;
 for (int y = 0; y < height; y++) {
  const uint8_t *row = pixels + (size_t)y * stride;
  for (int x = 0; x < width; x++) {
   const uint8_t alpha = row[(size_t)x * 4 + 3];
   if (!alpha) zero++;
   else if (alpha == 255) opaque++;
   else fractional++;
  }
 }
 return zero > total / 100 && fractional > total / 10 && opaque > 100 ?
  UI_FRAME_ACCEPT : UI_FRAME_HOLD;
}
#endif
