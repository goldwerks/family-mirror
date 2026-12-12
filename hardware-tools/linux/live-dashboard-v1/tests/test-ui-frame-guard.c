#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "../cage-source/ui-frame-guard.h"
#include "../cage-source/ui-diff.h"

enum { W = 128, H = 32, STRIDE = W * 4 + 32, BYTES = STRIDE * H,
       RETAINED_STRIDE = W * 4, RETAINED_BYTES = RETAINED_STRIDE * H };
static const uint64_t START = UINT64_C(10000000000);

static void dashboard(uint8_t *pixels) {
 memset(pixels, 0xa5, BYTES); /* Padding must not count as visible alpha. */
 for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
  uint8_t *p = pixels + (size_t)y * STRIDE + (size_t)x * 4;
  p[0] = 12; p[1] = 24; p[2] = 36;
  p[3] = y == 0 ? 0 : y == H - 1 ? 255 : 128;
 }
}

static void timing_and_validation(void) {
 uint8_t good[BYTES], bad[BYTES], blank[BYTES], original[BYTES];
 dashboard(good); memcpy(bad, good, BYTES); bad[3] = 255;
 memcpy(original, bad, BYTES); memset(blank, 0, BYTES);
 struct ui_frame_guard guard = {0};
 assert(ui_frame_guard_check(&guard, bad, STRIDE, W, H, START, false) == UI_FRAME_HOLD);
 assert(guard.deadline_ns == 0); /* Startup has the caller's existing deadline. */
 assert(ui_frame_guard_check(&guard, good, STRIDE, W, H, START, false) == UI_FRAME_ACCEPT);
 assert(ui_frame_guard_check(&guard, good, STRIDE, W, H, START, true) == UI_FRAME_ACCEPT);
 assert(guard.deadline_ns == 0);
 assert(ui_frame_guard_check(&guard, bad, STRIDE, W, H, START, true) == UI_FRAME_HOLD);
 assert(guard.deadline_ns == START + UI_FRAME_RECOVERY_NS);
 assert(memcmp(bad, original, BYTES) == 0);
 assert(ui_frame_guard_check(&guard, bad, STRIDE, W, H, START + 1, true) == UI_FRAME_HOLD);
 assert(guard.deadline_ns == START + UI_FRAME_RECOVERY_NS);
 assert(ui_frame_guard_check(&guard, blank, STRIDE, W, H, START + 2, true) == UI_FRAME_HOLD);
 assert(ui_frame_guard_check(&guard, good, STRIDE, W, H, START + 3, true) == UI_FRAME_ACCEPT);
 assert(guard.deadline_ns == START + UI_FRAME_RECOVERY_NS); /* Caller commits first. */
 assert(ui_frame_guard_check(&guard, good, STRIDE, W, H, guard.deadline_ns, true) == UI_FRAME_EXPIRED);
 assert(ui_frame_guard_check(&guard, bad, STRIDE, W, H, guard.deadline_ns + 1, true) == UI_FRAME_EXPIRED);
 guard.deadline_ns = 0;
 assert(ui_frame_guard_check(&guard, good, STRIDE, W, H, START + UI_FRAME_RECOVERY_NS, true) == UI_FRAME_ACCEPT);
 assert(guard.deadline_ns == 0);
 /* A later incident receives a new bounded window after successful commit. */
 assert(ui_frame_guard_check(&guard, bad, STRIDE, W, H, START * 2, true) == UI_FRAME_HOLD);
 assert(guard.deadline_ns == START * 2 + UI_FRAME_RECOVERY_NS);
 const uint64_t timer_now = guard.deadline_ns; /* No intervening commits required. */
 assert(timer_now >= guard.deadline_ns);
 assert(ui_frame_guard_check(&guard, good, STRIDE, W, H, timer_now, true) == UI_FRAME_EXPIRED);
}

static void alpha_thresholds(void) {
 uint8_t pixels[BYTES];
 struct ui_frame_guard guard = {START + UI_FRAME_RECOVERY_NS};
 dashboard(pixels);
 assert(ui_frame_guard_check(&guard, pixels, STRIDE, W, H, START, true) == UI_FRAME_ACCEPT);
 /* A clear edge on an otherwise opaque loading frame is not a dashboard. */
 for (int y = 1; y < H; y++) for (int x = 0; x < W; x++) pixels[(size_t)y * STRIDE + (size_t)x * 4 + 3] = 255;
 assert(ui_frame_guard_check(&guard, pixels, STRIDE, W, H, START, true) == UI_FRAME_HOLD);
 dashboard(pixels);
 for (int x = 100; x < W; x++) pixels[(size_t)(H - 1) * STRIDE + (size_t)x * 4 + 3] = 128;
 assert(ui_frame_guard_check(&guard, pixels, STRIDE, W, H, START, true) == UI_FRAME_HOLD); /* Exactly100 opaque fails. */
 pixels[(size_t)(H - 1) * STRIDE + 100 * 4 + 3] = 255;
 assert(ui_frame_guard_check(&guard, pixels, STRIDE, W, H, START, true) == UI_FRAME_ACCEPT);
}

static void retained_pixels_and_damage(void) {
 uint8_t first[BYTES], incoming[BYTES], previous[RETAINED_BYTES], canonical[RETAINED_BYTES];
 uint8_t saved_previous[RETAINED_BYTES], saved_canonical[RETAINED_BYTES], table[256][256];
 int row_min[H], row_max[H];
 for (int a = 0; a < 256; a++) for (int c = 0; c < 256; c++) {
  unsigned value = a ? ((unsigned)c * 255 + (unsigned)a / 2) / (unsigned)a : 0;
  table[a][c] = value > 255 ? 255 : value;
 }
 dashboard(first); memset(previous, 0, sizeof(previous)); memset(canonical, 0, sizeof(canonical));
 for (int y = 0; y < H; y++) { row_min[y] = W; row_max[y] = 0; }
 struct ui_diff_stats stats = {0};
 ui_diff_rect(first, STRIDE, previous, canonical, RETAINED_STRIDE, 0, 0, W, H, true, table, row_min, row_max, &stats);
 memcpy(saved_previous, previous, sizeof(previous)); memcpy(saved_canonical, canonical, sizeof(canonical));
 memcpy(incoming, first, BYTES); incoming[3] = 255;
 struct ui_frame_guard guard = {0};
 enum ui_frame_result result = ui_frame_guard_check(&guard, incoming, STRIDE, W, H, START, true);
 assert(result == UI_FRAME_HOLD);
 /* No diff call is permitted for HOLD; input and retained images stay separate. */
 assert(memcmp(previous, saved_previous, sizeof(previous)) == 0);
 assert(memcmp(canonical, saved_canonical, sizeof(canonical)) == 0);

 dashboard(incoming);
 const int changed_x = W - 3, changed_y = H - 2;
 incoming[(size_t)changed_y * STRIDE + (size_t)changed_x * 4] = 60;
 assert(ui_frame_guard_check(&guard, incoming, STRIDE, W, H, START + 1, true) == UI_FRAME_ACCEPT);
 const bool force = guard.deadline_ns != 0;
 assert(force);
 stats = (struct ui_diff_stats){0};
 /* Simulate a tiny damage rectangle unrelated to the actual changed pixel:
  * recovery must ignore it and compare the whole replacement buffer. */
 ui_diff_rect(incoming, STRIDE, previous, canonical, RETAINED_STRIDE,
  force ? 0 : 1, force ? 0 : 1, force ? W : 2, force ? H : 2, force, table, row_min, row_max, &stats);
 guard.deadline_ns = 0;
 assert(stats.considered == W * H);
 assert(previous[(size_t)changed_y * RETAINED_STRIDE + (size_t)changed_x * 4] == 60);
 assert(canonical[(size_t)changed_y * RETAINED_STRIDE + (size_t)changed_x * 4] == table[128][60]);

 incoming[(size_t)5 * STRIDE + (size_t)6 * 4] = 30;
 assert(ui_frame_guard_check(&guard, incoming, STRIDE, W, H, START + 2, true) == UI_FRAME_ACCEPT);
 assert(guard.deadline_ns == 0);
 stats = (struct ui_diff_stats){0};
 ui_diff_rect(incoming, STRIDE, previous, canonical, RETAINED_STRIDE, 6, 5, 7, 6, false, table, row_min, row_max, &stats);
 assert(stats.considered == 1 && stats.converted == 1); /* Ordinary incremental updates resume. */
}

int main(void) {
 timing_and_validation();
 alpha_thresholds();
 retained_pixels_and_damage();
 puts("UI frame guard: timing, alpha qualification, retained pixels and damage recovery passed");
 return 0;
}
