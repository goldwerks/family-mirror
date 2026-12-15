/*
 * Private FamilyMirror experiment for Cage 0.2.0 / wlroots 0.18.2.
 * Live native-resolution AR24 slots are offered as a hardware output layer.
 * UI damage is CPU-converted; no UI scene texture or GPU fallback is used.
 * The regular Cage scene continues to render/rotate the native video client.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <limits.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include <drm.h>
#include <drm_fourcc.h>
#include <drm_mode.h>
#include <xf86drm.h>
#include <xf86drmMode.h>
#include <wayland-server-core.h>
#include <wlr/backend.h>
#include <wlr/interfaces/wlr_buffer.h>
#include <wlr/render/dmabuf.h>
#include <wlr/types/wlr_buffer.h>
#include <wlr/types/wlr_compositor.h>
#include <wlr/types/wlr_output.h>
#include <wlr/types/wlr_output_layer.h>
#include <wlr/types/wlr_scene.h>
#include <wlr/types/wlr_subcompositor.h>
#include <wlr/types/wlr_xdg_shell.h>
#include <wlr/util/log.h>
#include "cached-overlay.h"
#include "live-ui.h"
#include "output.h"
#include "server.h"

#define WIDTH 1920
#define HEIGHT 1080
#define ROW_BYTES (WIDTH * 4)
#define RAW_BYTES ((off_t)ROW_BYTES * HEIGHT)
#define PRIMARY_ID 33
#define OVERLAY_ID 35
#define CRTC_ID 37
#define PREFIX "MIRROR_LIVE_DASHBOARD_V1 "

struct input_sample {
	uint64_t generation, observed_ns;
	uint32_t surface_seq, format;
	int width, height, n_planes;
	uint64_t modifier, device[4], inode[4];
	uint32_t stride[4], offset[4];
};

struct cg_cached_overlay {
	struct cg_output *output;
	struct wlr_buffer *buffer;
	struct wlr_output_layer *layer;
	struct wl_listener present;
	struct wl_listener surface_commit, surface_destroy;
	struct wlr_surface *native_surface;
	struct wl_listener area_commit, area_destroy;
	struct wlr_surface *area_surface;
	struct wl_event_source *timer;
	int drm_fd, seconds;
	bool overlay, started, ended, first_test, kms_verified;
	bool samples_dumped;
	bool premultiplied;
	bool waylandsink;
	bool fullres_background;
	uint64_t area_commits;
	struct input_sample input_samples[32];
	size_t input_sample_count;
	double created_at, started_at, last_report, last_kms, last_present;
	double interval_sum, interval_min, interval_max;
	uint64_t frames, idle_frames, commits, accepted, presents, rejected_presents;
	uint64_t intervals, interval_bins[6], report_presents, warm_presents;
	double warm_first, warm_last;
	uint32_t first_commit, last_commit, cache_fb;
	uint64_t native_generation, last_presented_generation, native_presented, duplicate_presented, skipped_generations;
	uint64_t native_warm_presented;
	double native_warm_first, native_warm_last;
	double last_native_present_monotonic;
	double last_probe_log;
	struct { uint32_t commit_seq; uint64_t generation; bool valid; } pending[1024];
	struct { uint32_t commit_seq, flags; uint64_t generation; struct timespec when; } samples[4096];
	size_t sample_count;
	uint64_t committed_native_generation, committed_ui_generation, ui_only_commits;
	bool was_video_active;
};

static bool experiment_failed;

static double
monotonic_seconds(void)
{
	struct timespec now;
	clock_gettime(CLOCK_MONOTONIC, &now);
	return now.tv_sec + now.tv_nsec / 1000000000.0;
}

static void
fail(struct cg_cached_overlay *test, const char *reason)
{
	if (test->ended) return;
	test->ended = true;
	experiment_failed = true;
	fprintf(stderr, PREFIX "{\"event\":\"failure\",\"reason\":\"%s\",\"errno\":%d}\n", reason, errno);
	server_terminate(test->output->server);
}

bool
cg_cached_overlay_failed(void)
{
	return experiment_failed;
}

static bool
geometry_matches(struct cg_cached_overlay *test)
{
	struct wlr_output *out = test->output->wlr_output;
	return out->enabled && out->width == WIDTH && out->height == HEIGHT &&
		out->transform == WL_OUTPUT_TRANSFORM_90 && out->scale == 1.0f &&
		out->refresh >= 59000 && out->refresh <= 61000;
}

static bool
input_attributes(struct wlr_surface *surface, struct wlr_dmabuf_attributes *attrs)
{
	return surface && surface->buffer && wlr_buffer_get_dmabuf(&surface->buffer->base, attrs);
}

/* BEGIN tested NV12 geometry contract: dimensions refer to decoder storage. */
static bool
fullres_background_style(const char *style)
{
    return style && (strcmp(style, "ocean") == 0 || strcmp(style, "cyberpunk-retro") == 0 ||
        strcmp(style, "digital-rise") == 0 || strcmp(style, "deep-sea") == 0 ||
        strcmp(style, "aquarium") == 0 || strcmp(style, "aquarium-static") == 0);
}

static bool
nv12_video_geometry(bool allow_fullres, int storage_width, int storage_height,
    int *visible_width, int *visible_height)
{
    int width, height;
    if ((storage_width == 540 || storage_width == 544) && storage_height == 960) {
        width = 540; height = 960;
    } else if (allow_fullres && (storage_width == 1080 || storage_width == 1088) && storage_height == 1920) {
        width = 1080; height = 1920;
    } else return false;
    if (visible_width) *visible_width = width;
    if (visible_height) *visible_height = height;
    return true;
}

static bool
nv12_viewport_matches(bool allow_fullres, int storage_width, int storage_height,
    bool has_src, bool has_dst, double src_x, double src_y, double src_width,
    double src_height, int dst_width, int dst_height)
{
    int visible_width, visible_height;
    return nv12_video_geometry(allow_fullres, storage_width, storage_height,
               &visible_width, &visible_height) &&
        has_src && has_dst && src_x == 0 && src_y == 0 &&
        src_width == visible_width && src_height == visible_height &&
        dst_width == 1080 && dst_height == 1920;
}
/* END tested NV12 geometry contract. */

static bool
valid_video_buffer(struct cg_cached_overlay *test, struct wlr_surface *surface,
	struct wlr_dmabuf_attributes *attrs)
{
	if (!input_attributes(surface, attrs)) return false;
	if (test->waylandsink) {
		return attrs->format == DRM_FORMAT_NV12 && attrs->modifier == DRM_FORMAT_MOD_LINEAR &&
			/* Keep half-size assets valid; full-size storage requires an allowlisted video style. */
			nv12_video_geometry(test->fullres_background, attrs->width, attrs->height, NULL, NULL) &&
			attrs->n_planes == 2 && attrs->stride[0] >= (uint32_t)attrs->width && attrs->stride[1] >= (uint32_t)attrs->width &&
			attrs->fd[0] >= 0 && attrs->fd[1] >= 0;
	}
	bool rgb = attrs->format == DRM_FORMAT_ARGB8888 || attrs->format == DRM_FORMAT_XRGB8888 ||
		attrs->format == DRM_FORMAT_ABGR8888 || attrs->format == DRM_FORMAT_XBGR8888;
	return rgb && attrs->width == 1080 && attrs->height == 1920 && attrs->n_planes == 1 && attrs->fd[0] >= 0;
}

static bool
record_input(struct cg_cached_overlay *test)
{
	struct wlr_dmabuf_attributes attrs;
	if (!valid_video_buffer(test, test->native_surface, &attrs)) {
		fail(test, "selected_video_buffer_lost_expected_DMA_BUF_format"); return false;
	}
	struct input_sample *record = &test->input_samples[test->input_sample_count % 32];
	*record = (struct input_sample){
		.generation = test->native_generation, .surface_seq = test->native_surface->current.seq,
		.observed_ns = (uint64_t)(monotonic_seconds() * 1000000000.0),
		.format = attrs.format, .width = attrs.width, .height = attrs.height,
		.n_planes = attrs.n_planes, .modifier = attrs.modifier,
	};
	for (int i = 0; i < attrs.n_planes; i++) {
		struct stat st;
		if (fstat(attrs.fd[i], &st) != 0) { fail(test, "input_DMA_BUF_identity_unavailable"); return false; }
		record->device[i] = (uint64_t)st.st_dev;
		record->inode[i] = (uint64_t)st.st_ino;
		record->stride[i] = attrs.stride[i];
		record->offset[i] = attrs.offset[i];
	}
	test->input_sample_count++;
	return true;
}

static void
on_surface_commit(struct wl_listener *listener, void *data)
{
	struct cg_cached_overlay *test = wl_container_of(listener, test, surface_commit);
	if (test->ended) return;
	struct wlr_surface *surface = test->native_surface;
	/* Only the selected VIDEO attachment advances cadence; area commits do not. */
	if ((surface->current.committed & WLR_SURFACE_STATE_BUFFER) && surface->buffer &&
	    pixman_region32_not_empty(&surface->buffer_damage)) {
		test->native_generation++;
		record_input(test);
	}
}

static void
on_surface_destroy(struct wl_listener *listener, void *data)
{
	struct cg_cached_overlay *test = wl_container_of(listener, test, surface_destroy);
	wl_list_remove(&test->surface_commit.link);
	wl_list_remove(&test->surface_destroy.link);
	wl_list_init(&test->surface_commit.link);
	wl_list_init(&test->surface_destroy.link);
	test->native_surface = NULL;
	if (!test->ended) fail(test, "selected_video_surface_disappeared");
}

static void
on_area_commit(struct wl_listener *listener, void *data)
{
	struct cg_cached_overlay *test = wl_container_of(listener, test, area_commit);
	if (!test->ended) test->area_commits++;
}

static void
on_area_destroy(struct wl_listener *listener, void *data)
{
	struct cg_cached_overlay *test = wl_container_of(listener, test, area_destroy);
	wl_list_remove(&test->area_commit.link);
	wl_list_remove(&test->area_destroy.link);
	wl_list_init(&test->area_commit.link);
	wl_list_init(&test->area_destroy.link);
	test->area_surface = NULL;
	if (!test->ended) fail(test, "waylandsink_area_surface_disappeared");
}

struct probe_entry { struct wlr_surface *surface; struct wlr_scene_buffer *scene; int x, y; };
struct surface_probe { int count; struct probe_entry entries[8]; };

static void
find_native_surface(struct wlr_scene_buffer *buffer, int x, int y, void *data)
{
	struct surface_probe *probe = data;
	struct wlr_scene_surface *surface = wlr_scene_surface_try_from_buffer(buffer);
	if (probe->count < 8) probe->entries[probe->count] = (struct probe_entry){
		.surface = surface ? surface->surface : NULL, .scene = buffer, .x = x, .y = y,
	};
	probe->count++;
}

struct tree_probe { struct wlr_surface *area, *video; int count; bool unexpected; };

static void
check_tree_surface(struct wlr_surface *surface, int x, int y, void *data)
{
	struct tree_probe *tree = data;
	tree->count++;
	if ((surface != tree->area && surface != tree->video) || x != 0 || y != 0) tree->unexpected = true;
}

static bool
full_surface(struct wlr_surface *surface)
{
	return surface && surface->mapped && surface->buffer && surface->current.width == 1080 &&
		surface->current.height == 1920 && surface->current.scale == 1 &&
		surface->current.transform == WL_OUTPUT_TRANSFORM_NORMAL;
}

static bool
full_scene_entry(const struct probe_entry *entry)
{
	return full_surface(entry->surface) && entry->x == 0 && entry->y == 0 &&
		entry->scene->opacity == 1.0f && entry->scene->dst_width == 1080 && entry->scene->dst_height == 1920;
}

static const char *
select_video_surface(struct cg_cached_overlay *test, struct surface_probe *probe,
	struct wlr_surface **video_out, struct wlr_surface **area_out)
{
	if (probe->count < 1 || probe->count > 2) return "unexpected_visible_buffer_count";
	struct probe_entry *video = NULL;
	struct wlr_dmabuf_attributes video_attrs = {0};
	for (int i = 0; i < probe->count; i++) {
		struct wlr_dmabuf_attributes attrs;
		if (valid_video_buffer(test, probe->entries[i].surface, &attrs)) {
			if (video) return "multiple_video_DMA_BUF_candidates";
			video = &probe->entries[i];
			video_attrs = attrs;
		}
	}
	if (!video) return "expected_video_DMA_BUF_not_visible";
	if (!full_scene_entry(video)) return "video_does_not_cover_native_portrait_viewport";
	struct wlr_surface *surface = video->surface;
	struct wlr_surface *root = wlr_surface_get_root_surface(surface);
	struct wlr_xdg_surface *xdg = wlr_xdg_surface_try_from_wlr_surface(root);
	if (!xdg || xdg->role != WLR_XDG_SURFACE_ROLE_TOPLEVEL || xdg->toplevel->parent)
		return "video_root_is_not_one_primary_xdg_toplevel";
	if (!test->waylandsink) {
		if (probe->count != 1 || root != surface) return "GL_control_has_unexpected_subsurface";
		*video_out = surface; *area_out = NULL; return NULL;
	}
	struct wlr_subsurface *subsurface = wlr_subsurface_try_from_wlr_surface(surface);
	if (!subsurface || subsurface->parent != root || root == surface ||
	    subsurface->current.x != 0 || subsurface->current.y != 0)
		return "video_is_not_area_direct_child_at_origin";
	if (!full_surface(root) || root->current.buffer_width != 1 || root->current.buffer_height != 1 ||
	    !root->current.viewport.has_dst || root->current.viewport.dst_width != 1080 ||
	    root->current.viewport.dst_height != 1920) return "area_is_not_scaled_1x1_fullscreen_background";
	if (!nv12_viewport_matches(test->fullres_background, video_attrs.width, video_attrs.height,
	    surface->current.viewport.has_src, surface->current.viewport.has_dst,
	    surface->current.viewport.src.x, surface->current.viewport.src.y,
	    surface->current.viewport.src.width, surface->current.viewport.src.height,
	    surface->current.viewport.dst_width, surface->current.viewport.dst_height))
		return "video_viewport_does_not_select_expected_visible_size_inside_storage";
	struct tree_probe tree = {.area = root, .video = surface};
	wlr_surface_for_each_surface(root, check_tree_surface, &tree);
	if (tree.count != 2 || tree.unexpected) return "area_tree_has_unexpected_surfaces_or_positions";
	for (int i = 0; i < probe->count; i++) {
		if (probe->entries[i].surface != surface && probe->entries[i].surface != root)
			return "visible_surface_outside_area_video_tree";
		if (!full_scene_entry(&probe->entries[i])) return "area_or_video_scene_rectangle_mismatch";
	}
	pixman_box32_t full = {0, 0, 1080, 1920};
	if (pixman_region32_contains_rectangle(&surface->opaque_region, &full) != PIXMAN_REGION_IN ||
	    pixman_region32_contains_rectangle(&root->opaque_region, &full) != PIXMAN_REGION_IN)
		return "video_or_background_not_opaque_beneath_UI_overlay";
	*video_out = surface; *area_out = root; return NULL;
}

static void
report_surface_probe(struct cg_cached_overlay *test, const struct surface_probe *probe, const char *reason)
{
	test->last_probe_log = monotonic_seconds();
	fprintf(stderr, PREFIX "{\"event\":\"surface_probe\",\"started\":%s,\"reason\":\"%s\",\"count\":%d,\"entries\":[",
		test->started ? "true" : "false", reason, probe->count);
	for (int i = 0; i < probe->count && i < 8; i++) {
		const struct probe_entry *entry = &probe->entries[i];
		struct wlr_surface *surface = entry->surface;
		struct wlr_dmabuf_attributes attrs = {0};
		bool dmabuf = input_attributes(surface, &attrs);
		fprintf(stderr, "%s{\"x\":%d,\"y\":%d,\"width\":%d,\"height\":%d,\"buffer_width\":%d,\"buffer_height\":%d,\"dmabuf\":%s,\"fourcc_hex\":%u,\"planes\":%d,\"viewport_has_src\":%s,\"viewport_src\":[%.3f,%.3f,%.3f,%.3f],\"viewport_has_dst\":%s,\"viewport_dst\":[%d,%d]}",
			i ? "," : "", entry->x, entry->y, surface ? surface->current.width : 0,
			surface ? surface->current.height : 0, surface ? surface->current.buffer_width : 0,
			surface ? surface->current.buffer_height : 0, dmabuf ? "true" : "false", attrs.format, attrs.n_planes,
			surface && surface->current.viewport.has_src ? "true" : "false",
			surface ? surface->current.viewport.src.x : 0.0, surface ? surface->current.viewport.src.y : 0.0,
			surface ? surface->current.viewport.src.width : 0.0, surface ? surface->current.viewport.src.height : 0.0,
			surface && surface->current.viewport.has_dst ? "true" : "false",
			surface ? surface->current.viewport.dst_width : 0, surface ? surface->current.viewport.dst_height : 0);
	}
	fprintf(stderr, "]}\n");
}

static bool
check_native_surface(struct cg_cached_overlay *test)
{
	struct surface_probe probe = {0};
	wlr_scene_output_for_each_buffer(test->output->scene_output, find_native_surface, &probe);
	struct wlr_surface *video = NULL, *area = NULL;
	const char *reason = select_video_surface(test, &probe, &video, &area);
	if (reason) {
		if (test->started || !test->last_probe_log || monotonic_seconds() - test->last_probe_log >= 1)
			report_surface_probe(test, &probe, reason);
		if (test->started) fail(test, reason);
		return false;
	}
	if (test->native_surface && (test->native_surface != video || test->area_surface != area)) {
		fail(test, "selected_video_or_area_surface_changed"); return false;
	}
	if (!test->native_surface) {
		test->native_surface = video;
		test->area_surface = area;
		test->native_generation = 1;
		test->surface_commit.notify = on_surface_commit;
		test->surface_destroy.notify = on_surface_destroy;
		wl_signal_add(&video->events.commit, &test->surface_commit);
		wl_signal_add(&video->events.destroy, &test->surface_destroy);
		if (area) {
			test->area_commit.notify = on_area_commit;
			test->area_destroy.notify = on_area_destroy;
			wl_signal_add(&area->events.commit, &test->area_commit);
			wl_signal_add(&area->events.destroy, &test->area_destroy);
		}
		if (!record_input(test)) return false;
		fprintf(stderr, PREFIX "{\"event\":\"native_surface\",\"sink\":\"%s\",\"width\":1080,\"height\":1920,\"buffer_width\":%d,\"buffer_height\":%d,\"buffer_transform\":%u,\"buffer_scale\":%d,\"area_background_1x1\":%s,\"selected_video_DMA_BUF\":true,\"viewport_has_src\":%s,\"viewport_src\":[%.3f,%.3f,%.3f,%.3f],\"viewport_has_dst\":%s,\"viewport_dst\":[%d,%d]}\n",
			test->waylandsink ? "waylandsink" : "glimagesink", video->current.buffer_width,
			video->current.buffer_height, (unsigned)video->current.transform, video->current.scale,
			area ? "true" : "false", video->current.viewport.has_src ? "true" : "false",
			video->current.viewport.src.x, video->current.viewport.src.y,
			video->current.viewport.src.width, video->current.viewport.src.height,
			video->current.viewport.has_dst ? "true" : "false",
			video->current.viewport.dst_width, video->current.viewport.dst_height);
	}
	return true;
}

/* GETFB2 creates new GEM handles, even if this file already owns the same object.
 * Close each distinct returned handle, not the buffer's original CREATE_DUMB handle. */
static void
free_fb2(int fd, drmModeFB2 *fb)
{
	for (int i = 0; i < 4; i++) {
		if (!fb->handles[i]) continue;
		bool duplicate = false;
		for (int j = 0; j < i; j++) if (fb->handles[j] == fb->handles[i]) duplicate = true;
		if (!duplicate) drmCloseBufferHandle(fd, fb->handles[i]);
	}
	drmModeFreeFB2(fb);
}

static bool
verify_plane(struct cg_cached_overlay *test, uint32_t plane_id, bool expected_overlay)
{
	drmModePlane *plane = drmModeGetPlane(test->drm_fd, plane_id);
	if (!plane) return false;
	uint32_t fb_id = plane->fb_id, crtc = plane->crtc_id;
	drmModeFreePlane(plane);
	if (!expected_overlay && plane_id == OVERLAY_ID) {
		/* The matched control must not inherit an old overlay. */
		fprintf(stderr, PREFIX "{\"event\":\"plane_disabled\",\"plane_id\":%u,\"crtc_id\":%u,\"fb_id\":%u,\"verified\":%s}\n",
			plane_id, crtc, fb_id, fb_id == 0 && crtc == 0 ? "true" : "false");
		return fb_id == 0 && crtc == 0;
	}
	if (crtc != CRTC_ID || !fb_id) return false;
	drmModeFB2 *fb = drmModeGetFB2(test->drm_fd, fb_id);
	if (!fb) return false;
	uint32_t expected_format = expected_overlay ? DRM_FORMAT_ARGB8888 : DRM_FORMAT_XRGB8888;
	bool ok = fb->width == WIDTH && fb->height == HEIGHT && fb->pixel_format == expected_format &&
		fb->modifier == DRM_FORMAT_MOD_LINEAR && fb->offsets[0] == 0;
	if (expected_overlay) {
		struct wlr_dmabuf_attributes attrs;
		ok = ok && test->buffer && wlr_buffer_get_dmabuf(test->buffer, &attrs) && fb->pitches[0] == attrs.stride[0];
		if (ok) test->cache_fb = fb_id;
	}
	fprintf(stderr, PREFIX "{\"event\":\"plane\",\"plane_id\":%u,\"crtc_id\":%u,\"fb_id\":%u,"
		"\"width\":%u,\"height\":%u,\"fourcc_hex\":%u,\"modifier\":%" PRIu64
		",\"pitch\":%u,\"verified\":%s}\n", plane_id, crtc, fb_id,
		fb->width, fb->height, fb->pixel_format, fb->modifier, fb->pitches[0], ok ? "true" : "false");
	free_fb2(test->drm_fd, fb);
	return ok;
}

static bool
verify_kms(struct cg_cached_overlay *test)
{
	if (!verify_plane(test, PRIMARY_ID, false) || !verify_plane(test, OVERLAY_ID, test->overlay)) {
		fail(test, "actual_KMS_plane_or_framebuffer_mismatch");
		return false;
	}
	test->kms_verified = true;
	test->last_kms = monotonic_seconds();
	return true;
}

static void
report(struct cg_cached_overlay *test, const char *event)
{
	double now = monotonic_seconds();
	double since_report = now - test->last_report;
	double steady_rate = test->warm_presents > 1 && test->warm_last > test->warm_first ?
		(test->warm_presents - 1) / (test->warm_last - test->warm_first) : 0.0;
	double native_rate = test->native_warm_presented > 1 && test->native_warm_last > test->native_warm_first ?
		(test->native_warm_presented - 1) / (test->native_warm_last - test->native_warm_first) : 0.0;
	fprintf(stderr, PREFIX "{\"event\":\"%s\",\"mode\":\"%s\",\"elapsed_s\":%.6f,"
		"\"frame_callbacks\":%" PRIu64 ",\"idle_callbacks\":%" PRIu64 ",\"commits\":%" PRIu64
		",\"accepted_commits\":%" PRIu64 ",\"presented\":%" PRIu64 ",\"not_presented\":%" PRIu64
		",\"interval_count\":%" PRIu64 ",\"interval_mean_ms\":%.4f,\"interval_min_ms\":%.4f,\"interval_max_ms\":%.4f,"
		"\"interval_bins_ms_le_20_30_45_60_90_over90\":[%" PRIu64 ",%" PRIu64 ",%" PRIu64 ",%" PRIu64 ",%" PRIu64 ",%" PRIu64 "],"
		"\"window_s\":%.6f,\"window_presented\":%" PRIu64 ",\"window_presentations_per_s\":%.4f,"
		"\"post_5s_presented\":%" PRIu64 ",\"post_5s_presentations_per_s\":%.4f,\"kms_verified\":%s,"
		"\"native_buffer_generations\":%" PRIu64 ",\"advancing_buffer_presented\":%" PRIu64
		",\"duplicate_buffer_presented\":%" PRIu64 ",\"skipped_buffer_generations\":%" PRIu64
		",\"post_5s_advancing_buffer_presented\":%" PRIu64 ",\"post_5s_advancing_buffers_per_s\":%.4f,\"ui_only_commits\":%" PRIu64 ",\"ui_generation\":%" PRIu64 "}\n",
		event, test->overlay ? "overlay" : "control", test->started ? now - test->started_at : 0.0,
		test->frames, test->idle_frames, test->commits, test->accepted, test->presents, test->rejected_presents,
		test->intervals, test->intervals ? test->interval_sum * 1000 / test->intervals : 0.0,
		test->intervals ? test->interval_min * 1000 : 0.0, test->interval_max * 1000,
		test->interval_bins[0], test->interval_bins[1], test->interval_bins[2], test->interval_bins[3], test->interval_bins[4], test->interval_bins[5],
		since_report, test->presents - test->report_presents,
		since_report > 0 ? (test->presents - test->report_presents) / since_report : 0.0,
		test->warm_presents, steady_rate, test->kms_verified ? "true" : "false",
		test->native_generation, test->native_presented, test->duplicate_presented, test->skipped_generations,
		test->native_warm_presented, native_rate, test->ui_only_commits, test->committed_ui_generation);
	test->last_report = now;
	test->report_presents = test->presents;
}

static void
on_present(struct wl_listener *listener, void *data)
{
	struct cg_cached_overlay *test = wl_container_of(listener, test, present);
	struct wlr_output_event_present *event = data;
	if (!test->started || test->ended || !test->commits || event->commit_seq < test->first_commit) return;
	if (!event->presented) {
		test->rejected_presents++;
		unsigned rejected_slot = event->commit_seq % 1024;
		if (test->pending[rejected_slot].commit_seq == event->commit_seq) test->pending[rejected_slot].valid = false;
		return;
	}
	if (!event->when || (event->flags & (WLR_OUTPUT_PRESENT_HW_COMPLETION | WLR_OUTPUT_PRESENT_HW_CLOCK)) != (WLR_OUTPUT_PRESENT_HW_COMPLETION | WLR_OUTPUT_PRESENT_HW_CLOCK)) {
		fail(test, "presentation_lacks_hardware_completion_timestamp");
		return;
	}
	double when = event->when->tv_sec + event->when->tv_nsec / 1000000000.0;
	unsigned slot = event->commit_seq % 1024;
	if (!test->pending[slot].valid || test->pending[slot].commit_seq != event->commit_seq) {
		fail(test, "present_commit_has_no_native_buffer_association"); return;
	}
	uint64_t generation = test->pending[slot].generation;
	test->pending[slot].valid = false;
	size_t sample = test->sample_count++ % 4096;
	test->samples[sample].commit_seq = event->commit_seq;
	test->samples[sample].generation = generation;
	test->samples[sample].flags = event->flags;
	test->samples[sample].when = *event->when;
	if (generation > test->last_presented_generation) {
		test->native_presented++;
		test->last_native_present_monotonic = monotonic_seconds();
		if (test->last_presented_generation) test->skipped_generations += generation - test->last_presented_generation - 1;
		test->last_presented_generation = generation;
		if (monotonic_seconds() - test->started_at >= 5) {
			if (!test->native_warm_presented) test->native_warm_first = when;
			test->native_warm_last = when;
			test->native_warm_presented++;
		}
	} else if (generation == test->last_presented_generation) test->duplicate_presented++;
	else { fail(test, "presented_native_generation_went_backwards"); return; }
	if (test->last_present) {
		double interval = when - test->last_present;
		if (interval <= 0) { fail(test, "non_monotonic_present_timestamp"); return; }
		test->interval_sum += interval;
		if (!test->intervals || interval < test->interval_min) test->interval_min = interval;
		if (interval > test->interval_max) test->interval_max = interval;
		test->intervals++;
		int bin = interval <= .020 ? 0 : interval <= .030 ? 1 : interval <= .045 ? 2 :
			interval <= .060 ? 3 : interval <= .090 ? 4 : 5;
		test->interval_bins[bin]++;
	}
	test->last_present = when;
	test->presents++;
	if (monotonic_seconds() - test->started_at >= 5) {
		if (!test->warm_presents) test->warm_first = when;
		test->warm_last = when;
		test->warm_presents++;
	}
	if (!test->kms_verified || monotonic_seconds() - test->last_kms >= (test->seconds ? 2.0 : 60.0)) verify_kms(test);
}

static void
dump_samples(struct cg_cached_overlay *test, const char *termination)
{
	if (test->samples_dumped || !test->started) return;
	test->samples_dumped = true;
	/* Emit compact metadata once, avoiding per-frame logging overhead. */
	fprintf(stderr, PREFIX "{\"event\":\"presentation_samples\",\"termination\":\"%s\",\"trailing_ring_capacity\":4096,\"columns\":[\"commit_seq\",\"native_generation\",\"seconds\",\"nanoseconds\",\"flags\"],\"rows\":[", termination);
	for (size_t i = test->sample_count > 4096 ? test->sample_count - 4096 : 0; i < test->sample_count; i++) {
		size_t slot = i % 4096;
		fprintf(stderr, "%s[%u,%" PRIu64 ",%jd,%ld,%u]", i == (test->sample_count > 4096 ? test->sample_count - 4096 : 0) ? "" : ",",
			test->samples[slot].commit_seq, test->samples[slot].generation,
			(intmax_t)test->samples[slot].when.tv_sec, test->samples[slot].when.tv_nsec,
			test->samples[slot].flags);
	}
	fprintf(stderr, "]}\n");
	fprintf(stderr, PREFIX "{\"event\":\"input_samples\",\"sink\":\"%s\",\"area_commits\":%" PRIu64 ",\"trailing_ring_capacity\":32,\"first_generation_is_initial_observation\":true,\"rows\":[",
		test->waylandsink ? "waylandsink" : "glimagesink", test->area_commits);
	for (size_t i = test->input_sample_count > 32 ? test->input_sample_count - 32 : 0; i < test->input_sample_count; i++) {
		const struct input_sample *r = &test->input_samples[i % 32];
		fprintf(stderr, "%s{\"generation\":%" PRIu64 ",\"observed_ns\":%" PRIu64 ",\"surface_seq\":%u,\"format\":%u,\"width\":%d,\"height\":%d,\"modifier\":%" PRIu64 ",\"planes\":[",
			i == (test->input_sample_count > 32 ? test->input_sample_count - 32 : 0) ? "" : ",", r->generation, r->observed_ns, r->surface_seq, r->format, r->width, r->height, r->modifier);
		for (int j = 0; j < r->n_planes; j++) {
			fprintf(stderr, "%s{\"device\":%" PRIu64 ",\"inode\":%" PRIu64 ",\"stride\":%u,\"offset\":%u}",
				j ? "," : "", r->device[j], r->inode[j], r->stride[j], r->offset[j]);
		}
		fprintf(stderr, "]}");
	}
	fprintf(stderr, "]}\n");
}

static int
on_timer(void *data)
{
	struct cg_cached_overlay *test = data;
	if (test->ended) return 0;
	double now = monotonic_seconds();
	if (!test->started && now - test->created_at > 30) {
		struct surface_probe probe = {0};
		wlr_scene_output_for_each_buffer(test->output->scene_output, find_native_surface, &probe);
		report_surface_probe(test, &probe, "startup_deadline");
		fail(test, "native_video_and_live_UI_not_ready_within_30s");
		return 0;
	}
	if (test->started) {
		if (!geometry_matches(test)) { fail(test, "geometry_changed_during_arm"); return 0; }
		const char *ui_error=cg_live_ui_error(test->output->server);
		if(ui_error){fail(test,ui_error);return 0;}
		bool active=cg_live_ui_video_active(test->output->server);
		if(active && !test->was_video_active)test->last_native_present_monotonic=now;
		test->was_video_active=active;
		double progress_since = test->last_native_present_monotonic ? test->last_native_present_monotonic : test->started_at;
		if (active && now - progress_since > 5) { fail(test, "native_video_buffers_stopped_advancing"); return 0; }
		if (now - test->last_report >= (test->seconds ? 2 : 60)) { report(test, "progress"); cg_live_ui_report(test->output->server); }
		if (test->seconds > 0 && now - test->started_at >= test->seconds) {
			if (!test->kms_verified || test->native_warm_presented < 20 || (test->overlay && !test->accepted)) {
				fail(test, "insufficient_verified_presentation_progress");
			} else {
				report(test, "complete");
				dump_samples(test, "bounded_complete");
				test->ended = true;
				server_terminate(test->output->server);
			}
			return 0;
		}
	}
	wl_event_source_timer_update(test->timer, 250);
	return 0;
}

void
cg_cached_overlay_init(struct cg_output *output)
{
	const char *mode = getenv("MIRROR_OVERLAY_TEST");
	if (!mode) return;
	struct cg_cached_overlay *test = calloc(1, sizeof(*test));
	if (!test) { experiment_failed = true; server_terminate(output->server); return; }
	output->cached_overlay = test;
	test->output = output;
	test->drm_fd = -1;
	test->seconds = 180;
	test->was_video_active = true;
	test->created_at = monotonic_seconds();
	if (strcmp(mode, "overlay")) { fail(test, "both_arms_require_identical_cached_UI_overlay"); return; }
	test->overlay = true;
	const char *sink = getenv("MIRROR_DIRECT_DECODER_SINK");
	if (!sink || (strcmp(sink, "glimagesink") && strcmp(sink, "waylandsink"))) {
		fail(test, "explicit_expected_video_sink_required"); return;
	}
	test->waylandsink = strcmp(sink, "waylandsink") == 0;
	const char *background_style = getenv("MIRROR_LIVE_BACKGROUND_STYLE");
	test->fullres_background = fullres_background_style(background_style);
	/* Keep startup backend/EGL diagnostics, but no per-frame debug logging. */
	wlr_log_init(WLR_INFO, NULL);
	const char *force = getenv("WLR_DRM_FORCE_LIBLIFTOFF");
	if (!force || strcmp(force, "1")) { fail(test, "libliftoff_not_explicitly_requested"); return; }
	if (wl_list_length(&output->server->outputs) != 1) { fail(test, "experiment_requires_exactly_one_output"); return; }
	const char *seconds = getenv("MIRROR_LIVE_MAX_SECONDS");
	if (seconds) {
		char *end;
		long value = strtol(seconds, &end, 10);
		if (!*seconds || *end || (value != 180 && !(value == 0 && getenv("MIRROR_LIVE_PRODUCTION") && strcmp(getenv("MIRROR_LIVE_PRODUCTION"), "1") == 0))) { fail(test, "invalid_arm_duration"); return; }
		test->seconds = (int)value;
	}
	test->drm_fd = wlr_backend_get_drm_fd(output->wlr_output->backend);
	drmVersion *version = test->drm_fd >= 0 ? drmGetVersion(test->drm_fd) : NULL;
	bool correct_driver = version && version->name && strcmp(version->name, "mxsfb-drm") == 0;
	if (version) drmFreeVersion(version);
	if (!correct_driver) { fail(test, "output_backend_is_not_mxsfb_drm"); return; }
	const char *alpha=getenv("MIRROR_OVERLAY_ALPHA");
	if(!alpha || strcmp(alpha,"straight")){fail(test,"live_UI_requires_straight_AR24");return;}
	if(!cg_live_ui_attach_output(output)){fail(test,"live_UI_output_setup_failed");return;}
	test->layer=wlr_output_layer_create(output->wlr_output);
	if(!test->layer){fail(test,"output_layer_create_failed");return;}
	test->present.notify = on_present;
	wl_signal_add(&output->wlr_output->events.present, &test->present);
	test->timer = wl_event_loop_add_timer(wl_display_get_event_loop(output->server->wl_display), on_timer, test);
	if (!test->timer) { fail(test, "bounded_timer_create_failed"); return; }
	wl_event_source_timer_update(test->timer, 250);
	fprintf(stderr, PREFIX "{\"event\":\"armed\",\"mode\":\"%s\",\"seconds\":%d,"
		"\"sink\":\"%s\",\"physical_width\":1920,\"physical_height\":1080,\"logical_width\":1080,\"logical_height\":1920,"
		"\"transform\":1,\"primary_plane\":33,\"overlay_plane\":35,\"crtc\":37,\"software_overlay_fallback\":false}\n",
		test->overlay ? "overlay" : "control", test->seconds, sink);
}

bool
cg_cached_overlay_frame(struct cg_output *output)
{
	struct cg_cached_overlay *test = output->cached_overlay;
	if (!test) return false;
	if (test->ended) return true;
	const char *ui_error=cg_live_ui_error(output->server);
	if(ui_error){fail(test,ui_error);return true;}
	test->buffer=cg_live_ui_buffer(output->server);
	if(!test->buffer)return false;
	if (!geometry_matches(test)) {
		if (test->started) { fail(test, "geometry_changed_during_frame"); return true; }
		return false; /* Startup transform configuration only; no measurements yet. */
	}
	if (!check_native_surface(test)) return test->ended;
	if (!test->started) {
		test->started = true;
		test->started_at = test->last_report = monotonic_seconds();
		fprintf(stderr, PREFIX "{\"event\":\"geometry_ready\",\"refresh_millihz\":%d,\"monotonic_ns\":%" PRIu64 "}\n", output->wlr_output->refresh, (uint64_t)(test->started_at * 1000000000.0));
	}
	test->frames++;
	/* Match stock scene commit's demand gate: do not force rendering for metrics. */
	if (test->commits && !output->wlr_output->needs_frame &&
	    !pixman_region32_not_empty(&output->scene_output->pending_commit_damage)) {
		test->idle_frames++;
		return true;
	}
	uint64_t ui_generation=cg_live_ui_generation(output->server);
	bool ui_only=test->commits && test->native_generation==test->committed_native_generation &&
		ui_generation!=test->committed_ui_generation && !pixman_region32_not_empty(&output->scene_output->pending_commit_damage);
	struct wlr_output_state state;
	wlr_output_state_init(&state);
	if (!ui_only && !wlr_scene_output_build_state(output->scene_output, &state, NULL)) {
		wlr_output_state_finish(&state);
		fail(test, "normal_scene_build_failed");
		return true;
	}
	struct wlr_output_layer_state layer_state = {
		.layer = test->layer,
		.buffer = test->buffer,
		.dst_box = {.x = 0, .y = 0, .width = WIDTH, .height = HEIGHT},
	};
	if (test->overlay) wlr_output_state_set_layers(&state, &layer_state, 1);
	if (!test->first_test) {
		test->first_test = true;
		bool ok = wlr_output_test_state(output->wlr_output, &state);
		fprintf(stderr, PREFIX "{\"event\":\"first_test_only\",\"ok\":%s,\"accepted_field\":%s,"
			"\"accepted_field_not_authoritative_until_real_commit\":true}\n", ok ? "true" : "false", layer_state.accepted ? "true" : "false");
		if (!ok) { wlr_output_state_finish(&state); fail(test, "atomic_test_failed"); return true; }
	}
	bool ok = wlr_output_commit_state(output->wlr_output, &state);
	wlr_output_state_finish(&state);
	if (!ok) { fail(test, "output_commit_failed"); return true; }
	test->last_commit = output->wlr_output->commit_seq;
	unsigned slot = test->last_commit % 1024;
	if (test->pending[slot].valid) { fail(test, "pending_presentation_association_overflow"); return true; }
	test->pending[slot].valid = true;
	test->pending[slot].commit_seq = test->last_commit;
	test->pending[slot].generation = test->native_generation;
	if (!test->commits) test->first_commit = test->last_commit;
	test->commits++;
	test->committed_native_generation=test->native_generation;
	test->committed_ui_generation=ui_generation;
	if(ui_only)test->ui_only_commits++;
	if (test->overlay) {
		/* wlroots0.18.2 libliftoff populates this on real commits, not TEST_ONLY. */
		if (!layer_state.accepted) { fail(test, "overlay_rejected_no_GPU_fallback_permitted"); return true; }
		test->accepted++;
	}
	return true;
}

void
cg_cached_overlay_finish(struct cg_output *output)
{
	struct cg_cached_overlay *test = output->cached_overlay;
	if (!test) return;
	if (test->started && !test->ended) {
		report(test, "aborted_before_bounded_completion");
		experiment_failed = true;
	}
	dump_samples(test, test->ended ? "ended_before_shutdown" : "aborted_or_controlled_stop");
	if (test->timer) wl_event_source_remove(test->timer);
	if (test->present.link.next) wl_list_remove(&test->present.link);
	if (test->native_surface) {
		wl_list_remove(&test->surface_commit.link);
		wl_list_remove(&test->surface_destroy.link);
	}
	if (test->area_surface) {
		wl_list_remove(&test->area_commit.link);
		wl_list_remove(&test->area_destroy.link);
	}
	if (test->layer) wlr_output_layer_destroy(test->layer);
	/* UI slots are owned by live-ui.c. */
	free(test);
	output->cached_overlay = NULL;
}
