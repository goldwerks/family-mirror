#ifndef CG_LIVE_UI_H
#define CG_LIVE_UI_H
#include <stdbool.h>
#include <stdint.h>
#include <time.h>
struct cg_server; struct cg_view; struct cg_output;
struct wlr_compositor; struct wlr_buffer; struct wlr_surface;
bool cg_live_ui_init(struct cg_server *, struct wlr_compositor *);
bool cg_live_ui_is_view(struct cg_view *);
void cg_live_ui_map(struct cg_view *, struct wlr_surface *);
void cg_live_ui_unmap(struct cg_view *);
bool cg_live_ui_attach_output(struct cg_output *);
struct wlr_buffer *cg_live_ui_buffer(struct cg_server *);
uint64_t cg_live_ui_generation(struct cg_server *);
const char *cg_live_ui_error(struct cg_server *);
void cg_live_ui_frame_done(struct cg_output *, const struct timespec *);
void cg_live_ui_report(struct cg_server *);
bool cg_live_ui_video_active(struct cg_server *);
void cg_live_ui_finish(struct cg_server *);
#endif
