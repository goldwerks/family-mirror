#define _GNU_SOURCE
#include <assert.h>
#include <dlfcn.h>
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
typedef void(*Proc)(void);
extern void*(*epoxy_eglCreateContext)(void*,void*,void*,const int*);
extern unsigned(*epoxy_eglMakeCurrent)(void*,void*,void*,void*);
extern unsigned(*epoxy_eglDestroyContext)(void*,void*);
extern void*(*epoxy_eglCreateImageKHR)(void*,void*,unsigned,void*,const int*);
extern unsigned(*epoxy_eglDestroyImageKHR)(void*,void*);
extern Proc(*epoxy_eglGetProcAddress)(const char*);
extern void(*epoxy_glActiveTexture)(unsigned);
extern void(*epoxy_glGenTextures)(int,unsigned*);
extern void(*epoxy_glBindTexture)(unsigned,unsigned);
extern void(*epoxy_glEGLImageTargetTexture2DOES)(unsigned,void*);
extern void(*epoxy_glTexImage2D)(unsigned,int,int,int,int,int,unsigned,unsigned,const void*);
extern void(*epoxy_glDeleteTextures)(int,const unsigned*);
static void snapshot(const char*expected){void*p=dlsym(RTLD_DEFAULT,"mirror_gtk_runtime_status_json");size_t(*status)(char*,size_t)=NULL;memcpy(&status,&p,sizeof p);assert(status);char json[2048];assert(status(json,sizeof json));assert(strstr(json,expected));assert(strstr(json,"\"tracker_failed\":false"));assert(strstr(json,"\"gdk_identity\":0"));}
static void alias(const char*name,const char*alias_name){void*actual=NULL,*slot=dlsym(RTLD_DEFAULT,alias_name);assert(slot);memcpy(&actual,slot,sizeof actual);assert(actual==dlsym(RTLD_DEFAULT,name));}
static void check_counts(void){void*gl=dlopen("libGLESv2.so.2",RTLD_NOW|RTLD_LOCAL);void*eg=dlopen("libEGL.so.1",RTLD_NOW|RTLD_LOCAL);unsigned(*counter)(void);void*symbol=dlsym(gl,"audit_fixture_gl_calls");memcpy(&counter,&symbol,sizeof symbol);assert(counter&&counter()==7);symbol=dlsym(eg,"audit_fixture_egl_calls");memcpy(&counter,&symbol,sizeof symbol);assert(counter&&counter()==9);}
int main(void){void*epoxy=dlopen("libepoxy.so.0",RTLD_NOW|RTLD_LOCAL);assert(epoxy);alias("eglMakeCurrent","epoxy_eglMakeCurrent");alias("glBindTexture","epoxy_glBindTexture");
    void*c=epoxy_eglCreateContext(NULL,NULL,NULL,NULL);assert((uintptr_t)c==0x1100&&errno==EAGAIN);snapshot("\"live_contexts\":1");assert(epoxy_eglMakeCurrent(NULL,NULL,NULL,c)&&errno==ERANGE);
    assert(!epoxy_eglMakeCurrent(NULL,NULL,NULL,(void*)(uintptr_t)0xbad)&&errno==EACCES);
    int attrs[]={0x3057,1080,0x3056,1920,0x3271,0x34325258,0x3038};void*i=epoxy_eglCreateImageKHR(NULL,NULL,0x3270,NULL,attrs);assert((uintptr_t)i==0x4040&&errno==EALREADY);snapshot("\"live_images\":1");
    unsigned generated=0;epoxy_glGenTextures(1,&generated);assert(generated==17&&errno==E2BIG);snapshot("\"live_textures\":1");epoxy_glActiveTexture(0x84c0);assert(errno==E2BIG);epoxy_glBindTexture(0xde1,17);assert(errno==E2BIG);epoxy_glEGLImageTargetTexture2DOES(0xde1,i);assert(errno==E2BIG);
    epoxy_glTexImage2D(0xde1,0,0x1908,8,8,0,0x1908,0x1401,(void*)(uintptr_t)0x1234);assert(errno==E2BIG);
    Proc p=epoxy_eglGetProcAddress("glBindTexture");void(*bind)(unsigned,unsigned);memcpy(&bind,&p,sizeof p);assert(bind==epoxy_glBindTexture);bind(0xde1,17);assert(errno==E2BIG);assert(!epoxy_eglGetProcAddress("unsupported_audit_probe"));
    unsigned tex=17;epoxy_glDeleteTextures(1,&tex);assert(errno==E2BIG);assert(epoxy_eglDestroyImageKHR(NULL,i)&&errno==ENOTTY);assert(epoxy_eglMakeCurrent(NULL,NULL,NULL,NULL));assert(epoxy_eglDestroyContext(NULL,c)&&errno==EINPROGRESS);alias("glBindTexture","epoxy_glBindTexture");check_counts();snapshot("\"live_contexts\":0");snapshot("\"live_images\":0");snapshot("\"live_textures\":0");puts("Actual libepoxy dispatch fixture passed (fake providers only)");return 0;}
