/* Metadata-only EGL/GLES2 tracing. No GL queries, waits or extra draws. */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/syscall.h>
#include <sys/uio.h>
#include <time.h>
#include <unistd.h>

typedef unsigned int GLenum, GLuint, GLbitfield;
typedef int GLint, GLsizei;
typedef unsigned char GLboolean;
typedef float GLfloat;
typedef char GLchar;
typedef void *EGLDisplay, *EGLSurface, *EGLContext, *EGLConfig, *EGLClientBuffer, *EGLImage;
typedef unsigned int EGLBoolean, EGLenum;
typedef int EGLint;
typedef intptr_t EGLAttrib;
typedef void (*WmProc)(void);

#define WM_CONTEXTS 64
#define WM_OBJECTS 2048
#define WM_FBOS 512
#define WM_IMAGES 512
#define WM_SHADERS 512
#define WM_PROGRAMS 512
#define WM_LINE 1536
enum { WM_TEXTURE=1, WM_RENDERBUFFER=2 };
struct WmContext {
    void *handle; unsigned id, group; bool alive, created;
    GLuint draw_fbo, read_fbo, renderbuffer, program;
    GLint viewport[4], scissor[4]; unsigned known;
    bool blend, scissor_enabled; GLboolean color_mask[4];
    GLenum src_rgb,dst_rgb,src_alpha,dst_alpha,eq_rgb,eq_alpha;
    unsigned unit,known_texture2d,known_external; GLuint texture2d[32], external[32];
};
struct WmObject { unsigned group, kind; GLuint id; GLint width,height,format,samples; unsigned known,format_kind; };
struct WmFbo { unsigned context; GLuint id,color; unsigned color_kind; GLint level,samples; bool samples_known; };
struct WmImage { void *handle; GLint width,height,format; unsigned known; };
struct WmShader { unsigned group; GLuint id; GLenum type; uint64_t hash; unsigned length,flags; };
struct WmProgram { unsigned group; GLuint id,shaders[4]; uint64_t fragment_hash,vertex_hash; unsigned flags; };
struct WmLine { _Atomic bool ready; unsigned length; char text[WM_LINE]; };
struct WmState {
    pid_t pid; unsigned capacity,seconds; uint64_t start_ns,deadline_ns;
    _Atomic uint64_t next,dropped,draws,unknown_context_draws,getproc_wrapped,table_drops,source_failures;
    _Atomic bool stop,started; _Atomic int io_error;
    pthread_t writer; int fd; struct WmLine *lines;
};
static pthread_mutex_t wm_state_mutex=PTHREAD_MUTEX_INITIALIZER;
static pthread_mutex_t wm_provider_mutex=PTHREAD_MUTEX_INITIALIZER;
static pthread_mutex_t wm_admission_mutex=PTHREAD_MUTEX_INITIALIZER;
static pthread_once_t wm_init_once=PTHREAD_ONCE_INIT;
static void *wm_gles,*wm_egl;
static struct WmState wm;
static struct WmContext wm_contexts[WM_CONTEXTS];
static struct WmObject wm_objects[WM_OBJECTS];
static struct WmFbo wm_fbos[WM_FBOS];
static struct WmImage wm_images[WM_IMAGES];
static struct WmShader wm_shaders[WM_SHADERS];
static struct WmProgram wm_programs[WM_PROGRAMS];
static unsigned wm_next_context=1,wm_next_group=1;
static _Thread_local struct WmContext *wm_current;
static _Thread_local int wm_scope_cached;

static uint64_t wm_now(void) { struct timespec t; if(clock_gettime(CLOCK_MONOTONIC,&t))return 0;return (uint64_t)t.tv_sec*1000000000ULL+t.tv_nsec; }
static bool wm_is_web(void)
{
    if(wm_scope_cached)return wm_scope_cached>0;
#ifdef WM_TEST_ENABLE
    wm_scope_cached=1;
#else
    char name[512];ssize_t n=readlink("/proc/self/exe",name,sizeof name-1);
    if(n<0) {wm_scope_cached=-1;return false;}name[n]=0;
    const char *base=strrchr(name,'/');base=base?base+1:name;
    wm_scope_cached=strcmp(base,"WebKitWebProcess")==0?1:-1;
#endif
    return wm_scope_cached>0;
}
static unsigned wm_option(const char *name,unsigned fallback,unsigned maximum)
{
    const char *s=getenv(name);char *end;if(!s||!*s)return fallback;
    errno=0;unsigned long n=strtoul(s,&end,10);return errno||*end||!n||n>maximum?fallback:(unsigned)n;
}
static bool wm_write(int fd,const char *p,size_t n)
{
    while(n){ssize_t done=write(fd,p,n);if(done<0&&errno==EINTR)continue;if(done<=0)return false;p+=done;n-=(size_t)done;}return true;
}
static void wm_summary(unsigned written)
{
    char line[512];int n=snprintf(line,sizeof line,"{\"type\":\"summary\",\"ns\":%llu,\"pid\":%d,\"seen\":%llu,\"written\":%u,\"dropped\":%llu,\"draws\":%llu,\"unknown_context_draws\":%llu,\"getproc_wrapped\":%llu,\"table_drops\":%llu,\"source_failures\":%llu,\"io_error\":%d}\n",
        (unsigned long long)wm_now(),wm.pid,(unsigned long long)atomic_load(&wm.next),written,
        (unsigned long long)atomic_load(&wm.dropped),(unsigned long long)atomic_load(&wm.draws),
        (unsigned long long)atomic_load(&wm.unknown_context_draws),(unsigned long long)atomic_load(&wm.getproc_wrapped),
        (unsigned long long)atomic_load(&wm.table_drops),(unsigned long long)atomic_load(&wm.source_failures),atomic_load(&wm.io_error));
    if(n>0&&(size_t)n<sizeof line&&!wm_write(wm.fd,line,(size_t)n))atomic_store(&wm.io_error,errno?errno:EIO);
}
static void *wm_writer(void *unused)
{
    (void)unused;unsigned written=0;uint64_t summary_at=0;
    for(;;){
        while(written<wm.capacity&&atomic_load_explicit(&wm.lines[written].ready,memory_order_acquire)){
            struct WmLine *l=&wm.lines[written];if(!wm_write(wm.fd,l->text,l->length)){atomic_store(&wm.io_error,errno?errno:EIO);break;}++written;
        }
        uint64_t now=wm_now();if(now>=summary_at){wm_summary(written);summary_at=now+250000000ULL;}
        if(atomic_load(&wm.io_error))break;
        pthread_mutex_lock(&wm_admission_mutex);
        if(now>=wm.deadline_ns)atomic_store(&wm.stop,true);
        uint64_t accepted=atomic_load(&wm.next);if(accepted>wm.capacity)accepted=wm.capacity;
        bool done=atomic_load(&wm.stop)&&written>=accepted;
        pthread_mutex_unlock(&wm_admission_mutex);
        if(done)break;
        struct timespec pause={.tv_nsec=50000000};nanosleep(&pause,NULL);
    }
    wm_summary(written);close(wm.fd);wm.fd=-1;return NULL;
}
static void wm_init(void)
{
    wm.pid=getpid();wm.capacity=wm_option("MIRROR_WEBKIT_GL_META_MAX_RECORDS",12000,32000);
    wm.seconds=wm_option("MIRROR_WEBKIT_GL_META_SECONDS",90,120);wm.start_ns=wm_now();wm.deadline_ns=wm.start_ns+(uint64_t)wm.seconds*1000000000ULL;
    wm.lines=calloc(wm.capacity,sizeof *wm.lines);wm.fd=-1;if(!wm.lines){atomic_store(&wm.io_error,ENOMEM);return;}
    const char *dir=getenv("MIRROR_WEBKIT_GL_META_DIR");if(!dir||!*dir)dir="/tmp";
    char path[512];int n=snprintf(path,sizeof path,"%s/mirror-webkit-gl-metadata-v1-%d.jsonl",dir,wm.pid);
    if(n<0||(size_t)n>=sizeof path){atomic_store(&wm.io_error,ENAMETOOLONG);return;}
    wm.fd=open(path,O_CREAT|O_EXCL|O_WRONLY|O_CLOEXEC|O_NOFOLLOW,0600);if(wm.fd<0){atomic_store(&wm.io_error,errno);return;}
    char line[320];n=snprintf(line,sizeof line,"{\"type\":\"header\",\"version\":1,\"pid\":%d,\"start_ns\":%llu,\"deadline_ns\":%llu,\"capacity\":%u,\"state_semantics\":\"requested GL state; no error queries\"}\n",wm.pid,(unsigned long long)wm.start_ns,(unsigned long long)wm.deadline_ns,wm.capacity);
    if(n<0||(size_t)n>=sizeof line||!wm_write(wm.fd,line,(size_t)n)){atomic_store(&wm.io_error,EIO);close(wm.fd);wm.fd=-1;return;}
    int err=pthread_create(&wm.writer,NULL,wm_writer,NULL);if(err){atomic_store(&wm.io_error,err);close(wm.fd);wm.fd=-1;return;}atomic_store(&wm.started,true);
}
static bool wm_active(void)
{
    if(!wm_is_web()){return false;}
    pthread_once(&wm_init_once,wm_init);
    return wm.pid==getpid()&&atomic_load(&wm.started)&&!atomic_load(&wm.stop)&&!atomic_load(&wm.io_error)&&wm_now()<wm.deadline_ns;
}
static struct WmLine *wm_record(const char *type,unsigned *offset)
{
    if(!wm_active())return NULL;
    pthread_mutex_lock(&wm_admission_mutex);
    if(atomic_load(&wm.stop)||wm_now()>=wm.deadline_ns){pthread_mutex_unlock(&wm_admission_mutex);return NULL;}
    uint64_t seq=atomic_fetch_add(&wm.next,1);
    if(seq>=wm.capacity){atomic_fetch_add(&wm.dropped,1);pthread_mutex_unlock(&wm_admission_mutex);return NULL;}
    pthread_mutex_unlock(&wm_admission_mutex);
    struct WmLine *l=&wm.lines[seq];int n=snprintf(l->text,sizeof l->text,"{\"type\":\"%s\",\"seq\":%llu,\"ns\":%llu,\"pid\":%d,\"tid\":%ld",type,(unsigned long long)seq,(unsigned long long)wm_now(),wm.pid,syscall(SYS_gettid));
    *offset=n>0?(unsigned)n:0;return l;
}
static void wm_publish(struct WmLine *l,int count,unsigned offset)
{
    if(!l){return;}
    if(count<0||offset+(unsigned)count>=sizeof l->text){
        atomic_fetch_add(&wm.dropped,1);const char *s="{\"type\":\"format_overflow\"}\n";strcpy(l->text,s);l->length=(unsigned)strlen(s);
    }else l->length=offset+(unsigned)count;
    atomic_store_explicit(&l->ready,true,memory_order_release);
}
static void *wm_resolve(const char *name,bool egl)
{
    pthread_mutex_lock(&wm_provider_mutex);
    void **handle=egl?&wm_egl:&wm_gles;
    if(!*handle)*handle=dlopen(egl?"libEGL.so.1":"libGLESv2.so.2",RTLD_LAZY|RTLD_LOCAL);
    void *p=*handle?dlsym(*handle,name):NULL;
    if(!p&&strcmp(name,"eglGetProcAddress")!=0){
        if(!wm_egl)wm_egl=dlopen("libEGL.so.1",RTLD_LAZY|RTLD_LOCAL);
        void *q=wm_egl?dlsym(wm_egl,"eglGetProcAddress"):NULL;
        WmProc (*getproc)(const char *)=NULL;memcpy(&getproc,&q,sizeof q);
        if(getproc){WmProc f=getproc(name);memcpy(&p,&f,sizeof p);}
    }
    pthread_mutex_unlock(&wm_provider_mutex);return p;
}
static bool wm_safe_read(const void *source,void *target,size_t bytes)
{
    struct iovec a={target,bytes},b={(void *)source,bytes};return process_vm_readv(getpid(),&a,1,&b,1,0)==(ssize_t)bytes;
}
static struct WmContext *wm_context(void *handle,bool create,bool born,void *share)
{
    if(!handle)return NULL;
    for(unsigned i=0;i<WM_CONTEXTS;++i)if(wm_contexts[i].alive&&wm_contexts[i].handle==handle)return &wm_contexts[i];
    if(!create)return NULL;
    unsigned group=0;for(unsigned i=0;i<WM_CONTEXTS;++i)if(wm_contexts[i].alive&&wm_contexts[i].handle==share)group=wm_contexts[i].group;
    for(unsigned i=0;i<WM_CONTEXTS;++i)if(!wm_contexts[i].id){
        struct WmContext *c=&wm_contexts[i];memset(c,0,sizeof *c);c->alive=true;c->handle=handle;c->id=wm_next_context++;c->group=group?group:wm_next_group++;c->created=born;
        c->src_rgb=c->src_alpha=1;c->eq_rgb=c->eq_alpha=0x8006;memset(c->color_mask,1,4);
        if(born){c->known=0x3fc;c->known_texture2d=c->known_external=UINT32_MAX;}else c->unit=UINT32_MAX;return c;
    }atomic_fetch_add(&wm.table_drops,1);return NULL;
}
static struct WmObject *wm_object(unsigned group,unsigned kind,GLuint id,bool create)
{
    if(!id){return NULL;}
    struct WmObject *empty=NULL;
    for(unsigned i=0;i<WM_OBJECTS;++i){struct WmObject *o=&wm_objects[i];if(o->id==id&&o->group==group&&o->kind==kind)return o;if(!o->id&&!empty)empty=o;}
    if(create&&empty){*empty=(struct WmObject){.group=group,.kind=kind,.id=id};return empty;}
    if(create){atomic_fetch_add(&wm.table_drops,1);}
    return NULL;
}
static struct WmFbo *wm_fbo(struct WmContext *c,GLuint id,bool create)
{
    if(!c||!id){return NULL;}
    struct WmFbo *empty=NULL;
    for(unsigned i=0;i<WM_FBOS;++i){struct WmFbo *f=&wm_fbos[i];if(f->id==id&&f->context==c->id)return f;if(!f->id&&!empty)empty=f;}
    if(create&&empty){*empty=(struct WmFbo){.context=c->id,.id=id};return empty;}if(create){atomic_fetch_add(&wm.table_drops,1);}
    return NULL;
}
static struct WmShader *wm_shader(unsigned group,GLuint id,bool create)
{
    if(!id){return NULL;}
    struct WmShader *empty=NULL;
    for(unsigned i=0;i<WM_SHADERS;++i){struct WmShader *s=&wm_shaders[i];if(s->id==id&&s->group==group)return s;if(!s->id&&!empty)empty=s;}
    if(create&&empty){*empty=(struct WmShader){.group=group,.id=id};return empty;}if(create){atomic_fetch_add(&wm.table_drops,1);}
    return NULL;
}
static struct WmProgram *wm_program(unsigned group,GLuint id,bool create)
{
    if(!id){return NULL;}
    struct WmProgram *empty=NULL;
    for(unsigned i=0;i<WM_PROGRAMS;++i){struct WmProgram *p=&wm_programs[i];if(p->id==id&&p->group==group)return p;if(!p->id&&!empty)empty=p;}
    if(create&&empty){*empty=(struct WmProgram){.group=group,.id=id};return empty;}if(create){atomic_fetch_add(&wm.table_drops,1);}
    return NULL;
}
static GLuint wm_bound_texture(struct WmContext *c,GLenum target)
{
    if(!c||c->unit>=32){return 0;}
    return target==0x0de1?c->texture2d[c->unit]:target==0x8d65?c->external[c->unit]:0;
}
static void wm_make_current(void *context)
{
    pthread_mutex_lock(&wm_state_mutex);wm_current=wm_context(context,true,false,NULL);unsigned id=wm_current?wm_current->id:0,group=wm_current?wm_current->group:0;pthread_mutex_unlock(&wm_state_mutex);
    unsigned off;struct WmLine *l=wm_record("context_current",&off);if(l)wm_publish(l,snprintf(l->text+off,sizeof l->text-off,",\"context\":%u,\"group\":%u}\n",id,group),off);
}
static void wm_create_context(void *context,void *share){pthread_mutex_lock(&wm_state_mutex);(void)wm_context(context,true,true,share);pthread_mutex_unlock(&wm_state_mutex);}
static void wm_destroy_context(void *context)
{
    pthread_mutex_lock(&wm_state_mutex);struct WmContext *c=wm_context(context,false,false,NULL);if(c){if(wm_current==c)wm_current=NULL;c->alive=false;}pthread_mutex_unlock(&wm_state_mutex);
}
static void wm_rect(bool scissor,GLint x,GLint y,GLsizei w,GLsizei h)
{
    pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){GLint *p=scissor?wm_current->scissor:wm_current->viewport;p[0]=x;p[1]=y;p[2]=w;p[3]=h;wm_current->known|=scissor?2:1;}pthread_mutex_unlock(&wm_state_mutex);
}
static void wm_enable(GLenum cap,bool value){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){if(cap==0x0be2){wm_current->blend=value;wm_current->known|=4;}if(cap==0x0c11){wm_current->scissor_enabled=value;wm_current->known|=8;}}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_use_program(GLuint id){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){wm_current->program=id;wm_current->known|=16;}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_active_texture(GLenum unit){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){wm_current->unit=unit>=0x84c0?unit-0x84c0:UINT32_MAX;wm_current->known|=512;}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_bind_texture(GLenum target,GLuint id){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive&&wm_current->unit<32){if(target==0x0de1){wm_current->texture2d[wm_current->unit]=id;wm_current->known_texture2d|=1U<<wm_current->unit;}if(target==0x8d65){wm_current->external[wm_current->unit]=id;wm_current->known_external|=1U<<wm_current->unit;}}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_bind_fbo(GLenum target,GLuint id){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){if(target==0x8d40||target==0x8ca9)wm_current->draw_fbo=id;if(target==0x8d40||target==0x8ca8)wm_current->read_fbo=id;wm_current->known|=32;}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_bind_rb(GLuint id){pthread_mutex_lock(&wm_state_mutex);if(wm_current)wm_current->renderbuffer=id;pthread_mutex_unlock(&wm_state_mutex);}
static void wm_blend(GLenum sr,GLenum dr,GLenum sa,GLenum da){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){wm_current->src_rgb=sr;wm_current->dst_rgb=dr;wm_current->src_alpha=sa;wm_current->dst_alpha=da;wm_current->known|=64;}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_equation(GLenum rgb,GLenum alpha){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){wm_current->eq_rgb=rgb;wm_current->eq_alpha=alpha;wm_current->known|=128;}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_mask(GLboolean r,GLboolean g,GLboolean b,GLboolean a){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){wm_current->color_mask[0]=r;wm_current->color_mask[1]=g;wm_current->color_mask[2]=b;wm_current->color_mask[3]=a;wm_current->known|=256;}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_storage(GLenum target,unsigned kind,GLint format,GLsizei width,GLsizei height,GLsizei samples)
{
    pthread_mutex_lock(&wm_state_mutex);struct WmContext *c=wm_current&&wm_current->alive?wm_current:NULL;
    if(c){GLuint id=kind==WM_RENDERBUFFER?c->renderbuffer:wm_bound_texture(c,target);struct WmObject *o=wm_object(c->group,kind,id,true);if(o){o->width=width;o->height=height;o->format=format;o->format_kind=1;o->samples=samples;o->known=15;}}
    pthread_mutex_unlock(&wm_state_mutex);
}
static void wm_attach(GLenum target,GLenum attachment,GLuint id,unsigned kind,GLint level,GLsizei samples)
{
    if(attachment!=0x8ce0){return;}
    pthread_mutex_lock(&wm_state_mutex);struct WmContext *c=wm_current&&wm_current->alive?wm_current:NULL;
    if(c){GLuint bound=target==0x8ca8?c->read_fbo:c->draw_fbo;struct WmFbo *f=wm_fbo(c,bound,true);if(f){f->color=id;f->color_kind=kind;f->level=level;f->samples=samples;f->samples_known=samples>=0;}}
    pthread_mutex_unlock(&wm_state_mutex);
}
static void wm_image_create(void *image,const void *attributes,bool wide)
{
    if(!image||!attributes){return;}
    struct WmImage value={.handle=image};
    for(unsigned i=0;i<128;i+=2){intptr_t key=0,v=0;if(wide){EGLAttrib pair[2];if(!wm_safe_read((const EGLAttrib *)attributes+i,pair,sizeof pair))break;key=pair[0];v=pair[1];}else{EGLint pair[2];if(!wm_safe_read((const EGLint *)attributes+i,pair,sizeof pair))break;key=pair[0];v=pair[1];}
        if(key==0x3038){break;}
        if(key==0x3057){value.width=(GLint)v;value.known|=1;}if(key==0x3056){value.height=(GLint)v;value.known|=2;}if(key==0x3271){value.format=(GLint)v;value.known|=4;}}
    pthread_mutex_lock(&wm_state_mutex);struct WmImage *slot=NULL;
    for(unsigned i=0;i<WM_IMAGES;++i){if(wm_images[i].handle==image){slot=&wm_images[i];break;}if(!wm_images[i].handle&&!slot)slot=&wm_images[i];}
    if(slot)*slot=value;else atomic_fetch_add(&wm.table_drops,1);pthread_mutex_unlock(&wm_state_mutex);
}
static void wm_image_destroy(void *image){pthread_mutex_lock(&wm_state_mutex);for(unsigned i=0;i<WM_IMAGES;++i)if(wm_images[i].handle==image)memset(&wm_images[i],0,sizeof wm_images[i]);pthread_mutex_unlock(&wm_state_mutex);}
static void wm_image_target(GLenum target,void *image,unsigned kind)
{
    pthread_mutex_lock(&wm_state_mutex);struct WmContext *c=wm_current&&wm_current->alive?wm_current:NULL;
    if(c){struct WmObject *o=wm_object(c->group,kind,kind==WM_RENDERBUFFER?c->renderbuffer:wm_bound_texture(c,target),true);if(o){o->known=0;o->format_kind=2;for(unsigned i=0;i<WM_IMAGES;++i)if(wm_images[i].handle==image){o->width=wm_images[i].width;o->height=wm_images[i].height;o->format=wm_images[i].format;o->known=wm_images[i].known;break;}o->samples=0;o->known|=8;}}
    pthread_mutex_unlock(&wm_state_mutex);
}
static void wm_delete_objects(GLsizei count,const GLuint *ids,unsigned kind)
{
    if(!wm_current||count<=0||count>256){return;}
    GLuint copy[256];
    if(!wm_safe_read(ids,copy,(size_t)count*sizeof *copy))return;
    pthread_mutex_lock(&wm_state_mutex);struct WmContext *c=wm_current&&wm_current->alive?wm_current:NULL;
    for(int n=0;c&&n<count;++n){
        if(kind==3){struct WmFbo *f=wm_fbo(c,copy[n],false);if(f)memset(f,0,sizeof *f);if(c->draw_fbo==copy[n])c->draw_fbo=0;if(c->read_fbo==copy[n])c->read_fbo=0;}
        else {struct WmObject *o=wm_object(c->group,kind,copy[n],false);if(o)memset(o,0,sizeof *o);
            if(kind==WM_TEXTURE)for(unsigned i=0;i<32;++i){if(c->texture2d[i]==copy[n])c->texture2d[i]=0;if(c->external[i]==copy[n])c->external[i]=0;}
            if(kind==WM_RENDERBUFFER&&c->renderbuffer==copy[n])c->renderbuffer=0;
        }
    }pthread_mutex_unlock(&wm_state_mutex);
}
static void wm_shader_created(GLuint id,GLenum type){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){struct WmShader *s=wm_shader(wm_current->group,id,true);if(s){*s=(struct WmShader){.group=wm_current->group,.id=id,.type=type};}}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_shader_source(GLuint id,GLsizei count,const GLchar *const *strings,const GLint *lengths)
{
    if(!wm_current){return;}
    pthread_mutex_lock(&wm_state_mutex);if(!wm_current->alive){pthread_mutex_unlock(&wm_state_mutex);return;}struct WmShader *previous=wm_shader(wm_current->group,id,true);if(previous){previous->hash=0;previous->length=0;previous->flags=0x80000000U;}pthread_mutex_unlock(&wm_state_mutex);
    if(count<=0||count>8){atomic_fetch_add(&wm.source_failures,1);return;}const char *pointers[8]={0};GLint lens[8];for(unsigned i=0;i<8;++i)lens[i]=-1;
    if(!wm_safe_read(strings,pointers,(size_t)count*sizeof *pointers)||(lengths&&!wm_safe_read(lengths,lens,(size_t)count*sizeof *lens))){atomic_fetch_add(&wm.source_failures,1);return;}
    char *text=calloc(65537,1);if(!text){atomic_fetch_add(&wm.source_failures,1);return;}size_t used=0;bool complete=true;
    for(int i=0;i<count&&used<65536;++i){size_t consumed=0;bool end=false;
        while(used<65536&&!end){size_t want=256;if(lens[i]>=0){if(consumed>=(size_t)lens[i])break;if(want>(size_t)lens[i]-consumed)want=(size_t)lens[i]-consumed;}
            if(want>65536-used){want=65536-used;}
            char block[256];struct iovec a={block,want},b={(void *)(pointers[i]+consumed),want};ssize_t got=process_vm_readv(getpid(),&a,1,&b,1,0);
            if(got<=0){complete=false;break;}size_t n=(size_t)got;if(lens[i]<0){char *zero=memchr(block,0,n);if(zero){n=(size_t)(zero-block);end=true;}}
            memcpy(text+used,block,n);used+=n;consumed+=(size_t)got;if((size_t)got<want&&!end){complete=false;break;}}
    }
    uint64_t hash=1469598103934665603ULL;for(size_t i=0;i<used;++i){hash^=(unsigned char)text[i];hash*=1099511628211ULL;}
    unsigned flags=0;if(strstr(text,"samplerExternalOES"))flags|=1;if(strstr(text,"sampler2D"))flags|=2;
    if(strstr(text,"sk_")){flags|=4;}
    if(strstr(text,"discard")){flags|=8;}
    if(strstr(text,"dFdx")||strstr(text,"dFdy")){flags|=16;}
    if(strstr(text,"pow(")){flags|=32;}
    if(!complete||used==65536){flags|=0x80000000U;}
    free(text);pthread_mutex_lock(&wm_state_mutex);struct WmShader *s=wm_current->alive?wm_shader(wm_current->group,id,true):NULL;if(s){s->hash=hash;s->length=(unsigned)used;s->flags=flags;}pthread_mutex_unlock(&wm_state_mutex);
}
static void wm_program_created(GLuint id){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){struct WmProgram *p=wm_program(wm_current->group,id,true);if(p)*p=(struct WmProgram){.group=wm_current->group,.id=id};}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_attach_shader(GLuint program,GLuint shader){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){struct WmProgram *p=wm_program(wm_current->group,program,true);if(p)for(unsigned i=0;i<4;++i)if(p->shaders[i]==shader||!p->shaders[i]){p->shaders[i]=shader;break;}}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_link_program(GLuint id){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){struct WmProgram *p=wm_program(wm_current->group,id,true);if(p){p->flags=0;p->fragment_hash=p->vertex_hash=0;for(unsigned i=0;i<4;++i){struct WmShader *s=wm_shader(p->group,p->shaders[i],false);if(s){p->flags|=s->flags;if(s->type==0x8b30)p->fragment_hash=s->hash;if(s->type==0x8b31)p->vertex_hash=s->hash;}}}}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_binary_program(GLuint id){pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){struct WmProgram *p=wm_program(wm_current->group,id,true);if(p){p->fragment_hash=p->vertex_hash=0;p->flags=0;}}pthread_mutex_unlock(&wm_state_mutex);}
static void wm_draw(const char *call,GLenum mode,GLsizei count,GLsizei instances,uint64_t call_begin,uint64_t call_end)
{
    if(!wm_active()){return;}
    atomic_fetch_add(&wm.draws,1);struct WmContext c={0};struct WmObject o={0};struct WmProgram p={0};struct WmFbo f={0};
    pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive){c=*wm_current;struct WmFbo *fp=wm_fbo(wm_current,c.draw_fbo,false);if(fp){f=*fp;struct WmObject *op=wm_object(c.group,f.color_kind,f.color,false);if(op)o=*op;}
        struct WmProgram *pp=wm_program(c.group,c.program,false);if(pp)p=*pp;if(f.level!=0)o.known&=~3U;
    }else atomic_fetch_add(&wm.unknown_context_draws,1);pthread_mutex_unlock(&wm_state_mutex);
    unsigned off;struct WmLine *l=wm_record("draw",&off);if(!l)return;
    unsigned mask=0;for(unsigned i=0;i<4;++i)if(c.color_mask[i])mask|=1U<<i;
    unsigned external_mask=0,texture_mask=0;for(unsigned i=0;i<32;++i){if(c.external[i])external_mask|=1U<<i;if(c.texture2d[i])texture_mask|=1U<<i;}
    wm_publish(l,snprintf(l->text+off,sizeof l->text-off,",\"call\":\"%s\",\"entry_ns\":%llu,\"exit_ns\":%llu,\"context\":%u,\"context_created\":%s,\"group\":%u,\"known\":%u,\"fbo\":%u,\"read_fbo\":%u,\"viewport\":[%d,%d,%d,%d],\"scissor\":[%d,%d,%d,%d],\"scissor_enabled\":%s,\"blend\":%s,\"blend_func\":[%u,%u,%u,%u],\"blend_equation\":[%u,%u],\"color_mask\":%u,\"program\":%u,\"fragment_hash\":\"%016llx\",\"vertex_hash\":\"%016llx\",\"shader_flags\":%u,\"texture2d_units\":%u,\"external_oes_units\":%u,\"texture2d_known_units\":%u,\"external_known_units\":%u,\"active_unit\":%u,\"mode\":%u,\"count\":%d,\"instances\":%d,\"attachment\":%u,\"attachment_kind\":%u,\"target_known\":%u,\"target_width\":%d,\"target_height\":%d,\"target_format\":%d,\"target_format_kind\":%u,\"attachment_level\":%d,\"target_samples\":%d,\"attachment_samples\":%d,\"attachment_samples_known\":%s}\n",
        call,(unsigned long long)call_begin,(unsigned long long)call_end,c.id,c.created?"true":"false",c.group,c.known,c.draw_fbo,c.read_fbo,c.viewport[0],c.viewport[1],c.viewport[2],c.viewport[3],c.scissor[0],c.scissor[1],c.scissor[2],c.scissor[3],c.scissor_enabled?"true":"false",c.blend?"true":"false",c.src_rgb,c.dst_rgb,c.src_alpha,c.dst_alpha,c.eq_rgb,c.eq_alpha,mask,c.program,(unsigned long long)p.fragment_hash,(unsigned long long)p.vertex_hash,p.flags,texture_mask,external_mask,c.known_texture2d,c.known_external,c.unit,mode,count,instances,f.color,f.color_kind,o.known,o.width,o.height,o.format,o.format_kind,f.level,o.samples,f.samples,f.samples_known?"true":"false"),off);
}
static void wm_operation(const char *call,const GLint *args,unsigned count,uint64_t begin,uint64_t end)
{
    struct WmContext c={0};pthread_mutex_lock(&wm_state_mutex);if(wm_current&&wm_current->alive)c=*wm_current;pthread_mutex_unlock(&wm_state_mutex);
    unsigned off;struct WmLine *l=wm_record("operation",&off);if(!l)return;
    int n=snprintf(l->text+off,sizeof l->text-off,",\"call\":\"%s\",\"entry_ns\":%llu,\"exit_ns\":%llu,\"context\":%u,\"fbo\":%u,\"read_fbo\":%u,\"known\":%u,\"viewport\":[%d,%d,%d,%d],\"scissor\":[%d,%d,%d,%d],\"scissor_enabled\":%s,\"args\":[",
        call,(unsigned long long)begin,(unsigned long long)end,c.id,c.draw_fbo,c.read_fbo,c.known,c.viewport[0],c.viewport[1],c.viewport[2],c.viewport[3],c.scissor[0],c.scissor[1],c.scissor[2],c.scissor[3],c.scissor_enabled?"true":"false");
    if(n<0||off+(unsigned)n>=sizeof l->text){wm_publish(l,-1,off);return;}unsigned at=off+(unsigned)n;
    for(unsigned i=0;i<count&&i<12;++i){n=snprintf(l->text+at,sizeof l->text-at,"%s%d",i?",":"",args[i]);if(n<0||at+(unsigned)n>=sizeof l->text){wm_publish(l,-1,off);return;}at+=(unsigned)n;}
    n=snprintf(l->text+at,sizeof l->text-at,"]}\n");wm_publish(l,n,at);
}
static void wm_clear(GLbitfield mask,uint64_t begin,uint64_t end){GLint a[]={(GLint)mask};wm_operation("glClear",a,1,begin,end);}
static void wm_copy(const char *name,GLenum target,GLint level,GLint xo,GLint yo,GLint x,GLint y,GLsizei w,GLsizei h,uint64_t begin,uint64_t end){GLint a[]={(GLint)target,level,xo,yo,x,y,w,h};wm_operation(name,a,8,begin,end);}
static void wm_blit(const char *name,GLint sx0,GLint sy0,GLint sx1,GLint sy1,GLint dx0,GLint dy0,GLint dx1,GLint dy1,GLbitfield mask,GLenum filter,uint64_t begin,uint64_t end){GLint a[]={sx0,sy0,sx1,sy1,dx0,dy0,dx1,dy1,(GLint)mask,(GLint)filter};wm_operation(name,a,10,begin,end);}

/* Export ordinary entry points AND libepoxy's function-pointer data symbols.
 * Never call an original epoxy lazy resolver: it could rewrite our alias. */
#define WM_VOID(name,params,args,after) \
    void name params {int saved_in=errno;typedef void(*Fn)params;static _Atomic(void*) cached;void *p=atomic_load(&cached);if(!p){p=wm_resolve(#name,false);atomic_store(&cached,p);}Fn fn=NULL;memcpy(&fn,&p,sizeof p);if(!fn){errno=ENOSYS;return;}uint64_t call_begin=wm_now();errno=saved_in;fn args;int saved=errno;uint64_t call_end=wm_now();(void)call_begin;(void)call_end;if(wm_active()){after;}errno=saved;} \
    void (*epoxy_##name)params=name;
#define WM_EGL_RET(type,name,params,args,after) \
    type name params {int saved_in=errno;typedef type(*Fn)params;static _Atomic(void*) cached;void *p=atomic_load(&cached);if(!p){p=wm_resolve(#name,true);atomic_store(&cached,p);}Fn fn=NULL;memcpy(&fn,&p,sizeof p);if(!fn){errno=ENOSYS;return (type)0;}errno=saved_in;type result=fn args;int saved=errno;if(wm_active()){after;}errno=saved;return result;} \
    type (*epoxy_##name)params=name;
#define WM_GL_RET(type,name,params,args,after) \
    type name params {int saved_in=errno;typedef type(*Fn)params;static _Atomic(void*) cached;void *p=atomic_load(&cached);if(!p){p=wm_resolve(#name,false);atomic_store(&cached,p);}Fn fn=NULL;memcpy(&fn,&p,sizeof p);if(!fn){errno=ENOSYS;return (type)0;}errno=saved_in;type result=fn args;int saved=errno;if(wm_active()){after;}errno=saved;return result;} \
    type (*epoxy_##name)params=name;

WM_EGL_RET(EGLBoolean,eglMakeCurrent,(EGLDisplay d,EGLSurface draw,EGLSurface read,EGLContext c),(d,draw,read,c),if(result)wm_make_current(c))
WM_EGL_RET(EGLContext,eglCreateContext,(EGLDisplay d,EGLConfig config,EGLContext share,const EGLint *attrs),(d,config,share,attrs),if(result)wm_create_context(result,share))
WM_EGL_RET(EGLBoolean,eglDestroyContext,(EGLDisplay d,EGLContext c),(d,c),if(result)wm_destroy_context(c))
WM_EGL_RET(EGLImage,eglCreateImageKHR,(EGLDisplay d,EGLContext c,EGLenum target,EGLClientBuffer buffer,const EGLint *attrs),(d,c,target,buffer,attrs),if(result)wm_image_create(result,attrs,false))
WM_EGL_RET(EGLImage,eglCreateImage,(EGLDisplay d,EGLContext c,EGLenum target,EGLClientBuffer buffer,const EGLAttrib *attrs),(d,c,target,buffer,attrs),if(result)wm_image_create(result,attrs,true))
WM_EGL_RET(EGLBoolean,eglDestroyImageKHR,(EGLDisplay d,EGLImage image),(d,image),if(result)wm_image_destroy(image))
WM_EGL_RET(EGLBoolean,eglDestroyImage,(EGLDisplay d,EGLImage image),(d,image),if(result)wm_image_destroy(image))
WM_VOID(glViewport,(GLint x,GLint y,GLsizei w,GLsizei h),(x,y,w,h),wm_rect(false,x,y,w,h))
WM_VOID(glScissor,(GLint x,GLint y,GLsizei w,GLsizei h),(x,y,w,h),wm_rect(true,x,y,w,h))
WM_VOID(glEnable,(GLenum cap),(cap),wm_enable(cap,true))
WM_VOID(glDisable,(GLenum cap),(cap),wm_enable(cap,false))
WM_VOID(glUseProgram,(GLuint program),(program),wm_use_program(program))
WM_VOID(glActiveTexture,(GLenum texture),(texture),wm_active_texture(texture))
WM_VOID(glBindTexture,(GLenum target,GLuint texture),(target,texture),wm_bind_texture(target,texture))
WM_VOID(glBindFramebuffer,(GLenum target,GLuint framebuffer),(target,framebuffer),wm_bind_fbo(target,framebuffer))
WM_VOID(glBindRenderbuffer,(GLenum target,GLuint renderbuffer),(target,renderbuffer),wm_bind_rb(renderbuffer))
WM_VOID(glDeleteTextures,(GLsizei n,const GLuint *ids),(n,ids),wm_delete_objects(n,ids,WM_TEXTURE))
WM_VOID(glDeleteRenderbuffers,(GLsizei n,const GLuint *ids),(n,ids),wm_delete_objects(n,ids,WM_RENDERBUFFER))
WM_VOID(glDeleteFramebuffers,(GLsizei n,const GLuint *ids),(n,ids),wm_delete_objects(n,ids,3))
WM_VOID(glBlendFunc,(GLenum src,GLenum dst),(src,dst),wm_blend(src,dst,src,dst))
WM_VOID(glBlendFuncSeparate,(GLenum sr,GLenum dr,GLenum sa,GLenum da),(sr,dr,sa,da),wm_blend(sr,dr,sa,da))
WM_VOID(glBlendEquation,(GLenum mode),(mode),wm_equation(mode,mode))
WM_VOID(glBlendEquationSeparate,(GLenum rgb,GLenum alpha),(rgb,alpha),wm_equation(rgb,alpha))
WM_VOID(glColorMask,(GLboolean r,GLboolean g,GLboolean b,GLboolean a),(r,g,b,a),wm_mask(r,g,b,a))
WM_VOID(glTexImage2D,(GLenum target,GLint level,GLint internalformat,GLsizei width,GLsizei height,GLint border,GLenum format,GLenum type,const void *pixels),(target,level,internalformat,width,height,border,format,type,pixels),if(level==0)wm_storage(target,WM_TEXTURE,internalformat,width,height,0))
WM_VOID(glTexStorage2D,(GLenum target,GLsizei levels,GLenum format,GLsizei width,GLsizei height),(target,levels,format,width,height),wm_storage(target,WM_TEXTURE,(GLint)format,width,height,0))
WM_VOID(glTexStorage2DEXT,(GLenum target,GLsizei levels,GLenum format,GLsizei width,GLsizei height),(target,levels,format,width,height),wm_storage(target,WM_TEXTURE,(GLint)format,width,height,0))
WM_VOID(glRenderbufferStorage,(GLenum target,GLenum format,GLsizei width,GLsizei height),(target,format,width,height),wm_storage(target,WM_RENDERBUFFER,(GLint)format,width,height,0))
WM_VOID(glRenderbufferStorageMultisample,(GLenum target,GLsizei samples,GLenum format,GLsizei width,GLsizei height),(target,samples,format,width,height),wm_storage(target,WM_RENDERBUFFER,(GLint)format,width,height,samples))
WM_VOID(glRenderbufferStorageMultisampleEXT,(GLenum target,GLsizei samples,GLenum format,GLsizei width,GLsizei height),(target,samples,format,width,height),wm_storage(target,WM_RENDERBUFFER,(GLint)format,width,height,samples))
WM_VOID(glRenderbufferStorageMultisampleIMG,(GLenum target,GLsizei samples,GLenum format,GLsizei width,GLsizei height),(target,samples,format,width,height),wm_storage(target,WM_RENDERBUFFER,(GLint)format,width,height,samples))
WM_VOID(glRenderbufferStorageMultisampleANGLE,(GLenum target,GLsizei samples,GLenum format,GLsizei width,GLsizei height),(target,samples,format,width,height),wm_storage(target,WM_RENDERBUFFER,(GLint)format,width,height,samples))
WM_VOID(glFramebufferTexture2D,(GLenum target,GLenum attachment,GLenum textarget,GLuint texture,GLint level),(target,attachment,textarget,texture,level),wm_attach(target,attachment,texture,WM_TEXTURE,level,-1))
WM_VOID(glFramebufferTexture2DMultisampleEXT,(GLenum target,GLenum attachment,GLenum textarget,GLuint texture,GLint level,GLsizei samples),(target,attachment,textarget,texture,level,samples),wm_attach(target,attachment,texture,WM_TEXTURE,level,samples))
WM_VOID(glFramebufferTexture2DMultisampleIMG,(GLenum target,GLenum attachment,GLenum textarget,GLuint texture,GLint level,GLsizei samples),(target,attachment,textarget,texture,level,samples),wm_attach(target,attachment,texture,WM_TEXTURE,level,samples))
WM_VOID(glFramebufferRenderbuffer,(GLenum target,GLenum attachment,GLenum rbtarget,GLuint renderbuffer),(target,attachment,rbtarget,renderbuffer),wm_attach(target,attachment,renderbuffer,WM_RENDERBUFFER,0,-1))
WM_VOID(glEGLImageTargetTexture2DOES,(GLenum target,void *image),(target,image),wm_image_target(target,image,WM_TEXTURE))
WM_VOID(glEGLImageTargetRenderbufferStorageOES,(GLenum target,void *image),(target,image),wm_image_target(target,image,WM_RENDERBUFFER))
WM_GL_RET(GLuint,glCreateShader,(GLenum type),(type),if(result)wm_shader_created(result,type))
WM_GL_RET(GLuint,glCreateProgram,(void),(),if(result)wm_program_created(result))
WM_VOID(glShaderSource,(GLuint shader,GLsizei count,const GLchar *const *strings,const GLint *lengths),(shader,count,strings,lengths),wm_shader_source(shader,count,strings,lengths))
WM_VOID(glAttachShader,(GLuint program,GLuint shader),(program,shader),wm_attach_shader(program,shader))
WM_VOID(glLinkProgram,(GLuint program),(program),wm_link_program(program))
WM_VOID(glProgramBinary,(GLuint program,GLenum format,const void *binary,GLsizei length),(program,format,binary,length),wm_binary_program(program))
WM_VOID(glProgramBinaryOES,(GLuint program,GLenum format,const void *binary,GLint length),(program,format,binary,length),wm_binary_program(program))
WM_VOID(glClear,(GLbitfield mask),(mask),wm_clear(mask,call_begin,call_end))
WM_VOID(glCopyTexImage2D,(GLenum target,GLint level,GLenum format,GLint x,GLint y,GLsizei w,GLsizei h,GLint border),(target,level,format,x,y,w,h,border),if(level==0)wm_storage(target,WM_TEXTURE,(GLint)format,w,h,0);wm_copy("glCopyTexImage2D",target,level,0,0,x,y,w,h,call_begin,call_end))
WM_VOID(glCopyTexSubImage2D,(GLenum target,GLint level,GLint xo,GLint yo,GLint x,GLint y,GLsizei w,GLsizei h),(target,level,xo,yo,x,y,w,h),wm_copy("glCopyTexSubImage2D",target,level,xo,yo,x,y,w,h,call_begin,call_end))
WM_VOID(glBlitFramebuffer,(GLint sx0,GLint sy0,GLint sx1,GLint sy1,GLint dx0,GLint dy0,GLint dx1,GLint dy1,GLbitfield mask,GLenum filter),(sx0,sy0,sx1,sy1,dx0,dy0,dx1,dy1,mask,filter),wm_blit("glBlitFramebuffer",sx0,sy0,sx1,sy1,dx0,dy0,dx1,dy1,mask,filter,call_begin,call_end))
WM_VOID(glBlitFramebufferANGLE,(GLint sx0,GLint sy0,GLint sx1,GLint sy1,GLint dx0,GLint dy0,GLint dx1,GLint dy1,GLbitfield mask,GLenum filter),(sx0,sy0,sx1,sy1,dx0,dy0,dx1,dy1,mask,filter),wm_blit("glBlitFramebufferANGLE",sx0,sy0,sx1,sy1,dx0,dy0,dx1,dy1,mask,filter,call_begin,call_end))
WM_VOID(glBlitFramebufferEXT,(GLint sx0,GLint sy0,GLint sx1,GLint sy1,GLint dx0,GLint dy0,GLint dx1,GLint dy1,GLbitfield mask,GLenum filter),(sx0,sy0,sx1,sy1,dx0,dy0,dx1,dy1,mask,filter),wm_blit("glBlitFramebufferEXT",sx0,sy0,sx1,sy1,dx0,dy0,dx1,dy1,mask,filter,call_begin,call_end))
WM_VOID(glBlitFramebufferNV,(GLint sx0,GLint sy0,GLint sx1,GLint sy1,GLint dx0,GLint dy0,GLint dx1,GLint dy1,GLbitfield mask,GLenum filter),(sx0,sy0,sx1,sy1,dx0,dy0,dx1,dy1,mask,filter),wm_blit("glBlitFramebufferNV",sx0,sy0,sx1,sy1,dx0,dy0,dx1,dy1,mask,filter,call_begin,call_end))
WM_VOID(glDrawArrays,(GLenum mode,GLint first,GLsizei count),(mode,first,count),wm_draw("glDrawArrays",mode,count,1,call_begin,call_end))
WM_VOID(glDrawElements,(GLenum mode,GLsizei count,GLenum type,const void *indices),(mode,count,type,indices),wm_draw("glDrawElements",mode,count,1,call_begin,call_end))
WM_VOID(glDrawArraysInstanced,(GLenum mode,GLint first,GLsizei count,GLsizei instances),(mode,first,count,instances),wm_draw("glDrawArraysInstanced",mode,count,instances,call_begin,call_end))
WM_VOID(glDrawElementsInstanced,(GLenum mode,GLsizei count,GLenum type,const void *indices,GLsizei instances),(mode,count,type,indices,instances),wm_draw("glDrawElementsInstanced",mode,count,instances,call_begin,call_end))

struct WmNamedProc { const char *name; WmProc function; };
#define WM_ENTRY(name) {#name,(WmProc)name}
static const struct WmNamedProc wm_wrappers[]={
    WM_ENTRY(eglMakeCurrent),WM_ENTRY(eglCreateContext),WM_ENTRY(eglDestroyContext),WM_ENTRY(eglCreateImageKHR),WM_ENTRY(eglCreateImage),WM_ENTRY(eglDestroyImageKHR),WM_ENTRY(eglDestroyImage),
    WM_ENTRY(glViewport),WM_ENTRY(glScissor),WM_ENTRY(glEnable),WM_ENTRY(glDisable),WM_ENTRY(glUseProgram),WM_ENTRY(glActiveTexture),WM_ENTRY(glBindTexture),WM_ENTRY(glBindFramebuffer),WM_ENTRY(glBindRenderbuffer),
    WM_ENTRY(glDeleteTextures),WM_ENTRY(glDeleteRenderbuffers),WM_ENTRY(glDeleteFramebuffers),
    WM_ENTRY(glClear),WM_ENTRY(glCopyTexImage2D),WM_ENTRY(glCopyTexSubImage2D),WM_ENTRY(glBlitFramebuffer),WM_ENTRY(glBlitFramebufferANGLE),WM_ENTRY(glBlitFramebufferEXT),WM_ENTRY(glBlitFramebufferNV),
    WM_ENTRY(glBlendFunc),WM_ENTRY(glBlendFuncSeparate),WM_ENTRY(glBlendEquation),WM_ENTRY(glBlendEquationSeparate),WM_ENTRY(glColorMask),WM_ENTRY(glTexImage2D),WM_ENTRY(glTexStorage2D),WM_ENTRY(glTexStorage2DEXT),
    WM_ENTRY(glRenderbufferStorage),WM_ENTRY(glRenderbufferStorageMultisample),WM_ENTRY(glRenderbufferStorageMultisampleEXT),WM_ENTRY(glRenderbufferStorageMultisampleIMG),WM_ENTRY(glRenderbufferStorageMultisampleANGLE),
    WM_ENTRY(glFramebufferTexture2D),WM_ENTRY(glFramebufferTexture2DMultisampleEXT),WM_ENTRY(glFramebufferTexture2DMultisampleIMG),WM_ENTRY(glFramebufferRenderbuffer),WM_ENTRY(glEGLImageTargetTexture2DOES),WM_ENTRY(glEGLImageTargetRenderbufferStorageOES),
    WM_ENTRY(glCreateShader),WM_ENTRY(glCreateProgram),WM_ENTRY(glShaderSource),WM_ENTRY(glAttachShader),WM_ENTRY(glLinkProgram),WM_ENTRY(glProgramBinary),WM_ENTRY(glProgramBinaryOES),WM_ENTRY(glDrawArrays),WM_ENTRY(glDrawElements),WM_ENTRY(glDrawArraysInstanced),WM_ENTRY(glDrawElementsInstanced)};
WmProc eglGetProcAddress(const char *name)
{
    int incoming=errno;typedef WmProc(*Fn)(const char *);static _Atomic(void*) cached;void *p=atomic_load(&cached);if(!p){p=wm_resolve("eglGetProcAddress",true);atomic_store(&cached,p);}Fn fn=NULL;memcpy(&fn,&p,sizeof p);
    if(!fn){errno=ENOSYS;return NULL;}errno=incoming;WmProc result=fn(name);int saved=errno;
    if(result&&name&&wm_active())for(unsigned i=0;i<sizeof wm_wrappers/sizeof wm_wrappers[0];++i)if(strcmp(name,wm_wrappers[i].name)==0){result=wm_wrappers[i].function;atomic_fetch_add(&wm.getproc_wrapped,1);break;}
    errno=saved;return result;
}
WmProc (*epoxy_eglGetProcAddress)(const char *)=eglGetProcAddress;

struct WmSubmit {uint32_t fence,pipe,exec_state,nr_bos,nr_relocs,stream_size;uint64_t bos,relocs,stream;uint32_t flags;int32_t fence_fd;uint64_t pmrs;uint32_t nr_pmrs,pad;};
_Static_assert(sizeof(struct WmSubmit)==72,"etnaviv submit ABI");
int drmCommandWriteRead(int fd,unsigned long command,void *data,unsigned long size)
{
    int incoming=errno;typedef int(*Fn)(int,unsigned long,void*,unsigned long);static _Atomic(void*) cached;void *p=atomic_load(&cached);if(!p){p=dlsym(RTLD_NEXT,"drmCommandWriteRead");atomic_store(&cached,p);}Fn fn=NULL;memcpy(&fn,&p,sizeof p);
    if(!fn){errno=ENOSYS;return -1;}errno=incoming;int result=fn(fd,command,data,size),saved=errno;
    if(command==6&&size==72&&result==0&&data&&wm_active()){
        struct WmSubmit s;if(wm_safe_read(data,&s,sizeof s)){unsigned ctx=wm_current?wm_current->id:0,off;struct WmLine *l=wm_record("submit",&off);if(l)wm_publish(l,snprintf(l->text+off,sizeof l->text-off,",\"context\":%u,\"pipe\":%u,\"fence\":%u,\"flags\":%u,\"stream_bytes\":%u,\"bos\":%u}\n",ctx,s.pipe,s.fence,s.flags,s.stream_size,s.nr_bos),off);}
    }errno=saved;return result;
}
__attribute__((destructor))static void wm_shutdown(void)
{
    int saved=errno;if(wm.pid==getpid()&&atomic_load(&wm.started)){pthread_mutex_lock(&wm_admission_mutex);atomic_store(&wm.stop,true);pthread_mutex_unlock(&wm_admission_mutex);pthread_join(wm.writer,NULL);}errno=saved;
}
