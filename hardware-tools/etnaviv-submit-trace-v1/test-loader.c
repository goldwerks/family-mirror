/* CPU-only real-loader test: fd=-1 cannot submit any GPU work. */
#define _GNU_SOURCE
#include "headers/etnaviv_drm.h"
#include <dlfcn.h>
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
extern int drmCommandWriteRead(int, unsigned long, void *, unsigned long);
typedef int (*Command)(int, unsigned long, void *, unsigned long);
int main(void)
{
    void *handle=dlopen("libdrm.so.2",RTLD_NOW|RTLD_LOCAL);
    void *symbol=handle?dlsym(handle,"drmCommandWriteRead"):NULL;
    Command original;
    memcpy(&original,&symbol,sizeof original);
    if(!original) return 1;
    struct drm_etnaviv_gem_submit request={.stream_size=4096,.nr_bos=7,.fence_fd=-1};
    errno=EDOM;
    int expected=original(-1,DRM_ETNAVIV_GEM_SUBMIT,&request,sizeof request);
    int expected_errno=errno;
    struct drm_etnaviv_gem_submit before=request;
    errno=EDOM;
    int actual=drmCommandWriteRead(-1,DRM_ETNAVIV_GEM_SUBMIT,&request,sizeof request);
    int actual_errno=errno;
    if(expected!=actual||expected_errno!=actual_errno||memcmp(&before,&request,sizeof request)) return 2;
    Dl_info owner;
    symbol=dlsym(RTLD_DEFAULT,"drmCommandWriteRead");
    if(!dladdr(symbol,&owner)||!strstr(owner.dli_fname,"libmirror-etnaviv-submit-v1.so")) return 3;
    printf("PASS: production loader and invalid-fd passthrough; pid=%ld result=%d errno=%d\n",(long)getpid(),actual,actual_errno);
    return 0;
}
