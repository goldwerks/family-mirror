/* Pure CPU provenance fixtures. No EGL, GL, display, or device access. */
#include "opaque-tracker.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>

static struct OtState state;
static unsigned tests;
static struct OtContext *base(void) {
    memset(&state, 0, sizeof state);
    ot_create_context(&state, 1, 2, 0);
    struct OtContext *c = ot_context(&state, 1, 2, 0);
    assert(c && c->alive && c->unit_known && c->unit == 0);
    ot_import(&state, 1, 3, true);
    ot_generate(&state, c, 17);
    ot_bind(&state, c, 0xde1, 17);
    ot_associate(&state, c, 0xde1, 3);
    assert(ot_proven(&state, c, 17, NULL));
    return c;
}
static void positive_share(void) {
    struct OtContext *c = base();
    ot_create_context(&state, 1, 4, 2);
    struct OtContext *shared = ot_context(&state, 1, 4, 0);
    assert(shared->group == c->group && ot_proven(&state, shared, 17, NULL));
    ot_create_context(&state, 1, 5, 0);
    assert(!ot_proven(&state, ot_context(&state, 1, 5, 0), 17, NULL));
}
static void opaque_required(void) {
    struct OtContext *c = base();
    ot_import(&state, 1, 8, false);
    ot_associate(&state, c, 0xde1, 8);
    assert(!ot_proven(&state, c, 17, NULL));
    ot_associate(&state, c, 0xde1, 3);
    assert(ot_proven(&state, c, 17, NULL));
    ot_associate(&state, c, 0xde1, 999);
    assert(!ot_proven(&state, c, 17, NULL));
}
static void generated_required(void) {
    struct OtContext *c = base();
    ot_bind(&state, c, 0xde1, 88);
    ot_associate(&state, c, 0xde1, 3);
    assert(!ot_proven(&state, c, 88, NULL));
    assert(!ot_proven(&state, c, 17, NULL)); /* unidentified mutation revokes group */
}
static void unknown_unit_replacement(void) {
    struct OtContext *c = base();
    ot_active_unit(c, 0x84c1);
    assert(!c->unit_known);
    assert(!ot_proven(&state, c, 17, NULL));
    ot_active_unit(c, 0x84c0);
    assert(ot_proven(&state, c, 17, NULL)); /* no mutation occurred */
    ot_active_unit(c, 0x84c1);
    ot_revoke(&state, c, 0xde1);
    ot_active_unit(c, 0x84c0);
    assert(!ot_proven(&state, c, 17, NULL));
    ot_associate(&state, c, 0xde1, 3);
    assert(ot_proven(&state, c, 17, NULL));
    ot_active_unit(c, 0xffffffffU);
    ot_associate(&state, c, 0xde1, 3);
    ot_active_unit(c, 0x84c0);
    assert(!ot_proven(&state, c, 17, NULL));
}
static void unknown_binding_replacement(void) {
    struct OtContext *c = base();
    ot_bind(&state, c, 0xde1, 999);
    assert(!c->binding_known[0]);
    ot_revoke(&state, c, 0xde1);
    ot_bind(&state, c, 0xde1, 17);
    assert(!ot_proven(&state, c, 17, NULL));
}
static void unknown_context_mutations(void) {
    struct OtContext *c = base();
    ot_revoke(&state, NULL, 0xde1);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
    c = base(); ot_associate(&state, NULL, 0xde1, 3);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
    c = base(); ot_delete_texture(&state, NULL, 17);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
}
static void unknown_share_mutations(void) {
    struct OtContext *c = base();
    ot_create_context(&state, 1, 9, 999);
    struct OtContext *unknown = ot_context(&state, 1, 9, 0);
    assert(unknown && !unknown->group && !ot_proven(&state, unknown, 17, NULL));
    ot_revoke(&state, unknown, 0xde1);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
}
static void storage_replacement(void) {
    struct OtContext *c = base();
    ot_revoke(&state, c, 0xde1);
    assert(!ot_proven(&state, c, 17, NULL));
    ot_associate(&state, c, 0xde1, 3);
    assert(ot_proven(&state, c, 17, NULL));
}
static void sticky_parameters(void) {
    struct OtContext *c = base();
    ot_taint_parameters(&state, c, 0xde1);
    assert(!ot_proven(&state, c, 17, NULL));
    ot_associate(&state, c, 0xde1, 3);
    assert(!ot_proven(&state, c, 17, NULL)); /* image binding does not reset swizzle */
    ot_delete_texture(&state, c, 17); ot_generate(&state, c, 17);
    ot_bind(&state, c, 0xde1, 17); ot_associate(&state, c, 0xde1, 3);
    assert(ot_proven(&state, c, 17, NULL)); /* new object has default parameters */
    ot_generate(&state, c, 99); ot_bind(&state, c, 0xde1, 99);
    ot_taint_parameters(&state, c, 0xde1);
    assert(ot_proven(&state, c, 17, NULL)); /* a known other texture is independent */
}
static void unknown_parameter_state(void) {
    struct OtContext *c = base();
    ot_active_unit(c, 0x84c1); ot_taint_parameters(&state, c, 0xde1);
    ot_active_unit(c, 0x84c0); ot_associate(&state, c, 0xde1, 3);
    assert(!ot_proven(&state, c, 17, NULL));
    c = base(); ot_bind(&state, c, 0xde1, 999);
    ot_taint_parameters(&state, c, 0xde1);
    ot_bind(&state, c, 0xde1, 17); ot_associate(&state, c, 0xde1, 3);
    assert(!ot_proven(&state, c, 17, NULL));
    c = base(); ot_taint_parameters(&state, NULL, 0xde1);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
    c = base(); ot_create_context(&state, 1, 9, 999);
    ot_taint_parameters(&state, ot_context(&state, 1, 9, 0), 0xde1);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
}
static void image_reuse(void) {
    struct OtContext *c = base();
    uint64_t image_generation = ot_image(&state, 1, 3)->generation;
    ot_destroy_image(&state, 1, 3);
    assert(!ot_proven(&state, c, 17, NULL));
    ot_import(&state, 1, 3, true);
    assert(ot_image(&state, 1, 3)->generation != image_generation);
    assert(!ot_proven(&state, c, 17, NULL));
    ot_associate(&state, c, 0xde1, 3);
    assert(ot_proven(&state, c, 17, NULL));
}
static void texture_reuse(void) {
    struct OtContext *c = base(); uint64_t old_generation = 0, new_generation = 0;
    assert(ot_proven(&state, c, 17, &old_generation));
    ot_delete_texture(&state, c, 17);
    assert(!ot_proven(&state, c, 17, NULL));
    ot_generate(&state, c, 17); ot_bind(&state, c, 0xde1, 17);
    assert(!ot_proven(&state, c, 17, NULL));
    ot_associate(&state, c, 0xde1, 3);
    assert(ot_proven(&state, c, 17, &new_generation) && old_generation != new_generation);
}
static void context_reuse(void) {
    struct OtContext *c = base(); uint64_t generation = c->generation;
    ot_destroy_context(&state, 1, 2);
    assert(!ot_context(&state, 1, 2, generation));
    ot_create_context(&state, 1, 2, 0);
    c = ot_context(&state, 1, 2, 0);
    assert(c && c->generation != generation && !ot_context(&state, 1, 2, generation));
    assert(!ot_proven(&state, c, 17, NULL));
}
static void shared_lifetime(void) {
    base(); ot_create_context(&state, 1, 4, 2);
    struct OtContext *shared = ot_context(&state, 1, 4, 0);
    ot_destroy_context(&state, 1, 2);
    assert(ot_proven(&state, shared, 17, NULL));
    ot_destroy_context(&state, 1, 4);
    assert(!ot_proven(&state, shared, 17, NULL));
}
static void display_identity(void) {
    base(); ot_create_context(&state, 8, 2, 0);
    struct OtContext *other = ot_context(&state, 8, 2, 0);
    ot_generate(&state, other, 17); ot_bind(&state, other, 0xde1, 17);
    ot_associate(&state, other, 0xde1, 3);
    assert(!ot_proven(&state, other, 17, NULL));
    ot_import(&state, 8, 3, true); ot_associate(&state, other, 0xde1, 3);
    assert(ot_proven(&state, other, 17, NULL));
    ot_destroy_image(&state, 1, 3);
    assert(ot_proven(&state, other, 17, NULL));
}
static void duplicate_identities(void) {
    struct OtContext *c = base(); ot_generate(&state, c, 17);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
    c = base(); ot_import(&state, 1, 3, true);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
    c = base(); ot_create_context(&state, 1, 2, 0);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
}
static void table_exhaustion(void) {
    struct OtContext *c = base();
    for (unsigned i=1; i<OT_CONTEXTS; ++i) ot_create_context(&state, 1, 100+i, 0);
    assert(!state.failed); ot_create_context(&state, 1, 10000, 0);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
    c = base();
    for (unsigned i=1; i<OT_IMAGES; ++i) ot_import(&state, 1, 100+i, true);
    assert(!state.failed); ot_import(&state, 1, 10000, true);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
    c = base();
    for (unsigned i=1; i<OT_TEXTURES; ++i) ot_generate(&state, c, 100+i);
    assert(!state.failed); ot_generate(&state, c, 10000);
    assert(state.failed && !ot_proven(&state, c, 17, NULL));
}
static void reusable_slots(void) {
    struct OtContext *c = base();
    for (unsigned i=0; i<OT_TEXTURES*2; ++i) {
        ot_generate(&state, c, 99); ot_delete_texture(&state, c, 99);
    }
    assert(!state.failed && ot_proven(&state, c, 17, NULL));
}
static void geometry(void) {
    const double identity[6]={1,0,0,1,0,0}, surface[4]={1,1,0,0};
    double changed[6];
#define GEO(type,scale,x,y,w,h,ws,ww,wh,m,t,g,ok,contained,count) \
    ot_native_geometry(type,scale,x,y,w,h,ws,ww,wh,m,t,g,ok,contained,count)
#define VALID GEO(0x1702,1,0,0,1080,1920,1,1080,1920,identity,surface,surface,true,true,1)
    assert(VALID);
    assert(!GEO(0x8d41,1,0,0,1080,1920,1,1080,1920,identity,surface,surface,true,true,1));
    assert(!GEO(0x1702,2,0,0,1080,1920,1,1080,1920,identity,surface,surface,true,true,1));
    assert(!GEO(0x1702,1,1,0,1080,1920,1,1080,1920,identity,surface,surface,true,true,1));
    assert(!GEO(0x1702,1,0,1,1080,1920,1,1080,1920,identity,surface,surface,true,true,1));
    assert(!GEO(0x1702,1,0,0,1079,1920,1,1080,1920,identity,surface,surface,true,true,1));
    assert(!GEO(0x1702,1,0,0,1080,1919,1,1080,1920,identity,surface,surface,true,true,1));
    assert(!GEO(0x1702,1,0,0,1080,1920,2,1080,1920,identity,surface,surface,true,true,1));
    assert(!GEO(0x1702,1,0,0,1080,1920,1,1081,1920,identity,surface,surface,true,true,1));
    assert(!GEO(0x1702,1,0,0,1080,1920,1,1080,1921,identity,surface,surface,true,true,1));
    for (unsigned i=0;i<6;++i) {
        memcpy(changed,identity,sizeof changed); changed[i]+=0.25;
        assert(!GEO(0x1702,1,0,0,1080,1920,1,1080,1920,changed,surface,surface,true,true,1));
    }
    memcpy(changed,identity,sizeof changed); changed[0]=NAN;
    assert(!GEO(0x1702,1,0,0,1080,1920,1,1080,1920,changed,surface,surface,true,true,1));
    for (unsigned i=0;i<4;++i) {
        double altered[4]; memcpy(altered,surface,sizeof altered); altered[i]+=0.25;
        assert(!GEO(0x1702,1,0,0,1080,1920,1,1080,1920,identity,altered,surface,true,true,1));
        assert(!GEO(0x1702,1,0,0,1080,1920,1,1080,1920,identity,surface,altered,true,true,1));
    }
    assert(!GEO(0x1702,1,0,0,1080,1920,1,1080,1920,identity,surface,surface,false,true,1));
    assert(!GEO(0x1702,1,0,0,1080,1920,1,1080,1920,identity,surface,surface,true,false,1));
    assert(!GEO(0x1702,1,0,0,1080,1920,1,1080,1920,identity,surface,surface,true,true,0));
    assert(!GEO(0x1702,1,0,0,1080,1920,1,1080,1920,identity,surface,surface,true,true,65));
}
static void exact_callsite(void) {
    assert(ot_callsite(281568,3548,3224,1));
    assert(ot_callsite(281568,3548,3292,2));
    assert(!ot_callsite(281569,3548,3224,1));
    assert(!ot_callsite(281568,3547,3224,1));
    assert(!ot_callsite(281568,3548,3225,1));
    assert(!ot_callsite(281568,3548,3224,2));
    assert(!ot_callsite(281568,3548,3292,1));
    assert(!ot_callsite(281568,3548,3292,3));
}
#define RUN(test) do { test(); ++tests; puts("PASS " #test); } while (0)
int main(void) {
    RUN(positive_share); RUN(opaque_required); RUN(generated_required);
    RUN(unknown_unit_replacement); RUN(unknown_binding_replacement);
    RUN(unknown_context_mutations); RUN(unknown_share_mutations); RUN(storage_replacement);
    RUN(sticky_parameters); RUN(unknown_parameter_state);
    RUN(image_reuse); RUN(texture_reuse); RUN(context_reuse); RUN(shared_lifetime);
    RUN(display_identity); RUN(duplicate_identities); RUN(table_exhaustion);
    RUN(reusable_slots); RUN(geometry); RUN(exact_callsite);
    printf("%u pure tracker fixture groups passed\n",tests);
    return 0;
}
