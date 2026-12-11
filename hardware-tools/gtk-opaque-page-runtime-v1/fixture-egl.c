#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <stdint.h>
#include <string.h>
typedef void(*Proc)(void);
static unsigned calls;
unsigned audit_fixture_egl_calls(void){return calls;}
void*eglCreateContext(void*d,void*config,void*share,const int*a){(void)d;(void)config;(void)share;(void)a;++calls;errno=EAGAIN;return (void*)(uintptr_t)0x1100;}
unsigned eglMakeCurrent(void*d,void*draw,void*read,void*context){(void)d;(void)draw;(void)read;++calls;if((uintptr_t)context==0xbad){errno=EACCES;return 0;}errno=ERANGE;return 1;}
unsigned eglDestroyContext(void*d,void*c){(void)d;(void)c;++calls;errno=EINPROGRESS;return 1;}
void*eglCreateImageKHR(void*d,void*c,unsigned target,void*buffer,const int*a){(void)d;(void)c;(void)buffer;(void)a;if(target!=0x3270)__builtin_abort();++calls;errno=EALREADY;return (void*)(uintptr_t)0x4040;}
unsigned eglDestroyImageKHR(void*d,void*i){(void)d;if((uintptr_t)i!=0x4040)__builtin_abort();++calls;errno=ENOTTY;return 1;}
Proc eglGetProcAddress(const char*name){++calls;if(strcmp(name,"glBindTexture"))return NULL;void*h=dlopen("libGLESv2.so.2",RTLD_NOW|RTLD_LOCAL);void*p=dlsym(h,name);Proc result;memcpy(&result,&p,sizeof p);return result;}
