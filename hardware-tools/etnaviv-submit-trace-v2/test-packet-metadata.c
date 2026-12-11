#define _GNU_SOURCE
#include "packet-metadata.h"
#include <stdio.h>
#include <stdlib.h>
#define CHECK(x) do { if(!(x)) { fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x); exit(1); } } while(0)
static uint32_t stream[ET_PACKET_MAX_BYTES/4];
static unsigned used;
static void load(uint32_t reg, uint32_t value)
{
    stream[used++]=VIV_FE_LOAD_STATE_HEADER_OP_LOAD_STATE|VIV_FE_LOAD_STATE_HEADER_COUNT(1)|VIV_FE_LOAD_STATE_HEADER_OFFSET(reg/4);
    stream[used++]=value;
}
static struct EtPacketMetadata parse(void)
{
    struct EtPacketMetadata m={0};
    et_capture_packet_metadata((uintptr_t)stream,used*4,&m);
    CHECK(m.read_begin_ns<=m.read_end_ns && m.parse_begin_ns<=m.parse_end_ns);
    return m;
}
int main(void)
{
    struct EtPacketMetadata m;
    /* Normal format/stride/window/clear writes, followed by a kicker. */
    load(VIVS_RS_CONFIG,VIVS_RS_CONFIG_SOURCE_FORMAT(5)|VIVS_RS_CONFIG_DEST_FORMAT(6)|VIVS_RS_CONFIG_SOURCE_TILED|VIVS_RS_CONFIG_DEST_TILED|VIVS_RS_CONFIG_DOWNSAMPLE_X|VIVS_RS_CONFIG_FLIP);
    load(VIVS_RS_SOURCE_STRIDE,4352|VIVS_RS_SOURCE_STRIDE_TILING|VIVS_RS_SOURCE_STRIDE_TS_MODE(1));
    load(VIVS_RS_DEST_STRIDE,4352|VIVS_RS_DEST_STRIDE_MULTI|VIVS_RS_DEST_STRIDE_SUPER_TILED_NEW);
    load(VIVS_RS_WINDOW_SIZE,VIVS_RS_WINDOW_SIZE_WIDTH(1088)|VIVS_RS_WINDOW_SIZE_HEIGHT(1920));
    load(VIVS_RS_CLEAR_CONTROL,VIVS_RS_CLEAR_CONTROL_MODE_ENABLED4|0x00ff);
    load(VIVS_RS_KICKER,0xbadabeeb);
    m=parse();
    CHECK(m.status==1 && m.rs_kicker==1 && m.rs_detail_count==1 && m.load_state_packets==6);
    CHECK(m.rs_details[0].known_mask==31 && m.rs_details[0].width==1088 && m.rs_details[0].height==1920);
    CHECK(m.rs_details[0].source_format==5 && m.rs_details[0].destination_format==6);
    CHECK(m.rs_details[0].source_stride==4352 && m.rs_details[0].destination_stride==4352);
    CHECK(m.rs_details[0].source_layout_flags==9 && m.rs_details[0].destination_layout_flags==6);
    CHECK(m.rs_details[0].config_flags==39 && m.rs_details[0].clear_mode==2 && m.rs_details[0].clear_bits==0xff);
    /* State is not inherited between streams; inplace writes are distinct. */
    used=0; load(VIVS_RS_KICKER_INPLACE,0); m=parse();
    CHECK(m.status==1 && m.rs_inplace_kicker==1 && !m.rs_kicker && m.rs_details[0].known_mask==0 && m.rs_details[0].kind==2);
    /* Payload words that resemble draw opcodes must never become packets. */
    used=0; stream[used++]=(1u<<27)|(3u<<16)|(0x2000u/4);
    stream[used++]=5u<<27; stream[used++]=6u<<27; stream[used++]=12u<<27;
    m=parse(); CHECK(m.packet_count==1 && m.load_state_values==3 && !m.draw_primitives && !m.draw_indexed && !m.draw_instanced);
    /* Every permitted fixed packet length and draw kind. */
    used=0;
    const unsigned ops[]={3,9,5,6,12}, lengths[]={2,2,4,6,4};
    for(unsigned i=0;i<5;++i) { stream[used]=ops[i]<<27; memset(stream+used+1,0,(lengths[i]-1)*4); used+=lengths[i]; }
    m=parse(); CHECK(m.status==1 && m.packet_count==5 && m.nop==1 && m.stall==1 && m.draw_primitives==1 && m.draw_indexed==1 && m.draw_instanced==1);
    /* DRAW_2D uses bits8..15, with zero meaning256. */
    used=514; memset(stream,0,used*4); stream[0]=4u<<27; m=parse(); CHECK(m.status==1 && m.draw_2d==1 && m.words_parsed==514);
    used=6; memset(stream,0,used*4); stream[0]=(4u<<27)|(2u<<8)|(0x7ffu<<16); m=parse(); CHECK(m.status==1 && m.draw_2d==1);
    /* Stop at unknowns, LINK/CALL, and truncation instead of resynchronizing. */
    used=4; stream[0]=3u<<27; stream[1]=0; stream[2]=8u<<27; stream[3]=5u<<27;
    m=parse(); CHECK(m.status==5 && m.unknown_opcode==8 && m.words_parsed==2 && m.packet_count==1 && !m.draw_primitives);
    used=2; stream[0]=6u<<27; stream[1]=0; m=parse(); CHECK(m.status==4 && m.words_parsed==0);
    stream[0]=(1u<<27)|(3u<<16); m=parse(); CHECK(m.status==4 && !m.load_state_packets);
    /* LOAD_STATE zero count is one aligned two-word packet, as kernel parser. */
    stream[0]=1u<<27; stream[1]=5u<<27; m=parse(); CHECK(m.status==1 && m.load_state_packets==1 && !m.load_state_values && !m.draw_primitives);
    /* Bound details without losing total kicker counts; known zero is known. */
    used=0; load(VIVS_RS_CONFIG,0); load(VIVS_RS_CLEAR_CONTROL,0);
    for(unsigned i=0;i<20;++i) load(VIVS_RS_KICKER,0);
    m=parse(); CHECK(m.rs_kicker==20 && m.rs_detail_count==16 && m.rs_detail_dropped==4);
    CHECK(m.rs_details[0].known_mask==17 && m.rs_details[0].source_format==0 && m.rs_details[0].clear_mode==0);
    /* FIXP format writes invalidate known state rather than inventing values. */
    used=0; load(VIVS_RS_CONFIG,0); load(VIVS_RS_CONFIG,0); stream[2]|=VIV_FE_LOAD_STATE_HEADER_FIXP;
    load(VIVS_RS_KICKER,0); m=parse(); CHECK(m.fixed_point_rs_writes==1 && !(m.rs_details[0].known_mask&1));
    /* Read bounds, invalid pointer, and the maximum64KiB stream. */
    memset(&m,0,sizeof m); et_capture_packet_metadata(1,4,&m); CHECK(m.status==3 && m.copy_errno==EFAULT);
    memset(&m,0,sizeof m); et_capture_packet_metadata((uintptr_t)stream,65540,&m); CHECK(m.status==2 && !m.read_begin_ns);
    memset(&m,0,sizeof m); et_capture_packet_metadata((uintptr_t)stream,3,&m); CHECK(m.status==2);
    used=ET_PACKET_MAX_BYTES/4; for(unsigned i=0;i<used;i+=2) {stream[i]=3u<<27;stream[i+1]=0;}
    m=parse(); CHECK(m.status==1 && m.nop==8192 && m.copied_bytes==65536);
    puts("PASS: packet whitelist, lengths, LOAD_STATE payload isolation, RS known/unknown/zero state, FIXP, caps, no-inheritance, safe reads");
    return 0;
}
