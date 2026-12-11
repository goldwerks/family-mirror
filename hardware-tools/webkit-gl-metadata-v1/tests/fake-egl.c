#define _GNU_SOURCE
#include "coverage-abi.h"
#include <dlfcn.h>
#include <errno.h>
#include <string.h>
static struct WmFakeEGL state;
const struct WmFakeEGL *wm_fake_egl_state(void) { return &state; }
EGLContext eglCreateContext(EGLDisplay display, EGLConfig config, EGLContext share, const EGLint *attributes)
{
    (void)config;(void)attributes; ++state.create_calls;
    state.last_display=(uintptr_t)display;state.last_share=(uintptr_t)share;
    errno=EAGAIN;return (EGLContext)(uintptr_t)(0x1000+0x100*state.create_calls);
}
EGLBoolean eglDestroyContext(EGLDisplay display, EGLContext context)
{
    ++state.destroy_calls;state.last_display=(uintptr_t)display;state.last_context=(uintptr_t)context;
    errno=EINPROGRESS;return 1;
}
EGLBoolean eglMakeCurrent(EGLDisplay display, EGLSurface draw, EGLSurface read, EGLContext context)
{
    state.current_incoming_errno=errno;++state.current_calls;
    state.last_display=(uintptr_t)display;state.last_draw=(uintptr_t)draw;
    state.last_read=(uintptr_t)read;state.last_context=(uintptr_t)context;
    if ((uintptr_t)context==0xbad) { errno=EACCES;return 0; }
    errno=ERANGE;return 1;
}
void wmFakeUnwrapped(void) { ++state.unwrapped_calls;errno=EALREADY; }
EGLProc eglGetProcAddress(const char *name)
{
    ++state.getproc_calls;
    if (!strcmp(name,"wmFakeUnwrapped")) return wmFakeUnwrapped;
    if (!strcmp(name,"glViewport") || !strcmp(name,"glDrawArrays") || !strcmp(name,"glDrawElements")) {
        void *h=dlopen("libGLESv2.so.2",RTLD_NOW|RTLD_LOCAL);
        void *p=h?dlsym(h,name):NULL;EGLProc f=NULL;
        _Static_assert(sizeof p==sizeof f,"POSIX function pointers");memcpy(&f,&p,sizeof f);return f;
    }
    return NULL;
}
