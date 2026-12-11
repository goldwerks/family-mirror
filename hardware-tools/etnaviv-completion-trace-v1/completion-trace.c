/* Bounded process-local observation. Original submission is unmodified.
 * No blocking GPU wait, forced fence export, GL call, PMR or command read. */
#define _GNU_SOURCE
#include "trace-format.h"
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/syscall.h>
#include <sys/uio.h>
#include <time.h>
#include <unistd.h>

/* Stable Linux v6.18 UAPI, include/uapi/drm/etnaviv_drm.h. */
struct EcSubmit {
    uint32_t fence, pipe, exec_state, nr_bos, nr_relocs, stream_size;
    uint64_t bos, relocs, stream;
    uint32_t flags; int32_t fence_fd;
    uint64_t pmrs; uint32_t nr_pmrs, pad;
};
struct EcWait {
    uint32_t pipe, fence, flags, pad;
    int64_t timeout_sec, timeout_nsec;
};
_Static_assert(sizeof(struct EcSubmit) == 72, "etnaviv submit UAPI");
_Static_assert(sizeof(struct EcWait) == 32, "etnaviv wait UAPI");
#define EC_GEM_SUBMIT 0x06UL
#define EC_WAIT_IOCTL _IOW('d', 0x40 + 0x07, struct EcWait)
#define EC_WAIT_NONBLOCK 1U
enum { EC_FREE, EC_RESERVED, EC_PENDING, EC_TERMINAL };
struct EcSlot { _Atomic unsigned state; int duplicate_fd; struct EcRecord record; };
struct EcState {
    pid_t pid; unsigned capacity, pending_limit, poll_us, duration_ms;
    uint64_t started_ns, deadline_ns;
    _Atomic bool stop, expired, active, worker_started;
    _Atomic uint64_t seen, record_drops, pending_drops, dup_failures, query_errors;
    _Atomic uint64_t completed, bounded, ready_first, deadline_canceled, stop_canceled;
    _Atomic uint64_t invalid_metadata, submit_failed, io_error, peak_pending;
    _Atomic uint64_t dup_opened, dup_closed, pending, written;
    int log_fd; pthread_t worker; pthread_mutex_t admission;
    struct EcSlot slots[];
};
typedef int (*EcCommand)(int, unsigned long, void *, unsigned long);
static EcCommand ec_real;
static pthread_once_t ec_resolver = PTHREAD_ONCE_INIT;
static _Atomic(struct EcState *) ec_state;

#ifdef EC_TEST
static uint64_t ec_test_now(void);
static int ec_test_command(int, unsigned long, void *, unsigned long);
static int ec_test_dup(int);
static int ec_test_close(int);
static int ec_test_wait(int, struct EcWait *);
#endif
static uint64_t ec_now(void)
{
#ifdef EC_TEST
    return ec_test_now();
#else
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t)) return 0;
    return (uint64_t)t.tv_sec * 1000000000ULL + (uint64_t)t.tv_nsec;
#endif
}
static int ec_dup(int fd)
{
#ifdef EC_TEST
    return ec_test_dup(fd);
#else
    return fcntl(fd, F_DUPFD_CLOEXEC, 3);
#endif
}
static void ec_close(int fd)
{
#ifdef EC_TEST
    (void)ec_test_close(fd);
#else
    (void)close(fd); /* Do not retry close: an EINTR may already release the fd. */
#endif
}
static int ec_wait(int fd, struct EcWait *request)
{
#ifdef EC_TEST
    return ec_test_wait(fd, request);
#else
    return ioctl(fd, EC_WAIT_IOCTL, request);
#endif
}
static void ec_resolve(void)
{
#ifdef EC_TEST
    ec_real = ec_test_command;
#else
    void *p = dlsym(RTLD_NEXT, "drmCommandWriteRead");
    _Static_assert(sizeof p == sizeof ec_real, "POSIX function pointer ABI");
    memcpy(&ec_real, &p, sizeof p);
#endif
}
static unsigned ec_option(const char *name, unsigned fallback, unsigned minimum, unsigned maximum)
{
    const char *s = getenv(name); char *end;
    if (!s || !*s) return fallback;
    errno = 0; unsigned long n = strtoul(s, &end, 10);
    return errno || *end || n < minimum || n > maximum ? fallback : (unsigned)n;
}
static bool ec_write_at(int fd, const void *bytes, size_t count, off_t offset)
{
    const unsigned char *p = bytes;
    while (count) {
        ssize_t n = pwrite(fd, p, count, offset);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return false;
        p += n; count -= (size_t)n; offset += n;
    }
    return true;
}
static void ec_header(struct EcState *s)
{
    struct EcHeader h = {.magic={'E','T','N','A','C','V','1',0},
        .version=EC_VERSION, .header_size=sizeof h, .record_size=sizeof(struct EcRecord),
        .pid=(uint32_t)s->pid, .capacity=s->capacity, .pending_limit=s->pending_limit,
        .poll_us=s->poll_us, .duration_ms=s->duration_ms, .started_ns=s->started_ns,
        .deadline_ns=s->deadline_ns, .updated_ns=ec_now()};
#define EC_LOAD(name) h.name = atomic_load(&s->name)
    EC_LOAD(seen); EC_LOAD(record_drops); EC_LOAD(pending_drops); EC_LOAD(dup_failures);
    EC_LOAD(query_errors); EC_LOAD(completed); EC_LOAD(bounded); EC_LOAD(ready_first);
    EC_LOAD(deadline_canceled); EC_LOAD(stop_canceled); EC_LOAD(invalid_metadata);
    EC_LOAD(submit_failed); EC_LOAD(io_error); EC_LOAD(peak_pending); EC_LOAD(dup_opened);
    EC_LOAD(dup_closed); EC_LOAD(written);
#undef EC_LOAD
    if (s->log_fd >= 0 && !ec_write_at(s->log_fd, &h, sizeof h, 0))
        atomic_store(&s->io_error, errno ? errno : EIO);
}
static void ec_finish(struct EcState *s, struct EcSlot *slot)
{
    if (slot->duplicate_fd >= 0) {
        ec_close(slot->duplicate_fd); slot->duplicate_fd = -1;
        atomic_fetch_add(&s->dup_closed, 1);
    }
    slot->record.final_ns = ec_now();
    uint64_t index = atomic_load(&s->written);
    if (s->log_fd >= 0 && !ec_write_at(s->log_fd, &slot->record, sizeof slot->record,
            (off_t)(sizeof(struct EcHeader) + index * sizeof(struct EcRecord))))
        atomic_store(&s->io_error, errno ? errno : EIO);
    else atomic_fetch_add(&s->written, 1);
    atomic_fetch_sub(&s->pending, 1);
    atomic_store_explicit(&slot->state, EC_FREE, memory_order_release);
}
static void ec_poll(struct EcState *s, struct EcSlot *slot)
{
    struct EcRecord *r = &slot->record;
    struct EcWait request = {.pipe=r->pipe, .fence=r->fence, .flags=EC_WAIT_NONBLOCK};
    uint64_t begin = ec_now();
    errno = 0; int result = ec_wait(slot->duplicate_fd, &request); int error = errno;
    uint64_t end = ec_now();
    if (!r->poll_count) { r->first_poll_begin_ns=begin; r->first_poll_end_ns=end; }
    if (r->previous_poll_end_ns && begin >= r->previous_poll_end_ns) {
        uint64_t gap = begin-r->previous_poll_end_ns;
        if (gap > r->max_poll_gap_ns) r->max_poll_gap_ns=gap;
    }
    r->previous_poll_end_ns=end; ++r->poll_count;
    uint64_t cost = end >= begin ? end-begin : 0;
    r->poll_total_ns += cost; if (cost>r->max_poll_ns) r->max_poll_ns=cost;
    r->query_result=result; r->query_errno=error;
    if (!result) {
        r->ready_begin_ns=begin; r->ready_end_ns=end;
        r->status=r->busy_count ? EC_BOUNDED : EC_READY_FIRST;
        atomic_fetch_add(&s->completed, 1);
        if (r->busy_count) atomic_fetch_add(&s->bounded, 1);
        else atomic_fetch_add(&s->ready_first, 1);
        ec_finish(s, slot);
    } else if (result == -1 && error == EBUSY) {
        ++r->busy_count; r->last_busy_begin_ns=begin; r->last_busy_end_ns=end;
    } else {
        r->status=EC_QUERY_ERROR; atomic_fetch_add(&s->query_errors, 1);
        ec_finish(s, slot);
    }
}
static void ec_step(struct EcState *s)
{
    if (ec_now() >= s->deadline_ns || atomic_load(&s->io_error))
        atomic_store(&s->expired, true);
    for (unsigned i=0; i<s->pending_limit; ++i) {
        struct EcSlot *slot=&s->slots[i];
        unsigned status=atomic_load_explicit(&slot->state, memory_order_acquire);
        if (status == EC_TERMINAL) { ec_finish(s, slot); continue; }
        if (status != EC_PENDING) continue;
        if (atomic_load(&s->stop) || atomic_load(&s->expired)) {
            bool stop=atomic_load(&s->stop);
            slot->record.status=stop ? EC_STOPPED : EC_DEADLINE;
            if (stop) atomic_fetch_add(&s->stop_canceled, 1);
            else atomic_fetch_add(&s->deadline_canceled, 1);
            ec_finish(s, slot);
        } else ec_poll(s, slot);
    }
}
static bool ec_end_if_drained(struct EcState *s)
{
    /* Serialize closing admission with claiming a slot and incrementing pending.
     * An accepted producer stays counted while its original ioctl is running. */
    pthread_mutex_lock(&s->admission);
    bool end=(atomic_load(&s->stop) || atomic_load(&s->expired)) && !atomic_load(&s->pending);
    if (end) atomic_store(&s->active,false);
    pthread_mutex_unlock(&s->admission);
    return end;
}
static void *ec_worker(void *arg)
{
    struct EcState *s=arg; uint64_t next=ec_now(), next_header=next;
    for (;;) {
        ec_step(s);
        uint64_t now=ec_now();
        if (now>=next_header) { ec_header(s); next_header=now+250000000ULL; }
        if (ec_end_if_drained(s)) break;
        next += (uint64_t)s->poll_us*1000ULL;
        if (next<=now) next=now+(uint64_t)s->poll_us*1000ULL;
        struct timespec wake={.tv_sec=(time_t)(next/1000000000ULL), .tv_nsec=(long)(next%1000000000ULL)};
        int result;
        do { result=clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &wake, NULL); } while (result==EINTR);
        if (result) { atomic_store(&s->io_error, result); atomic_store(&s->expired,true); }
    }
    ec_header(s);
    if (s->log_fd>=0) { close(s->log_fd); s->log_fd=-1; }
    atomic_store(&s->active,false);
    return NULL;
}
static struct EcState *ec_get_state(void)
{
    pid_t pid=getpid(); struct EcState *current=atomic_load_explicit(&ec_state,memory_order_acquire);
    if (current && current->pid==pid) return current;
    unsigned limit=ec_option("MIRROR_ETNA_COMPLETION_MAX_PENDING",64,1,256);
    struct EcState *fresh=calloc(1,sizeof *fresh+limit*sizeof(struct EcSlot));
    if (!fresh) return NULL;
    fresh->pid=pid; fresh->pending_limit=limit; fresh->log_fd=-1;
    fresh->capacity=ec_option("MIRROR_ETNA_COMPLETION_MAX_RECORDS",4096,1,16384);
    fresh->poll_us=ec_option("MIRROR_ETNA_COMPLETION_POLL_US",2000,1000,20000);
    fresh->duration_ms=ec_option("MIRROR_ETNA_COMPLETION_SECONDS",60,1,120)*1000U;
    fresh->started_ns=ec_now(); fresh->deadline_ns=fresh->started_ns+(uint64_t)fresh->duration_ms*1000000ULL;
    int mutex_error=pthread_mutex_init(&fresh->admission,NULL);
    if (mutex_error) { free(fresh); return NULL; }
    if (!atomic_compare_exchange_strong_explicit(&ec_state,&current,fresh,memory_order_acq_rel,memory_order_acquire)) {
        pthread_mutex_destroy(&fresh->admission); free(fresh);
        return current && current->pid==pid ? current : ec_get_state();
    }
#ifdef EC_TEST
    atomic_store(&fresh->active,true);
#else
    const char *directory=getenv("MIRROR_ETNA_COMPLETION_DIR");
    if (!directory || !*directory) directory="/tmp";
    char path[512];
    int n=snprintf(path,sizeof path,"%s/mirror-etnaviv-completion-v1-%ld.bin",directory,(long)pid);
    if (n<0 || (size_t)n>=sizeof path) { atomic_store(&fresh->io_error,ENAMETOOLONG); return fresh; }
    fresh->log_fd=open(path,O_WRONLY|O_CREAT|O_EXCL|O_CLOEXEC|O_NOFOLLOW,0600);
    if (fresh->log_fd<0) { atomic_store(&fresh->io_error,errno); return fresh; }
    ec_header(fresh);
    if (atomic_load(&fresh->io_error)) { close(fresh->log_fd); fresh->log_fd=-1; return fresh; }
    int error=pthread_create(&fresh->worker,NULL,ec_worker,fresh);
    if (error) { atomic_store(&fresh->io_error,error); ec_header(fresh); close(fresh->log_fd); fresh->log_fd=-1; return fresh; }
    atomic_store(&fresh->worker_started,true); atomic_store(&fresh->active,true);
#endif
    return fresh;
}
static bool ec_copy_submit(void *source, struct EcSubmit *out, int32_t *error)
{
    struct iovec local={out,sizeof *out}, remote={source,sizeof *out};
    errno=0; ssize_t n=process_vm_readv(getpid(),&local,1,&remote,1,0);
    *error=n==(ssize_t)sizeof *out ? 0 : (errno ? errno : EFAULT);
    return n==(ssize_t)sizeof *out;
}
static struct EcSlot *ec_claim(struct EcState *s)
{
    pthread_mutex_lock(&s->admission);
    if (!atomic_load(&s->active) || atomic_load(&s->stop) || atomic_load(&s->expired) || ec_now()>=s->deadline_ns) {
        pthread_mutex_unlock(&s->admission); return NULL;
    }
    uint64_t sequence=atomic_fetch_add(&s->seen,1);
    if (sequence>=s->capacity) {
        atomic_fetch_add(&s->record_drops,1); pthread_mutex_unlock(&s->admission); return NULL;
    }
    for (unsigned i=0;i<s->pending_limit;++i) {
        unsigned free_slot=EC_FREE;
        if (atomic_compare_exchange_strong_explicit(&s->slots[i].state,&free_slot,EC_RESERVED,memory_order_acq_rel,memory_order_acquire)) {
            struct EcSlot *slot=&s->slots[i];
            memset(&slot->record,0,sizeof slot->record); slot->duplicate_fd=-1; slot->record.sequence=sequence;
            uint64_t count=atomic_fetch_add(&s->pending,1)+1, peak=atomic_load(&s->peak_pending);
            while (count>peak && !atomic_compare_exchange_weak(&s->peak_pending,&peak,count)) {}
            pthread_mutex_unlock(&s->admission); return slot;
        }
    }
    atomic_fetch_add(&s->pending_drops,1); pthread_mutex_unlock(&s->admission); return NULL;
}
int drmCommandWriteRead(int fd, unsigned long command, void *data, unsigned long size)
{
    int incoming_errno=errno;
    pthread_once(&ec_resolver,ec_resolve);
    if (!ec_real) { errno=ENOSYS; return -1; }
    if (command!=EC_GEM_SUBMIT || size!=sizeof(struct EcSubmit) || !data) {
        errno=incoming_errno; return ec_real(fd,command,data,size);
    }
    uint64_t intercept=ec_now(); struct EcState *s=ec_get_state(); struct EcSlot *slot=NULL;
    if (s) slot=ec_claim(s);
    if (!slot) { errno=incoming_errno; return ec_real(fd,command,data,size); }
    struct EcRecord *r=&slot->record;
    r->intercept_ns=intercept; r->pid=getpid(); r->tid=(int32_t)syscall(SYS_gettid); r->drm_fd=fd;
    r->entry_ns=ec_now(); errno=incoming_errno;
    int result=ec_real(fd,command,data,size), actual_errno=errno;
    r->exit_ns=ec_now(); r->submit_result=result; r->submit_errno=actual_errno;
    struct EcSubmit output={0};
    if (result) { r->status=EC_SUBMIT_FAILED; atomic_fetch_add(&s->submit_failed,1); }
    else if (!ec_copy_submit(data,&output,&r->copy_errno)) {
        r->status=EC_INVALID_METADATA; atomic_fetch_add(&s->invalid_metadata,1);
    } else {
        r->fence=output.fence; r->pipe=output.pipe; r->flags=output.flags;
        r->stream_size=output.stream_size; r->nr_bos=output.nr_bos;
        r->dup_begin_ns=ec_now(); errno=0; slot->duplicate_fd=ec_dup(fd); r->dup_errno=errno; r->dup_end_ns=ec_now();
        if (slot->duplicate_fd<0) { r->status=EC_DUP_FAILED; atomic_fetch_add(&s->dup_failures,1); }
        else atomic_fetch_add(&s->dup_opened,1);
    }
    r->enqueue_ns=ec_now();
    atomic_store_explicit(&slot->state,r->status ? EC_TERMINAL : EC_PENDING,memory_order_release);
    errno=actual_errno; return result;
}
__attribute__((destructor)) static void ec_shutdown(void)
{
    int saved=errno; struct EcState *s=atomic_load(&ec_state);
    if (s && s->pid==getpid() && atomic_load(&s->worker_started)) {
        atomic_store(&s->stop,true); pthread_join(s->worker,NULL); atomic_store(&s->worker_started,false);
    }
    errno=saved;
}
