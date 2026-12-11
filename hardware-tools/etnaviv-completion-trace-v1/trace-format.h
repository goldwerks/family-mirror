#ifndef MIRROR_ETNAVIV_COMPLETION_FORMAT_H
#define MIRROR_ETNAVIV_COMPLETION_FORMAT_H
#include <stdint.h>
#define EC_VERSION 1
/* Native little-endian Linux/aarch64 ABI. No pointers, commands or pixels. */
struct EcHeader {
    char magic[8];
    uint32_t version, header_size, record_size, pid;
    uint32_t capacity, pending_limit, poll_us, duration_ms;
    uint64_t started_ns, deadline_ns, updated_ns;
    uint64_t seen, record_drops, pending_drops, dup_failures, query_errors;
    uint64_t completed, bounded, ready_first, deadline_canceled, stop_canceled;
    uint64_t invalid_metadata, submit_failed, io_error, peak_pending;
    uint64_t dup_opened, dup_closed, written;
};
enum EcStatus {
    EC_BOUNDED = 1, EC_READY_FIRST = 2, EC_QUERY_ERROR = 3,
    EC_DUP_FAILED = 4, EC_INVALID_METADATA = 5, EC_SUBMIT_FAILED = 6,
    EC_DEADLINE = 7, EC_STOPPED = 8
};
struct EcRecord {
    uint64_t sequence, intercept_ns, entry_ns, exit_ns, enqueue_ns;
    uint64_t dup_begin_ns, dup_end_ns, first_poll_begin_ns, first_poll_end_ns;
    uint64_t last_busy_begin_ns, last_busy_end_ns, ready_begin_ns, ready_end_ns;
    uint64_t final_ns, poll_count, busy_count, poll_total_ns, max_poll_ns;
    uint64_t max_poll_gap_ns, previous_poll_end_ns;
    int32_t pid, tid, drm_fd;
    uint32_t fence, pipe, flags, stream_size, nr_bos;
    int32_t submit_result, submit_errno, copy_errno, dup_errno;
    int32_t query_result, query_errno;
    uint32_t status, reserved;
};
_Static_assert(sizeof(struct EcHeader) == 200, "completion header ABI");
_Static_assert(sizeof(struct EcRecord) == 224, "completion record ABI");
#endif
