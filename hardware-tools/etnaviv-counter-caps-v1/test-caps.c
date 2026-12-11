/* Synthetic kernel replies only. Never opens a device. */
#define _GNU_SOURCE
#include <assert.h>
#include <errno.h>
#include <fcntl.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/ioctl.h>
#include <unistd.h>
static int mock_open(const char *, int, ...);
static int mock_fstat(int, struct stat *);
static int mock_close(int);
static int mock_ioctl(int, unsigned long, ...);
#define open mock_open
#define fstat mock_fstat
#define close mock_close
#define ioctl mock_ioctl
#define main caps_main
#include "counter-caps.c"
#undef main
#undef ioctl
#undef close
#undef fstat
#undef open

static unsigned scenario, signal_calls, domain_calls, closes;
static int mock_open(const char *path, int flags, ...)
{
    assert(!strcmp(path, "/dev/dri/renderD128"));
    assert((flags & O_ACCMODE) == O_RDONLY);
    assert((flags & (O_CLOEXEC | O_NOFOLLOW)) == (O_CLOEXEC | O_NOFOLLOW));
    return 77;
}
static int mock_fstat(int fd, struct stat *st)
{
    assert(fd == 77); memset(st, 0, sizeof(*st));
    st->st_mode = S_IFCHR | 0600;
    st->st_rdev = makedev(226, scenario == 6 ? 0 : 128);
    return 0;
}
static int mock_close(int fd) { assert(fd == 77); ++closes; return 0; }
static int mock_ioctl(int fd, unsigned long request, ...)
{
    assert(fd == 77);
    va_list ap; va_start(ap, request); void *arg = va_arg(ap, void *); va_end(ap);
    if (request == DRM_IOCTL_VERSION) {
        struct drm_version *v = arg;
        assert(v->name_len == 63 && v->name);
        memcpy(v->name, scenario == 5 ? "nouveau" : "etnaviv", 7);
        v->name_len = 7; v->version_major = 1; v->version_minor = 4;
        return 0;
    }
    if (request == DRM_IOCTL_ETNAVIV_GET_PARAM) {
        struct drm_etnaviv_param *p = arg;
        assert(p->pipe < 4);
        if (p->pipe) { errno = ENXIO; return -1; }
        p->value = p->param == ETNAVIV_PARAM_GPU_MODEL ? 0x600 : 0x4653;
        return 0;
    }
    if (request == DRM_IOCTL_ETNAVIV_PM_QUERY_DOM) {
        struct drm_etnaviv_pm_domain *d = arg;
        ++domain_calls; assert(d->pipe == 0 && d->iter == 0);
        if (scenario == 4) { errno = ENOTTY; return -1; }
        d->id = 0; d->nr_signals = 3; strcpy(d->name, "HI\"test\\");
        d->iter = scenario == 2 ? 0 : 255;
        return 0;
    }
    if (request == DRM_IOCTL_ETNAVIV_PM_QUERY_SIG) {
        struct drm_etnaviv_pm_signal *s = arg;
        assert(s->pipe == 0 && s->domain == 0 && s->pad == 0);
        ++signal_calls;
        if (scenario == 3) { errno = EIO; return -1; }
        if (scenario == 7 && signal_calls == 1) { errno = EINTR; return -1; }
        unsigned i = s->iter; assert(i < 3); s->id = (uint16_t)i;
        const char *names[] = { "TOTAL_CYCLES", "IDLE_CYCLES", "AXI_STALLED" };
        strcpy(s->name, names[i]);
        if (scenario == 8 && i == 0) memset(s->name, 'X', 64);
        s->iter = scenario == 1 ? 0 : i == 2 ? 65535 : (uint16_t)(i + 1);
        return 0;
    }
    assert(!"unexpected non-query ioctl"); return -1;
}
int main(void)
{
    char *args[] = { "counter-caps", NULL };
    for (scenario = 0; scenario < 9; ++scenario) {
        signal_calls = domain_calls = closes = 0;
        int result = caps_main(1, args);
        assert(result == ((scenario == 0 || scenario == 7 || scenario == 8) ? 0 : 1));
        assert(closes == 1);
        if (scenario == 1) assert(signal_calls == 1);
        if (scenario == 2) assert(domain_calls == 1);
        if (scenario == 5 || scenario == 6) assert(signal_calls == 0 && domain_calls == 0);
        if (scenario == 7) assert(signal_calls == 4);
    }
    fprintf(stderr, "PASS: read-only flags, ioctl allowlist, sentinels, loop guards, errors, EINTR, names, wrong driver/node\n");
    return 0;
}
