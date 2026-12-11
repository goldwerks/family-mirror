#ifndef MIRROR_ETNAVIV_TRACE_FORMAT_H
#define MIRROR_ETNAVIV_TRACE_FORMAT_H
#include <stdint.h>

#define ET_TRACE_VERSION 1
#define ET_TRACE_MAX_COMPONENTS 8
struct EtTraceHeader {
    char magic[8];
    uint32_t version, header_size, record_size, component_size;
    uint32_t pid, capacity, flush_ms, submit_abi_size;
    uint64_t started_ns, reserved[2];
};
struct EtSubmitFields {
    uint32_t fence, pipe, exec_state, nr_bos, nr_relocs, stream_size, flags, nr_pmrs;
    int32_t fence_fd;
    uint32_t reserved;
};
struct EtSyncSnapshot {
    char name[32];
    int32_t status;
    uint32_t flags, num_fences;
    int32_t result, error;
    uint32_t reserved;
    uint64_t begin_ns, end_ns;
};
struct EtFenceComponent {
    char obj_name[32], driver_name[32];
    int32_t status;
    uint32_t flags;
    uint64_t timestamp_ns;
};
struct EtTraceRecord {
    uint64_t sequence, intercept_ns, entry_ns, exit_ns;
    int32_t pid, tid, drm_fd, result, result_errno, input_copy_errno, output_copy_errno;
    uint32_t valid_flags; /* bit 0=input fields, bit 1=output fields */
    struct EtSubmitFields input, output;
    struct EtSyncSnapshot initial_file, component_file;
    uint32_t component_count, query_skipped, command_counts_available, reserved;
    struct EtFenceComponent components[ET_TRACE_MAX_COMPONENTS];
};
_Static_assert(sizeof(struct EtTraceHeader) == 64, "trace header ABI");
_Static_assert(sizeof(struct EtSubmitFields) == 40, "submit metadata ABI");
_Static_assert(sizeof(struct EtSyncSnapshot) == 72, "sync snapshot ABI");
_Static_assert(sizeof(struct EtFenceComponent) == 80, "component ABI");
_Static_assert(sizeof(struct EtTraceRecord) == 944, "trace record ABI");
#endif
