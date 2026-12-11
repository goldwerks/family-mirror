#ifndef MIRROR_PACKET_METADATA_H
#define MIRROR_PACKET_METADATA_H
#include "trace-format.h"
#include "reference/cmdstream.xml.h"
#include "reference/state_3d.xml.h"
#include <errno.h>
#include <stdbool.h>
#include <stdint.h>
#include <string.h>
#include <sys/uio.h>
#include <time.h>
#include <unistd.h>

#define ET_PACKET_MAX_BYTES 65536u
#define ET_RS_CONFIG_KNOWN 1u
#define ET_RS_SOURCE_KNOWN 2u
#define ET_RS_DEST_KNOWN 4u
#define ET_RS_WINDOW_KNOWN 8u
#define ET_RS_CLEAR_KNOWN 16u
struct EtRsState { uint32_t known, config, source_stride, destination_stride, window, clear; };
static uint64_t et_packet_now_ns(void)
{
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC,&ts)) return 0;
    return (uint64_t)ts.tv_sec*1000000000ULL+(uint64_t)ts.tv_nsec;
}
static uint32_t et_rs_layout_flags(uint32_t stride, bool source)
{
    uint32_t flags=0;
    if(stride & VIVS_RS_SOURCE_STRIDE_TILING) flags|=1;
    if(stride & VIVS_RS_SOURCE_STRIDE_MULTI) flags|=2;
    if(stride & VIVS_RS_SOURCE_STRIDE_SUPER_TILED_NEW) flags|=4;
    if(source && (stride & VIVS_RS_SOURCE_STRIDE_TS_MODE__MASK)) flags|=8;
    return flags;
}
static void et_rs_detail(struct EtPacketMetadata *m, const struct EtRsState *state,
                         uint32_t word_offset, uint32_t kind, bool fixed_point)
{
    if(kind==1) ++m->rs_kicker; else ++m->rs_inplace_kicker;
    if(m->rs_detail_count==ET_TRACE_MAX_RS_DETAILS) { ++m->rs_detail_dropped; return; }
    struct EtRsDetail *out=&m->rs_details[m->rs_detail_count++];
    out->word_offset=word_offset; out->known_mask=state->known;
    out->kind=kind; out->event_flags=fixed_point?1:0;
    if(state->known & ET_RS_CONFIG_KNOWN) {
        out->source_format=(state->config & VIVS_RS_CONFIG_SOURCE_FORMAT__MASK)>>VIVS_RS_CONFIG_SOURCE_FORMAT__SHIFT;
        out->destination_format=(state->config & VIVS_RS_CONFIG_DEST_FORMAT__MASK)>>VIVS_RS_CONFIG_DEST_FORMAT__SHIFT;
        if(state->config & VIVS_RS_CONFIG_SOURCE_TILED) out->config_flags|=1;
        if(state->config & VIVS_RS_CONFIG_DEST_TILED) out->config_flags|=2;
        if(state->config & VIVS_RS_CONFIG_DOWNSAMPLE_X) out->config_flags|=4;
        if(state->config & VIVS_RS_CONFIG_DOWNSAMPLE_Y) out->config_flags|=8;
        if(state->config & VIVS_RS_CONFIG_SWAP_RB) out->config_flags|=16;
        if(state->config & VIVS_RS_CONFIG_FLIP) out->config_flags|=32;
    }
    if(state->known & ET_RS_SOURCE_KNOWN) {
        out->source_stride=state->source_stride & VIVS_RS_SOURCE_STRIDE_STRIDE__MASK;
        out->source_layout_flags=et_rs_layout_flags(state->source_stride,true);
    }
    if(state->known & ET_RS_DEST_KNOWN) {
        out->destination_stride=state->destination_stride & VIVS_RS_DEST_STRIDE_STRIDE__MASK;
        out->destination_layout_flags=et_rs_layout_flags(state->destination_stride,false);
    }
    if(state->known & ET_RS_WINDOW_KNOWN) {
        out->width=(state->window & VIVS_RS_WINDOW_SIZE_WIDTH__MASK)>>VIVS_RS_WINDOW_SIZE_WIDTH__SHIFT;
        out->height=(state->window & VIVS_RS_WINDOW_SIZE_HEIGHT__MASK)>>VIVS_RS_WINDOW_SIZE_HEIGHT__SHIFT;
    }
    if(state->known & ET_RS_CLEAR_KNOWN) {
        out->clear_mode=(state->clear & VIVS_RS_CLEAR_CONTROL_MODE__MASK)>>VIVS_RS_CLEAR_CONTROL_MODE__SHIFT;
        out->clear_bits=state->clear & VIVS_RS_CLEAR_CONTROL_BITS__MASK;
    }
}
static void et_rs_write(struct EtPacketMetadata *m, struct EtRsState *state,
                        uint32_t register_offset, uint32_t value, uint32_t word_offset, bool fixed_point)
{
    uint32_t bit=0, *target=NULL;
    switch(register_offset) {
    case VIVS_RS_CONFIG: bit=ET_RS_CONFIG_KNOWN; target=&state->config; break;
    case VIVS_RS_SOURCE_STRIDE: bit=ET_RS_SOURCE_KNOWN; target=&state->source_stride; break;
    case VIVS_RS_DEST_STRIDE: bit=ET_RS_DEST_KNOWN; target=&state->destination_stride; break;
    case VIVS_RS_WINDOW_SIZE: bit=ET_RS_WINDOW_KNOWN; target=&state->window; break;
    case VIVS_RS_CLEAR_CONTROL: bit=ET_RS_CLEAR_KNOWN; target=&state->clear; break;
    case VIVS_RS_KICKER:
    case VIVS_RS_KICKER_INPLACE:
        if(fixed_point) ++m->fixed_point_rs_writes;
        et_rs_detail(m,state,word_offset,register_offset==VIVS_RS_KICKER?1:2,fixed_point);
        return;
    default: return; /* Never log other registers, addresses, colors or shader data. */
    }
    if(fixed_point) { state->known &= ~bit; ++m->fixed_point_rs_writes; return; }
    *target=value; state->known |= bit;
}

static void et_parse_packet_words(const uint32_t *words, uint32_t count, struct EtPacketMetadata *m)
{
    struct EtRsState state={0}; /* No assumed state inherited from previous submits. */
    uint32_t offset=0;
    m->status=1;
    while(offset<count) {
        uint32_t header=words[offset], opcode=header>>27, length=0, values=0;
        if(opcode==1) { values=(header & VIV_FE_LOAD_STATE_HEADER_COUNT__MASK)>>VIV_FE_LOAD_STATE_HEADER_COUNT__SHIFT; length=(1+values+1)&~1u; }
        else if(opcode==4) {
            uint32_t n=(header & VIV_FE_DRAW_2D_HEADER_COUNT__MASK)>>VIV_FE_DRAW_2D_HEADER_COUNT__SHIFT;
            length=2+2*(n?n:256);
        } else if(opcode==5 || opcode==12) length=4;
        else if(opcode==6) length=6;
        else if(opcode==3 || opcode==9) length=2;
        else { m->status=5; m->unknown_opcode=opcode; break; }
        if(length>count-offset) { m->status=4; break; }
        if(opcode==1) {
            uint32_t base=(header & VIV_FE_LOAD_STATE_HEADER_OFFSET__MASK)>>VIV_FE_LOAD_STATE_HEADER_OFFSET__SHIFT;
            if(values>0x10000u-base) { m->status=4; break; }
            bool fixed_point=(header & VIV_FE_LOAD_STATE_HEADER_FIXP)!=0;
            ++m->load_state_packets;
            m->load_state_values+=values;
            for(uint32_t i=0;i<values;++i)
                et_rs_write(m,&state,(base+i)*4,words[offset+1+i],offset+1+i,fixed_point);
        } else if(opcode==4) ++m->draw_2d;
        else if(opcode==5) ++m->draw_primitives;
        else if(opcode==6) ++m->draw_indexed;
        else if(opcode==12) ++m->draw_instanced;
        else if(opcode==3) ++m->nop;
        else if(opcode==9) ++m->stall;
        ++m->packet_count;
        offset+=length;
    }
    m->words_parsed=offset;
    m->stop_word=offset;
}
static void et_capture_packet_metadata(uint64_t address, uint32_t size, struct EtPacketMetadata *m)
{
    m->stream_bytes=size;
    if(size>ET_PACKET_MAX_BYTES || size%4) { m->status=2; return; }
    uint32_t words[ET_PACKET_MAX_BYTES/4];
    struct iovec local={words,size}, remote={(void *)(uintptr_t)address,size};
    m->read_begin_ns=et_packet_now_ns();
    errno=0;
    ssize_t copied=process_vm_readv(getpid(),&local,1,&remote,1,0);
    m->copy_errno=copied==size?0:(errno?errno:EFAULT);
    m->read_end_ns=et_packet_now_ns();
    m->copied_bytes=copied>0?(uint32_t)copied:0;
    if(copied!=size) { m->status=3; return; }
    m->parse_begin_ns=et_packet_now_ns();
    et_parse_packet_words(words,size/4,m);
    m->parse_end_ns=et_packet_now_ns();
}
#endif
