/* Read-only Linux etnaviv capability enumeration. No submit/GEM/MMIO calls. */
#define _GNU_SOURCE
#include "etnaviv_drm.h"
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <sys/sysmacros.h>
#include <unistd.h>

enum { MAX_DOMAINS = 32, MAX_SIGNALS = 256, MAX_QUERIES = 4096 };
_Static_assert(sizeof(struct drm_etnaviv_param) == 16, "get-param UAPI");
_Static_assert(sizeof(struct drm_etnaviv_pm_domain) == 72, "domain UAPI");
_Static_assert(sizeof(struct drm_etnaviv_pm_signal) == 76, "signal UAPI");
_Static_assert(offsetof(struct drm_etnaviv_pm_signal, name) == 10, "signal name offset");

struct query_state { unsigned calls, errors, domains, signals, cycles, idle, stall; };

static void json_string(const char *value, size_t capacity)
{
    putchar('"');
    for (size_t i = 0; i < capacity && value[i]; ++i) {
        unsigned char c = (unsigned char)value[i];
        if (c == '"' || c == '\\') { putchar('\\'); putchar(c); }
        else if (c >= 0x20 && c < 0x7f) putchar(c);
        else printf("\\u%04x", c);
    }
    putchar('"');
}

static void json_error(int error, const char *context)
{
    printf("{\"errno\":%d,\"context\":", error);
    json_string(context, strlen(context));
    fputs(",\"message\":", stdout);
    const char *message = strerror(error);
    json_string(message, strlen(message));
    putchar('}');
}

static int query(struct query_state *state, int fd, unsigned long request, void *data)
{
    /* The only accepted requests are static driver/identity/capability queries. */
    if (request != DRM_IOCTL_VERSION && request != DRM_IOCTL_ETNAVIV_GET_PARAM &&
        request != DRM_IOCTL_ETNAVIV_PM_QUERY_DOM && request != DRM_IOCTL_ETNAVIV_PM_QUERY_SIG)
        return EINVAL;
    for (unsigned retry = 0; retry < 3; ++retry) {
        if (state->calls >= MAX_QUERIES) return E2BIG;
        ++state->calls;
        if (ioctl(fd, request, data) == 0) return 0;
        int error = errno;
        if (error != EINTR || retry == 2) return error ? error : EIO;
    }
    return EINTR;
}

static void name_field(const char value[64])
{
    fputs("\"name\":", stdout); json_string(value, 64);
    printf(",\"name_nul_terminated\":%s", memchr(value, 0, 64) ? "true" : "false");
}

static bool signals(struct query_state *state, int fd, unsigned pipe,
                    const struct drm_etnaviv_pm_domain *domain)
{
    unsigned cursor = 0, count = 0;
    int error = 0;
    const char *context = "";
    bool complete = domain->nr_signals == 0;
    fputs("\"signals\":[", stdout);
    while (!complete && count < MAX_SIGNALS) {
        struct drm_etnaviv_pm_signal signal = {
            .pipe = pipe, .domain = domain->id, .iter = (uint16_t)cursor
        };
        error = query(state, fd, DRM_IOCTL_ETNAVIV_PM_QUERY_SIG, &signal);
        if (error) { context = "PM_QUERY_SIG"; break; }
        if (count) putchar(',');
        printf("{\"requested_iterator\":%u,\"next_iterator\":%u,\"id\":%u,",
               cursor, signal.iter, signal.id);
        name_field(signal.name); putchar('}');
        ++count; ++state->signals;
        char safe_name[65]; memcpy(safe_name, signal.name, 64); safe_name[64] = 0;
        if (strstr(safe_name, "CYCLE")) ++state->cycles;
        if (strstr(safe_name, "IDLE")) ++state->idle;
        if (strstr(safe_name, "STALL")) ++state->stall;
        if (signal.iter == UINT16_MAX) { complete = true; break; }
        if (signal.iter <= cursor) { error = EPROTO; context = "non-progressing signal iterator"; break; }
        if (count >= domain->nr_signals) { error = EPROTO; context = "signal count exceeds advertised count"; break; }
        cursor = signal.iter;
    }
    if (!complete && !error) { error = E2BIG; context = "signal count safety limit"; }
    if (complete && count != domain->nr_signals) {
        complete = false; error = EPROTO; context = "signal count differs from advertised count";
    }
    printf("],\"signals_returned\":%u,\"signals_complete\":%s,\"signal_error\":", count, complete ? "true" : "false");
    if (error) { ++state->errors; json_error(error, context); } else fputs("null", stdout);
    return complete;
}

static bool domains(struct query_state *state, int fd, unsigned pipe)
{
    unsigned cursor = 0, count = 0;
    int error = 0;
    const char *context = "";
    bool complete = false, all_signals = true;
    fputs("\"domains\":[", stdout);
    while (count < MAX_DOMAINS) {
        struct drm_etnaviv_pm_domain domain = { .pipe = pipe, .iter = (uint8_t)cursor };
        error = query(state, fd, DRM_IOCTL_ETNAVIV_PM_QUERY_DOM, &domain);
        if (error) { context = "PM_QUERY_DOM (first EINVAL can mean no domains)"; break; }
        if (count) putchar(',');
        printf("{\"requested_iterator\":%u,\"next_iterator\":%u,\"id\":%u,\"advertised_signals\":%u,",
               cursor, domain.iter, domain.id, domain.nr_signals);
        name_field(domain.name); putchar(',');
        if (!signals(state, fd, pipe, &domain)) all_signals = false;
        putchar('}');
        ++count; ++state->domains;
        if (domain.iter == UINT8_MAX) { complete = true; break; }
        if (domain.iter <= cursor) { error = EPROTO; context = "non-progressing domain iterator"; break; }
        cursor = domain.iter;
    }
    if (!complete && !error) { error = E2BIG; context = "domain count safety limit"; }
    printf("],\"domains_returned\":%u,\"domains_complete\":%s,\"domain_error\":", count, complete ? "true" : "false");
    if (error) { ++state->errors; json_error(error, context); } else fputs("null", stdout);
    return complete && all_signals;
}

static void identity(struct query_state *state, int fd, unsigned pipe)
{
    static const struct { uint32_t id; const char *name; } fields[] = {
        { ETNAVIV_PARAM_GPU_REVISION, "revision" },
        { ETNAVIV_PARAM_GPU_FEATURES_0, "features_0" },
        { ETNAVIV_PARAM_GPU_FEATURES_1, "features_1" },
        { ETNAVIV_PARAM_GPU_PIXEL_PIPES, "pixel_pipes" },
        { ETNAVIV_PARAM_GPU_SHADER_CORE_COUNT, "shader_core_count" },
        { ETNAVIV_PARAM_GPU_PRODUCT_ID, "product_id" },
        { ETNAVIV_PARAM_GPU_CUSTOMER_ID, "customer_id" },
        { ETNAVIV_PARAM_GPU_ECO_ID, "eco_id" }
    };
    fputs("\"identity\":[", stdout);
    for (size_t i = 0; i < sizeof(fields) / sizeof(fields[0]); ++i) {
        struct drm_etnaviv_param param = { .pipe = pipe, .param = fields[i].id };
        int error = query(state, fd, DRM_IOCTL_ETNAVIV_GET_PARAM, &param);
        if (i) putchar(',');
        fputs("{\"field\":", stdout); json_string(fields[i].name, strlen(fields[i].name));
        printf(",\"parameter\":%u,\"ok\":%s,\"value\":", fields[i].id, error ? "false" : "true");
        if (!error) printf("%" PRIu64, (uint64_t)param.value); else fputs("null", stdout);
        fputs(",\"hex\":", stdout);
        if (!error) printf("\"0x%" PRIx64 "\"", (uint64_t)param.value); else fputs("null", stdout);
        fputs(",\"error\":", stdout);
        if (error) json_error(error, "GET_PARAM optional identity field"); else fputs("null", stdout);
        putchar('}');
    }
    putchar(']');
}

static int fatal(const char *node, int error, const char *context)
{
    fputs("{\"schema\":\"etnaviv-counter-caps-v1\",\"node\":", stdout);
    json_string(node, strlen(node)); fputs(",\"fatal_error\":", stdout);
    json_error(error, context); fputs("}\n", stdout); return 1;
}

int main(int argc, char **argv)
{
    if (argc > 2) {
        fputs("Usage: counter-caps [/dev/dri/renderD128]\n", stderr); return 2;
    }
    const char *node = argc == 2 ? argv[1] : "/dev/dri/renderD128";
    /* Never request write access and never follow an unexpected final symlink. */
    int fd = open(node, O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
    if (fd < 0) return fatal(node, errno, "open read-only render node");
    struct stat st;
    if (fstat(fd, &st)) { int error = errno; close(fd); return fatal(node, error, "fstat render node"); }
    if (!S_ISCHR(st.st_mode) || major(st.st_rdev) != 226 || minor(st.st_rdev) < 128 || minor(st.st_rdev) > 255) {
        close(fd); return fatal(node, ENODEV, "not a DRM render character device");
    }
    struct query_state state = {0};
    char driver[64] = {0};
    struct drm_version version = { .name_len = sizeof(driver) - 1, .name = driver };
    int error = query(&state, fd, DRM_IOCTL_VERSION, &version);
    if (error) { close(fd); return fatal(node, error, "DRM_IOCTL_VERSION"); }
    if (version.name_len != 7 || memcmp(driver, "etnaviv", 7)) {
        close(fd); return fatal(node, ENODEV, "render node driver is not etnaviv");
    }
    fputs("{\"schema\":\"etnaviv-counter-caps-v1\",\"node\":", stdout); json_string(node, strlen(node));
    printf(",\"open_mode\":\"O_RDONLY\",\"driver\":\"etnaviv\",\"driver_version\":[%d,%d,%d],",
           version.version_major, version.version_minor, version.version_patchlevel);
    printf("\"limits\":{\"pipes\":%u,\"domains_per_pipe\":%u,\"signals_per_domain\":%u,\"ioctl_attempts\":%u},\"pipes\":[",
           ETNA_MAX_PIPES, MAX_DOMAINS, MAX_SIGNALS, MAX_QUERIES);
    unsigned present = 0;
    for (unsigned pipe = 0; pipe < ETNA_MAX_PIPES; ++pipe) {
        if (pipe) putchar(',');
        struct drm_etnaviv_param model = { .pipe = pipe, .param = ETNAVIV_PARAM_GPU_MODEL };
        error = query(&state, fd, DRM_IOCTL_ETNAVIV_GET_PARAM, &model);
        printf("{\"pipe\":%u,\"present\":%s,\"model\":", pipe, error ? "false" : "true");
        if (error) {
            fputs("null,\"error\":", stdout); json_error(error, "GET_PARAM GPU_MODEL"); putchar('}');
            if (error != ENXIO) ++state.errors;
            continue;
        }
        ++present;
        printf("%" PRIu64 ",\"model_hex\":\"0x%" PRIx64 "\",", (uint64_t)model.value, (uint64_t)model.value);
        identity(&state, fd, pipe); putchar(',');
        bool complete = domains(&state, fd, pipe);
        printf(",\"enumeration_complete\":%s}", complete ? "true" : "false");
    }
    printf("],\"summary\":{\"present_pipes\":%u,\"domains\":%u,\"signals\":%u,\"ioctl_attempts\":%u,\"enumeration_errors\":%u,",
           present, state.domains, state.signals, state.calls, state.errors);
    printf("\"signal_name_matches\":{\"CYCLE\":%u,\"IDLE\":%u,\"STALL\":%u},\"counter_values_sampled\":false}}\n",
           state.cycles, state.idle, state.stall);
    close(fd);
    return present && !state.errors ? 0 : 1;
}
