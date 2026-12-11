#ifndef MIRROR_ETNAVIV_TRACE_FORMAT_H
#define MIRROR_ETNAVIV_TRACE_FORMAT_H
#include <stdint.h>

#define ET_TRACE_VERSION 2
#define ET_TRACE_MAX_COMPONENTS 8
#define ET_TRACE_MAX_RS_DETAILS 16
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
struct EtRsDetail {
    uint32_t word_offset, known_mask, kind, event_flags;
    uint32_t width, height, source_format, destination_format;
    uint32_t source_stride, destination_stride, clear_mode, clear_bits;
    uint32_t config_flags, source_layout_flags, destination_layout_flags, reserved;
};
/* known_mask: config1, src_stride2, dst_stride4, window8, clear16.
 * kind: regular kicker1, inplace kicker2. event_flags bit0: FIXP write.
 * config_flags: src_tiled1,dst_tiled2,downsampleX4,Y8,swapRB16,flip32.
 * stride layout flags: tiling1,multi2,super_tiled_new4,source_TS_mode8.
 */
struct EtPacketMetadata {
    uint64_t read_begin_ns, read_end_ns, parse_begin_ns, parse_end_ns;
    uint32_t status, copy_errno, stream_bytes, copied_bytes, words_parsed, stop_word;
    uint32_t unknown_opcode, packet_count, load_state_packets, load_state_values;
    uint32_t draw_2d, draw_primitives, draw_indexed, draw_instanced, nop, stall;
    uint32_t rs_kicker, rs_inplace_kicker, rs_detail_count, rs_detail_dropped;
    uint32_t fixed_point_rs_writes, reserved;
    struct EtRsDetail rs_details[ET_TRACE_MAX_RS_DETAILS];
};
/* status: 0=not attempted,1=complete,2=bounds rejected,3=read failed,
 * 4=malformed/truncated packet,5=unknown opcode,6=request stream changed.
 * Counts after a parse failure describe only the valid prefix, not totals.
 */
struct EtTraceRecord {
    uint64_t sequence, intercept_ns, entry_ns, exit_ns;
    int32_t pid, tid, drm_fd, result, result_errno, input_copy_errno, output_copy_errno;
    uint32_t valid_flags; /* bit 0=input fields, bit 1=output fields */
    struct EtSubmitFields input, output;
    struct EtSyncSnapshot initial_file, component_file;
    uint32_t component_count, query_skipped, command_counts_available, reserved;
    struct EtFenceComponent components[ET_TRACE_MAX_COMPONENTS];
    struct EtPacketMetadata packet_metadata;
};
_Static_assert(sizeof(struct EtTraceHeader) == 64, "trace header ABI");
_Static_assert(sizeof(struct EtSubmitFields) == 40, "submit metadata ABI");
_Static_assert(sizeof(struct EtSyncSnapshot) == 72, "sync snapshot ABI");
_Static_assert(sizeof(struct EtFenceComponent) == 80, "component ABI");
_Static_assert(sizeof(struct EtRsDetail) == 64, "RS detail ABI");
_Static_assert(sizeof(struct EtPacketMetadata) == 1144, "packet metadata ABI");
_Static_assert(sizeof(struct EtTraceRecord) == 2088, "trace record ABI");
#endif
