#define _GNU_SOURCE
#include "coverage-abi.h"
#include <assert.h>
#include <dlfcn.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
/* These are libepoxy's actual exported DATA symbols, exactly what its public
 * glFoo/eglFoo header macros call. The installed libepoxy remains DT_NEEDED. */
extern void (*epoxy_glViewport)(GLint,GLint,GLsizei,GLsizei);
extern void (*epoxy_glScissor)(GLint,GLint,GLsizei,GLsizei);
extern void (*epoxy_glEnable)(GLenum);
extern void (*epoxy_glDisable)(GLenum);
extern void (*epoxy_glUseProgram)(GLuint);
extern void (*epoxy_glActiveTexture)(GLenum);
extern void (*epoxy_glBindTexture)(GLenum,GLuint);
extern void (*epoxy_glBindFramebuffer)(GLenum,GLuint);
extern void (*epoxy_glDrawArrays)(GLenum,GLint,GLsizei);
extern void (*epoxy_glDrawElements)(GLenum,GLsizei,GLenum,const void *);
extern EGLContext (*epoxy_eglCreateContext)(EGLDisplay,EGLConfig,EGLContext,const EGLint *);
extern EGLBoolean (*epoxy_eglDestroyContext)(EGLDisplay,EGLContext);
extern EGLBoolean (*epoxy_eglMakeCurrent)(EGLDisplay,EGLSurface,EGLSurface,EGLContext);
extern EGLProc (*epoxy_eglGetProcAddress)(const char *);

static void *symbol(void *handle,const char *name)
{ void *p=dlsym(handle,name);if(!p){fprintf(stderr,"missing %s\n",name);abort();}return p; }
static void check_alias(const char *function,const char *alias)
{
    void *target=symbol(RTLD_DEFAULT,function),*data=symbol(RTLD_DEFAULT,alias),*actual=NULL;
    memcpy(&actual,data,sizeof actual);assert(actual==target);
}
#define LOAD(type,var,handle,name) type var; do {void *p=symbol(handle,name);_Static_assert(sizeof p==sizeof var,"POSIX pointer ABI");memcpy(&var,&p,sizeof var);} while(0)
int main(void)
{
    void *egl=dlopen("libEGL.so.1",RTLD_NOW|RTLD_LOCAL),*gles=dlopen("libGLESv2.so.2",RTLD_NOW|RTLD_LOCAL);
    void *epoxy=dlopen("libepoxy.so.0",RTLD_NOW|RTLD_LOCAL);assert(egl&&gles&&epoxy);
    typedef const struct WmFakeGL *(*GetGL)(void);typedef const struct WmFakeEGL *(*GetEGL)(void);
    LOAD(GetGL,get_gl,gles,"wm_fake_gl_state");LOAD(GetEGL,get_egl,egl,"wm_fake_egl_state");
    const struct WmFakeGL *gl=get_gl();const struct WmFakeEGL *eg=get_egl();
    check_alias("glViewport","epoxy_glViewport");check_alias("eglMakeCurrent","epoxy_eglMakeCurrent");
    /* Explicit lookup on the real epoxy DSO must expose a different data slot;
     * application references above must resolve to the preload's slots. */
    assert(symbol(epoxy,"epoxy_glViewport")!=symbol(RTLD_DEFAULT,"epoxy_glViewport"));
    EGLDisplay display=(void *)(uintptr_t)0x101;EGLSurface draw=(void *)(uintptr_t)0x202,read=(void *)(uintptr_t)0x303;
    const EGLint attrs[]={0x3098,2,0x3038};
    EGLContext a=epoxy_eglCreateContext(display,NULL,NULL,attrs);assert((uintptr_t)a==0x1100&&errno==EAGAIN);
    EGLContext b=epoxy_eglCreateContext(display,NULL,a,attrs);assert((uintptr_t)b==0x1200&&errno==EAGAIN);
    errno=EBUSY;assert(epoxy_eglMakeCurrent(display,draw,read,a)==1&&errno==ERANGE);
    assert(eg->current_incoming_errno==EBUSY&&eg->last_context==(uintptr_t)a);
    for(int i=0;i<2;++i){errno=EDOM;epoxy_glViewport(3+i,7,1080,1920);assert(errno==E2BIG&&gl->viewport_incoming_errno==EDOM);check_alias("glViewport","epoxy_glViewport");}
    assert(gl->viewport_calls==2&&gl->viewport[0]==4&&gl->viewport[2]==1080&&gl->viewport[3]==1920);
    epoxy_glScissor(11,13,900,1700);epoxy_glEnable(0x0c11);epoxy_glUseProgram(77);
    epoxy_glActiveTexture(0x84c1);epoxy_glBindTexture(0x8d65,19);epoxy_glBindFramebuffer(0x8d40,23);
    errno=EDOM;epoxy_glDrawArrays(4,1,6);assert(errno==ENOTTY&&gl->arrays_incoming_errno==EDOM);
    /* Invalid binding is rejected by the fake provider; subsequent draw still
     * belongs to context A in metadata, without querying any GL/EGL state. */
    assert(!epoxy_eglMakeCurrent(display,draw,read,(void *)(uintptr_t)0xbad)&&errno==EACCES);
    epoxy_glDrawArrays(4,2,9);
    assert(epoxy_eglMakeCurrent(display,draw,read,b)==1);epoxy_glViewport(0,0,640,480);
    epoxy_glDrawElements(4,6,0x1403,(const void *)(uintptr_t)0x12345678);
    assert(errno==EOVERFLOW&&gl->elements_indices==0x12345678&&gl->elements_count==6);
    assert(epoxy_eglMakeCurrent(display,draw,read,a)==1);epoxy_glDrawArrays(4,0,3);
    /* Repeated provider-resolution calls must stay wrapped, while unknown or
     * unsupported names preserve the real provider's exact result. */
    typedef void (*Viewport)(GLint,GLint,GLsizei,GLsizei);typedef void (*DrawArrays)(GLenum,GLint,GLsizei);
    EGLProc p=epoxy_eglGetProcAddress("glViewport");assert(p);Viewport viewport;memcpy(&viewport,&p,sizeof viewport);
    p=epoxy_eglGetProcAddress("glViewport");Viewport again;memcpy(&again,&p,sizeof again);assert(viewport==again&&viewport==epoxy_glViewport);
    viewport(1,2,1080,1920);again(5,6,1080,1920);
    p=epoxy_eglGetProcAddress("glDrawArrays");DrawArrays arrays;memcpy(&arrays,&p,sizeof arrays);assert(arrays==epoxy_glDrawArrays);arrays(4,4,12);
    assert(epoxy_eglGetProcAddress("glUnsupportedWmProbe")==NULL);
    p=epoxy_eglGetProcAddress("wmFakeUnwrapped");EGLProc expected;void *q=symbol(egl,"wmFakeUnwrapped");memcpy(&expected,&q,sizeof expected);assert(p==expected);p();assert(eg->unwrapped_calls==1&&errno==EALREADY);
    typedef void (*ViewportFn)(GLint,GLint,GLsizei,GLsizei);LOAD(ViewportFn,direct,RTLD_DEFAULT,"glViewport");direct(9,10,1080,1920);
    assert(gl->viewport_calls==6&&gl->arrays_calls==4&&gl->elements_calls==1);
    assert(gl->arrays_mode==4&&gl->arrays_first==4&&gl->arrays_count==12&&gl->program==77);
    assert(gl->texture_target==0x8d65&&gl->texture==19&&gl->framebuffer_target==0x8d40&&gl->framebuffer==23);
    epoxy_glDisable(0x0c11);assert(gl->disable_calls==1&&gl->last_disable==0x0c11);
    check_alias("glViewport","epoxy_glViewport");check_alias("glDrawArrays","epoxy_glDrawArrays");
    assert(epoxy_eglMakeCurrent(display,NULL,NULL,NULL)==1);
    assert(epoxy_eglDestroyContext(display,a)==1&&errno==EINPROGRESS);assert(epoxy_eglDestroyContext(display,b)==1);
    printf("{\"coverage\":\"actual-libepoxy-data-symbols-and-egl-proc-address\",\"fake_providers_only\":true,\"viewport_calls\":%u,\"draw_arrays_calls\":%u,\"draw_elements_calls\":%u,\"contexts_created\":%u,\"contexts_destroyed\":%u,\"failed_make_current_preserved\":true,\"errno_forwarding\":true}\n",gl->viewport_calls,gl->arrays_calls,gl->elements_calls,eg->create_calls,eg->destroy_calls);
    return 0;
}
