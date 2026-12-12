/* Private live UI bridge: renderer-free SHM client -> damage-tracked straight AR24. */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <time.h>
#include <unistd.h>
#include <drm.h>
#include <drm_fourcc.h>
#include <drm_mode.h>
#include <xf86drm.h>
#include <wayland-server-core.h>
#include <wlr/backend.h>
#include <wlr/interfaces/wlr_buffer.h>
#include <wlr/types/wlr_compositor.h>
#include <wlr/types/wlr_output.h>
#include <wlr/types/wlr_scene.h>
#include <wlr/types/wlr_xdg_shell.h>
#include "live-ui.h"
#include "ui-diff.h"
#include "ui-frame-guard.h"
#include "output.h"
#include "server.h"
#include "view.h"
#include "xdg_shell.h"
#define UI_W 1920
#define UI_H 1080
#define UI_STRIDE (UI_W * 4)
#define UI_BYTES ((size_t)UI_STRIDE * UI_H)
#define UI_SOCKET "mirror-live-ui-v1"
#define UI_APP_ID "family-mirror-live-ui-v1"
#define UI_PREFIX "MIRROR_LIVE_UI_V1 "
struct ui_slot {
 struct wlr_buffer base;
 int fd, dma_fd;
 uint32_t handle, pitch;
 size_t prefix_bytes;
 uint64_t size;
 uint8_t *pixels;
 pixman_region32_t stale;
 uint64_t generation;
};
struct cg_live_ui {
 struct cg_server *server;
 struct wlr_compositor *ui_compositor, *normal_compositor;
 struct cg_output *output;
 struct wlr_surface *surface;
 struct wl_listener commit;
 struct wl_event_source *callback_timer;
 bool callback_timer_armed;
 uint64_t last_callback_ns, all_surface_commits;
 struct ui_slot *slots[3], *selected;
 uint8_t *canonical, *previous_premultiplied;
 uint8_t unpremultiply[256][256];
 const char *error;
 uint64_t generation, commits, copied_pixels, converted_pixels, callbacks, deferred;
 uint64_t considered_pixels, equal_pixels;
 uint64_t work_ns, work_max_ns, first_alpha_zero, first_alpha_fractional, first_alpha_opaque;
 bool ready;
 struct ui_frame_guard frame_guard;
 size_t overlay_prefix_bytes;
 uint64_t last_commit_ns, awake_since_ns;
 bool awake;
 double next_health_check;
 double next_video_state_check;
 bool video_active;
 char *run_dir;
};
static uint64_t now_ns(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC,&t); return (uint64_t)t.tv_sec*1000000000u+t.tv_nsec; }
static void set_error(struct cg_live_ui *ui, const char *why) {
 if (!ui->error) { ui->error=why; fprintf(stderr,UI_PREFIX "{\"event\":\"failure\",\"reason\":\"%s\"}\n",why); }
}
static bool is_ui_client(const struct wl_client *client) {
 struct sockaddr_un address={0}; socklen_t length=sizeof(address);
 if (getsockname(wl_client_get_fd((struct wl_client *)client),(struct sockaddr *)&address,&length)!=0 || address.sun_family!=AF_UNIX) return false;
 address.sun_path[sizeof(address.sun_path)-1]=0;
 const char *name=strrchr(address.sun_path,'/'); name=name ? name+1 : address.sun_path;
 return strcmp(name,UI_SOCKET)==0;
}
static bool filter_global(const struct wl_client *client,const struct wl_global *global,void *data) {
 struct cg_live_ui *ui=data;
 bool special=is_ui_client(client);
 if (global==ui->ui_compositor->global) return special;
 if (global==ui->normal_compositor->global) return !special;
 const struct wl_interface *iface=wl_global_get_interface(global);
 if (special && (strcmp(iface->name,"zwp_linux_dmabuf_v1")==0 || strcmp(iface->name,"wl_drm")==0)) return false;
 return true;
}
static void destroy_slot(struct wlr_buffer *base) {
 struct ui_slot *slot=wl_container_of(base,slot,base);
 if (slot->pixels && slot->pixels!=MAP_FAILED) munmap(slot->pixels,slot->size);
 if (slot->dma_fd>=0) close(slot->dma_fd);
 if (slot->handle) { struct drm_mode_destroy_dumb request={.handle=slot->handle}; drmIoctl(slot->fd,DRM_IOCTL_MODE_DESTROY_DUMB,&request); }
 if (slot->fd>=0) close(slot->fd);
 pixman_region32_fini(&slot->stale);
 free(slot);
}
static bool slot_dmabuf(struct wlr_buffer *base,struct wlr_dmabuf_attributes *attrs) {
 struct ui_slot *slot=wl_container_of(base,slot,base);
 *attrs=(struct wlr_dmabuf_attributes){.width=UI_W,.height=UI_H,.format=DRM_FORMAT_ARGB8888,.modifier=DRM_FORMAT_MOD_LINEAR,.n_planes=1,.fd={slot->dma_fd,-1,-1,-1},.stride={slot->pitch}};
 return true;
}
static const struct wlr_buffer_impl slot_impl={.destroy=destroy_slot,.get_dmabuf=slot_dmabuf};
static struct ui_slot *create_slot(int fd, size_t prefix_bytes) {
 struct ui_slot *slot=calloc(1,sizeof(*slot)); if (!slot) return NULL;
 slot->prefix_bytes=prefix_bytes;
 slot->fd=fcntl(fd,F_DUPFD_CLOEXEC,3); slot->dma_fd=-1;
 pixman_region32_init_rect(&slot->stale,0,0,UI_W,UI_H);
 wlr_buffer_init(&slot->base,&slot_impl,UI_W,UI_H);
 if (slot->fd<0) goto bad;
 /* Reserve backing storage without changing exposed framebuffer geometry/offset. */
 struct drm_mode_create_dumb create={.width=UI_W,.height=UI_H+(prefix_bytes ? 1 : 0),.bpp=32};
 if (drmIoctl(slot->fd,DRM_IOCTL_MODE_CREATE_DUMB,&create)!=0) goto bad;
 slot->handle=create.handle; slot->pitch=create.pitch; slot->size=create.size;
 if (slot->pitch<UI_STRIDE || slot->size<(uint64_t)prefix_bytes+(uint64_t)slot->pitch*UI_H || slot->size>SIZE_MAX) goto bad;
 if (prefix_bytes && slot->pitch!=UI_STRIDE) goto bad;
 struct drm_mode_map_dumb map={.handle=slot->handle};
 if (drmIoctl(slot->fd,DRM_IOCTL_MODE_MAP_DUMB,&map)!=0) goto bad;
 slot->pixels=mmap(NULL,slot->size,PROT_READ|PROT_WRITE,MAP_SHARED,slot->fd,map.offset);
 if (slot->pixels==MAP_FAILED) goto bad;
 memset(slot->pixels,0,slot->size);
 if (drmPrimeHandleToFD(slot->fd,slot->handle,DRM_CLOEXEC|DRM_RDWR,&slot->dma_fd)!=0) goto bad;
 if(prefix_bytes)fprintf(stderr,UI_PREFIX "{\"event\":\"overlay_slot\",\"prefix_bytes\":%zu,\"pitch\":%u,\"allocation_bytes\":%" PRIu64 ",\"exposed_width\":%d,\"exposed_height\":%d,\"fb_offset\":0}\n",prefix_bytes,slot->pitch,slot->size,UI_W,UI_H);
 return slot;
 bad: wlr_buffer_drop(&slot->base); return NULL;
}
static void update_slot(struct cg_live_ui *ui) {
 if (!ui->ready || (ui->selected && ui->selected->generation==ui->generation)) return;
 struct ui_slot *slot=NULL;
 for (int i=0;i<3;i++) if (ui->slots[i]!=ui->selected && ui->slots[i]->base.n_locks==0) { slot=ui->slots[i]; break; }
 if (!slot) { ui->deferred++; return; }
 int count; pixman_box32_t *boxes=pixman_region32_rectangles(&slot->stale,&count);
 for (int i=0;i<count;i++) for (int y=boxes[i].y1;y<boxes[i].y2;y++) {
  size_t start=(size_t)boxes[i].x1*4, bytes=(size_t)(boxes[i].x2-boxes[i].x1)*4;
  memcpy(slot->pixels+slot->prefix_bytes+(size_t)y*slot->pitch+start,ui->canonical+(size_t)y*UI_STRIDE+start,bytes);
  ui->copied_pixels+=bytes/4;
 }
 pixman_region32_clear(&slot->stale); slot->generation=ui->generation; ui->selected=slot;
}
/* Excluded surfaces still need a bounded animation/frame clock even before
 * their first alpha frame or while native video is intentionally paused. */
static void request_ui_callback(struct cg_live_ui *ui) {
 if(!ui->callback_timer || ui->callback_timer_armed || !ui->surface ||
  wl_list_empty(&ui->surface->current.frame_callback_list))return;
 uint64_t elapsed=now_ns()-ui->last_callback_ns;
 int delay=elapsed>=17000000 ? 1 : (int)((17000000-elapsed+999999)/1000000);
 ui->callback_timer_armed=true;
 wl_event_source_timer_update(ui->callback_timer,delay);
}
static int on_ui_callback_timer(void *data) {
 struct cg_live_ui *ui=data;ui->callback_timer_armed=false;
 if(!ui->surface || !ui->surface->mapped || ui->error)return 0;
 if(wl_list_empty(&ui->surface->current.frame_callback_list))return 0;
 struct timespec when;clock_gettime(CLOCK_MONOTONIC,&when);
 wlr_surface_send_frame_done(ui->surface,&when);ui->callbacks++;
 ui->last_callback_ns=(uint64_t)when.tv_sec*1000000000u+when.tv_nsec;
 return 0;
}
static void on_ui_commit(struct wl_listener *listener,void *data) {
 struct cg_live_ui *ui=wl_container_of(listener,ui,commit);
 struct wlr_surface *surface=ui->surface;
 if(ui->error)return;
 ui->all_surface_commits++;
 if(ui->all_surface_commits<=4)fprintf(stderr,UI_PREFIX "{\"event\":\"UI_bootstrap_commit\",\"flags\":%u,\"has_buffer\":%s,\"pending_callbacks\":%d}\n",surface->current.committed,surface->current.buffer?"true":"false",wl_list_length(&surface->current.frame_callback_list));
 request_ui_callback(ui);
 if(!(surface->current.committed&WLR_SURFACE_STATE_BUFFER))return;
 /* Loading/empty-alpha buffers must also wake the first output frame. */
 if(ui->output && !ui->ready)wlr_output_schedule_frame(ui->output->wlr_output);
 uint64_t begin=now_ns(); ui->commits++; ui->last_commit_ns=begin;
 if (!surface->current.buffer) { set_error(ui,"UI_buffer_detached"); return; }
 const struct wlr_surface_state *state=&surface->current;
 if (state->width!=UI_W || state->height!=UI_H || state->buffer_width!=UI_W || state->buffer_height!=UI_H || state->scale!=1 || state->transform!=WL_OUTPUT_TRANSFORM_NORMAL ||
  (state->viewport.has_src && (state->viewport.src.x!=0 || state->viewport.src.y!=0 || state->viewport.src.width!=UI_W || state->viewport.src.height!=UI_H)) ||
  (state->viewport.has_dst && (state->viewport.dst_width!=UI_W || state->viewport.dst_height!=UI_H))) { set_error(ui,"UI_not_physical_1920x1080_normal_scale1"); return; }
 if (surface->buffer) { set_error(ui,"UI_unexpected_renderer_texture_upload"); return; }
 struct wlr_shm_attributes shm;
 if (!wlr_buffer_get_shm(surface->current.buffer,&shm) || shm.format!=DRM_FORMAT_ARGB8888 || shm.width!=UI_W || shm.height!=UI_H || shm.stride<UI_STRIDE) { set_error(ui,"UI_not_native_premultiplied_ARGB8888_SHM"); return; }
 void *pixels=NULL; uint32_t format=0; size_t stride=0;
 if (!wlr_buffer_begin_data_ptr_access(surface->current.buffer,WLR_BUFFER_DATA_PTR_ACCESS_READ,&pixels,&format,&stride)) { set_error(ui,"UI_SHM_read_access_failed"); return; }
 if (format!=DRM_FORMAT_ARGB8888 || stride<UI_STRIDE || stride>(SIZE_MAX/UI_H)) { wlr_buffer_end_data_ptr_access(surface->current.buffer); set_error(ui,"UI_SHM_read_format_invalid"); return; }
 /* Validate before touching either cache or any scanout slot. Reloads can
  * briefly paint a loading page against the edge: retain the approved frame
  * for a bounded interval instead of terminating the native compositor. */
 bool was_recovering=ui->frame_guard.deadline_ns!=0;
 enum ui_frame_result candidate=ui_frame_guard_check(&ui->frame_guard,pixels,stride,UI_W,UI_H,begin,ui->ready);
 if(candidate!=UI_FRAME_ACCEPT){
  wlr_buffer_end_data_ptr_access(surface->current.buffer);
  if(candidate==UI_FRAME_EXPIRED)set_error(ui,"UI_reload_did_not_restore_valid_alpha");
  else if(!was_recovering && ui->frame_guard.deadline_ns)fprintf(stderr,UI_PREFIX "{\"event\":\"reload_frame_held\",\"grace_ms\":5000}\n");
  return;
 }
 bool recovered=ui->frame_guard.deadline_ns!=0;
 pixman_region32_t damage; pixman_region32_init(&damage);
 /* A replacement's advertised damage refers to a rejected frame. Compare
  * the complete replacement against our retained cache exactly once. */
 if (!ui->ready || recovered) pixman_region32_union_rect(&damage,&damage,0,0,UI_W,UI_H);
 else pixman_region32_intersect_rect(&damage,&surface->buffer_damage,0,0,UI_W,UI_H);
 int row_min[UI_H],row_max[UI_H];
 for(int y=0;y<UI_H;y++){row_min[y]=UI_W;row_max[y]=0;}
 struct ui_diff_stats diff={0};
 int count;pixman_box32_t *boxes=pixman_region32_rectangles(&damage,&count);
 for(int i=0;i<count;i++)ui_diff_rect(pixels,stride,ui->previous_premultiplied,ui->canonical,UI_STRIDE,
  boxes[i].x1,boxes[i].y1,boxes[i].x2,boxes[i].y2,!ui->ready,ui->unpremultiply,row_min,row_max,&diff);
 ui->considered_pixels+=diff.considered;ui->equal_pixels+=diff.equal;ui->converted_pixels+=diff.converted;
 ui->first_alpha_zero+=diff.alpha_zero;ui->first_alpha_fractional+=diff.alpha_fractional;ui->first_alpha_opaque+=diff.alpha_opaque;
 /* Replace over-broad GTK damage with actual changed spans. Adjacent rows
  * sharing a span merge, avoiding a pixman operation for every small tile. */
 pixman_region32_clear(&damage);
 for(int y=0;y<UI_H;){
  if(row_min[y]>=row_max[y]){y++;continue;}
  int end=y+1;while(end<UI_H && row_min[end]==row_min[y] && row_max[end]==row_max[y])end++;
  pixman_region32_union_rect(&damage,&damage,row_min[y],y,row_max[y]-row_min[y],end-y);y=end;
 }
 wlr_buffer_end_data_ptr_access(surface->current.buffer);
 for (int i=0;i<3;i++) pixman_region32_union(&ui->slots[i]->stale,&ui->slots[i]->stale,&damage);
 bool changed=pixman_region32_not_empty(&damage); pixman_region32_fini(&damage);
 if (!ui->ready) {
  /* White/opaque loading frames are allowed before the approved alpha page arrives. */
  bool alpha=ui->first_alpha_zero>UI_W*UI_H/100 && ui->first_alpha_fractional>UI_W*UI_H/10 && ui->first_alpha_opaque>100;
  if (!alpha) { ui->first_alpha_zero=ui->first_alpha_fractional=ui->first_alpha_opaque=0; return; }
  ui->ready=true;
  fprintf(stderr,UI_PREFIX "{\"event\":\"alpha_UI_ready\",\"width\":1920,\"height\":1080,\"input\":\"ARGB8888_SHM_premultiplied\",\"output\":\"AR24_straight\",\"renderer_texture\":false,\"transparent\":%" PRIu64 ",\"fractional\":%" PRIu64 ",\"opaque\":%" PRIu64 "}\n",ui->first_alpha_zero,ui->first_alpha_fractional,ui->first_alpha_opaque);
 }
 for(int x=0;x<UI_W;x++)if(ui->canonical[(size_t)x*4+3]!=0){set_error(ui,"UI_first_physical_row_not_transparent");return;}
 if(recovered){ui->frame_guard.deadline_ns=0;fprintf(stderr,UI_PREFIX "{\"event\":\"reload_frame_restored\"}\n");}
 if (changed) { ui->generation++; update_slot(ui); if (ui->output) wlr_output_schedule_frame(ui->output->wlr_output); }
 uint64_t elapsed=now_ns()-begin; ui->work_ns+=elapsed; if(elapsed>ui->work_max_ns)ui->work_max_ns=elapsed;
}
bool cg_live_ui_init(struct cg_server *server,struct wlr_compositor *normal) {
 const char *enabled=getenv("MIRROR_LIVE_DASHBOARD"); if (!enabled || strcmp(enabled,"1")) return false;
 size_t overlay_prefix_bytes=0;
 const char *prefix=getenv("MIRROR_LIVE_MXSFB_OVERLAY_PREFIX_BYTES");
 if(prefix && strcmp(prefix,"0")!=0) {
  if(strcmp(prefix,"64")!=0) {
   fprintf(stderr,UI_PREFIX "{\"event\":\"failure\",\"reason\":\"invalid_mxsfb_overlay_prefix_bytes\"}\n");
   return false;
  }
  overlay_prefix_bytes=64;
 }
 struct cg_live_ui *ui=calloc(1,sizeof(*ui)); if(!ui)return false;
 ui->overlay_prefix_bytes=overlay_prefix_bytes;
 ui->server=server; ui->normal_compositor=normal; ui->video_active=true; server->live_ui=ui;
 const char *run=getenv("MIRROR_LIVE_RUN_DIR"); if(!run || run[0]!='/'){set_error(ui,"missing_private_run_directory");return false;}
 ui->run_dir=strdup(run);ui->canonical=calloc(1,UI_BYTES);ui->previous_premultiplied=calloc(1,UI_BYTES);if(!ui->run_dir||!ui->canonical||!ui->previous_premultiplied)return false;
 for(int a=0;a<256;a++)for(int c=0;c<256;c++){unsigned value=a ? ((unsigned)c*255+a/2)/a : 0;ui->unpremultiply[a][c]=value>255?255:value;}
 ui->ui_compositor=wlr_compositor_create(server->wl_display,6,NULL);if(!ui->ui_compositor)return false;
 ui->callback_timer=wl_event_loop_add_timer(wl_display_get_event_loop(server->wl_display),on_ui_callback_timer,ui);
 if(!ui->callback_timer)return false;
 wl_display_set_global_filter(server->wl_display,filter_global,ui);
 if(wl_display_add_socket(server->wl_display,UI_SOCKET)!=0)return false;
 fprintf(stderr,UI_PREFIX "{\"event\":\"separate_UI_socket\",\"socket\":\"%s\",\"app_id\":\"%s\",\"renderer\":null,\"dmabuf_hidden\":true}\n",UI_SOCKET,UI_APP_ID);
 return true;
}
bool cg_live_ui_is_view(struct cg_view *view) {
 if(!view->server->live_ui || view->type!=CAGE_XDG_SHELL_VIEW)return false;
 struct cg_xdg_shell_view *xdg=(struct cg_xdg_shell_view *)view;
 return xdg->xdg_toplevel->base->surface->compositor==view->server->live_ui->ui_compositor;
}
void cg_live_ui_map(struct cg_view *view,struct wlr_surface *surface) {
 struct cg_live_ui *ui=view->server->live_ui;
 if(!ui || !cg_live_ui_is_view(view))return;
 struct cg_xdg_shell_view *xdg=(struct cg_xdg_shell_view *)view;
 if(ui->surface || !xdg->xdg_toplevel->app_id || strcmp(xdg->xdg_toplevel->app_id,UI_APP_ID) || xdg->xdg_toplevel->parent){set_error(ui,"UI_requires_one_owned_primary_app_id");return;}
 ui->surface=surface;ui->commit.notify=on_ui_commit;wl_signal_add(&surface->events.commit,&ui->commit);
 if(ui->output){wlr_surface_send_enter(surface,ui->output->wlr_output);wlr_output_schedule_frame(ui->output->wlr_output);}
 request_ui_callback(ui);
 fprintf(stderr,UI_PREFIX "{\"event\":\"UI_mapped\",\"output_enter\":%s,\"scene_excluded\":true}\n",ui->output?"true":"false");
}
void cg_live_ui_unmap(struct cg_view *view) {
 struct cg_live_ui *ui=view->server->live_ui;if(!ui||ui->surface!=view->wlr_surface)return;
 wl_list_remove(&ui->commit.link);wl_list_init(&ui->commit.link);ui->surface=NULL;
 if(!view->server->terminated)set_error(ui,"live_UI_unmapped");
}
bool cg_live_ui_attach_output(struct cg_output *output) {
 struct cg_live_ui *ui=output->server->live_ui;if(!ui||ui->output)return false;
 ui->output=output;int fd=wlr_backend_get_drm_fd(output->wlr_output->backend);
 for(int i=0;i<3;i++){ui->slots[i]=create_slot(fd,ui->overlay_prefix_bytes);if(!ui->slots[i]){set_error(ui,"triple_AR24_allocation_failed");return false;}}
 return true;
}
struct wlr_buffer *cg_live_ui_buffer(struct cg_server *server){struct cg_live_ui *ui=server->live_ui;if(!ui||!ui->ready)return NULL;update_slot(ui);return ui->selected?&ui->selected->base:NULL;}
uint64_t cg_live_ui_generation(struct cg_server *server){struct cg_live_ui *ui=server->live_ui;return ui&&ui->selected?ui->selected->generation:0;}
static bool read_flag(struct cg_live_ui *ui,const char *name) {
 char path[4096];int length=snprintf(path,sizeof(path),"%s/%s",ui->run_dir,name);
 if(length<0||(size_t)length>=sizeof(path))return true;
 int fd=open(path,O_RDONLY|O_CLOEXEC|O_NOFOLLOW);if(fd<0)return true;
 struct stat st;char value[3]={0};ssize_t n=-1;
 if(fstat(fd,&st)==0 && S_ISREG(st.st_mode) && st.st_uid==geteuid() && st.st_size==2) n=read(fd,value,3);
 close(fd);return !(n==2 && value[0]=='0' && value[1]=='\n');
}
const char *cg_live_ui_error(struct cg_server *server){
 struct cg_live_ui *ui=server->live_ui;if(!ui)return "live_UI_state_missing";
 uint64_t stamp=now_ns();double now=stamp/1e9;
 if(ui->frame_guard.deadline_ns && stamp>=ui->frame_guard.deadline_ns)set_error(ui,"UI_reload_did_not_restore_valid_alpha");
 if(now>=ui->next_health_check){
  ui->next_health_check=now+1;
  bool awake=read_flag(ui,"ui-awake");
  if(awake && !ui->awake)ui->awake_since_ns=stamp;
  ui->awake=awake;
  uint64_t since=ui->last_commit_ns>ui->awake_since_ns?ui->last_commit_ns:ui->awake_since_ns;
  if(ui->ready && awake && stamp-since>15000000000ull)set_error(ui,"awake_UI_stopped_committing_for_15s");
 }
 return ui->error;
}
void cg_live_ui_frame_done(struct cg_output *output,const struct timespec *when){struct cg_live_ui *ui=output->server->live_ui;if(ui)request_ui_callback(ui);}
void cg_live_ui_report(struct cg_server *server){struct cg_live_ui *ui=server->live_ui;if(!ui)return;fprintf(stderr,UI_PREFIX "{\"event\":\"progress\",\"generation\":%" PRIu64 ",\"commits\":%" PRIu64 ",\"considered_pixels\":%" PRIu64 ",\"equal_pixels\":%" PRIu64 ",\"converted_pixels\":%" PRIu64 ",\"copied_pixels\":%" PRIu64 ",\"frame_callbacks\":%" PRIu64 ",\"deferred\":%" PRIu64 ",\"work_total_ms\":%.3f,\"work_max_ms\":%.3f}\n",ui->generation,ui->commits,ui->considered_pixels,ui->equal_pixels,ui->converted_pixels,ui->copied_pixels,ui->callbacks,ui->deferred,ui->work_ns/1e6,ui->work_max_ns/1e6);}
bool cg_live_ui_video_active(struct cg_server *server){
 struct cg_live_ui *ui=server->live_ui;if(!ui)return true;double now=now_ns()/1e9;if(now<ui->next_video_state_check)return ui->video_active;ui->next_video_state_check=now+1;
 ui->video_active=read_flag(ui,"video-active");return ui->video_active;
}
void cg_live_ui_finish(struct cg_server *server){struct cg_live_ui *ui=server->live_ui;if(!ui)return;for(int i=0;i<3;i++)if(ui->slots[i])wlr_buffer_drop(&ui->slots[i]->base);free(ui->canonical);free(ui->previous_premultiplied);free(ui->run_dir);free(ui);server->live_ui=NULL;}
