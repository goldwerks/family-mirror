#define _GNU_SOURCE
/* Test-only next-symbol provider. Never deploy this library into the kiosk. */
#include <dlfcn.h>
#include <errno.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdlib.h>

static _Atomic(void *) configured_sample;
static atomic_uint failures;
static void *(*mini_ref)(void *);
static pthread_once_t once = PTHREAD_ONCE_INIT;

static void resolve(void)
{
    mini_ref = (void *(*)(void *))dlsym(RTLD_DEFAULT, "gst_mini_object_ref");
    if (!mini_ref)
        abort();
}

void fixture_set_sample(void *sample) { atomic_store(&configured_sample, sample); }
unsigned fixture_failures(void) { return atomic_load(&failures); }

static void *pull(int result_errno)
{
    if (errno != EDOM)
        atomic_fetch_add(&failures, 1);
    pthread_once(&once, resolve);
    void *sample = atomic_load(&configured_sample);
    void *result = sample ? mini_ref(sample) : NULL;
    errno = result_errno;
    return result;
}

void *gst_app_sink_pull_sample(void *sink) { (void)sink; return pull(EAGAIN); }
void *gst_app_sink_pull_preroll(void *sink) { (void)sink; return pull(ENOMSG); }
