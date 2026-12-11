/* GTK background audit; narrowly gated, explicitly requested bounded bypass. */
#define _GNU_SOURCE
#include <cairo.h>
#include <dlfcn.h>
#include <elf.h>
#include <errno.h>
#include <fcntl.h>
#include <link.h>
#include <pthread.h>
#include <stdarg.h>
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
#include "opaque-tracker.h"

typedef unsigned GLenum,GLuint,EGLenum,EGLBoolean;
typedef int GLint,GLsizei,EGLint;
typedef intptr_t EGLAttrib;
typedef void *EGLDisplay,*EGLContext,*EGLSurface,*EGLImage,*EGLConfig,*EGLClientBuffer;
typedef void (*Proc)(void);
typedef struct _GdkWindow GdkWindow;

#define LINE_BYTES 1152
struct Line { _Atomic bool ready; size_t size; char data[LINE_BYTES]; };
static struct {pid_t pid;unsigned capacity;uint64_t deadline;int fd;pthread_t writer;struct Line *lines;
    _Atomic uint64_t next,dropped,calls;_Atomic bool started,stop;_Atomic int io_error;} log_state;
static pthread_once_t init_once=PTHREAD_ONCE_INIT;
static pthread_mutex_t admission=PTHREAD_MUTEX_INITIALIZER,providers=PTHREAD_MUTEX_INITIALIZER;
static void *egl_provider,*gl_provider;
static _Thread_local unsigned depth;
static _Thread_local uint64_t scope_id;
static _Thread_local unsigned region_gate;
static _Thread_local EGLContext current_context;
static _Thread_local bool context_known;
static _Thread_local EGLDisplay current_display;
static _Thread_local uint64_t current_generation;
static _Thread_local bool scope_native;
static _Thread_local unsigned scope_skipped;
static struct OtState tracker;
static pthread_mutex_t tracker_mutex=PTHREAD_MUTEX_INITIALIZER;
static bool treatment_requested,preflight_confirmed;
static _Atomic uint64_t skipped_total;
static _Thread_local GLuint page_texture;
static _Thread_local unsigned scope_maps,scope_uploads,scope_draws;
static uintptr_t gdk_start,gdk_end;
static unsigned long gdk_symbol_offset;
static bool gdk_symbol_valid;
static pthread_once_t gdk_once=PTHREAD_ONCE_INIT;
static void *gdk_provider,*true_gdk_draw;
static int (*window_width)(GdkWindow*),(*window_height)(GdkWindow*),(*window_scale)(GdkWindow*);

static uint64_t now_ns(void){struct timespec t;if(clock_gettime(CLOCK_MONOTONIC,&t))return 0;return (uint64_t)t.tv_sec*1000000000ULL+t.tv_nsec;}
static unsigned option(const char *name,unsigned fallback,unsigned maximum){const char*s=getenv(name);char*end;if(!s||!*s)return fallback;errno=0;unsigned long n=strtoul(s,&end,10);return errno||*end||!n||n>maximum?fallback:(unsigned)n;}
static bool write_all(int fd,const char*p,size_t n){while(n){ssize_t r=write(fd,p,n);if(r<0&&errno==EINTR)continue;if(r<=0)return false;p+=r;n-=(size_t)r;}return true;}
static void summary(unsigned written){char b[400];int n=snprintf(b,sizeof b,"{\"type\":\"summary\",\"ns\":%llu,\"seen\":%llu,\"written\":%u,\"dropped\":%llu,\"gdk_calls\":%llu,\"io_error\":%d}\n",(unsigned long long)now_ns(),(unsigned long long)atomic_load(&log_state.next),written,(unsigned long long)atomic_load(&log_state.dropped),(unsigned long long)atomic_load(&log_state.calls),atomic_load(&log_state.io_error));if(n>0&&(size_t)n<sizeof b&&!write_all(log_state.fd,b,(size_t)n))atomic_store(&log_state.io_error,errno?errno:EIO);}
static void *writer(void*unused){(void)unused;unsigned written=0;uint64_t next_summary=0;for(;;){
    while(written<log_state.capacity&&atomic_load_explicit(&log_state.lines[written].ready,memory_order_acquire)){struct Line*l=&log_state.lines[written];if(!write_all(log_state.fd,l->data,l->size)){atomic_store(&log_state.io_error,errno?errno:EIO);break;}++written;}
    uint64_t n=now_ns();if(n>=next_summary){summary(written);next_summary=n+250000000ULL;}
    pthread_mutex_lock(&admission);if(n>=log_state.deadline)atomic_store(&log_state.stop,true);uint64_t accepted=atomic_load(&log_state.next);if(accepted>log_state.capacity)accepted=log_state.capacity;bool done=atomic_load(&log_state.stop)&&written>=accepted;pthread_mutex_unlock(&admission);
    if(done||atomic_load(&log_state.io_error))break;struct timespec pause={.tv_nsec=50000000};nanosleep(&pause,NULL);
  }summary(written);close(log_state.fd);log_state.fd=-1;return NULL;}
static void init(void){
#ifndef GO_TEST
    char exe[512];ssize_t count=readlink("/proc/self/exe",exe,sizeof exe-1);if(count<0)return;exe[count]=0;const char*base=strrchr(exe,'/');base=base?base+1:exe;if(strncmp(base,"python",6)!=0)return;
#endif
    const char*mode=getenv("MIRROR_GTK_OPAQUE_PAGE_MODE");if(mode&&strcmp(mode,"audit")&&strcmp(mode,"skip-background"))return;
    treatment_requested=mode&&!strcmp(mode,"skip-background");const char*pin=getenv("MIRROR_GTK_OPAQUE_PAGE_GDK_SHA256"),*confirmed=getenv("MIRROR_GTK_OPAQUE_PAGE_AUDIT_CONFIRMED");preflight_confirmed=pin&&!strcmp(pin,"4e6c156bd76bf00ad727cdf5f9760e75da00b4c7f6798aeac97330f171c31be0")&&confirmed&&!strcmp(confirmed,"1");
    log_state.pid=getpid();log_state.capacity=option("MIRROR_GTK_OPAQUE_PAGE_MAX_RECORDS",16384,32768);unsigned seconds=option("MIRROR_GTK_OPAQUE_PAGE_SECONDS",90,90);uint64_t start=now_ns();log_state.deadline=start+(uint64_t)seconds*1000000000ULL;
    log_state.lines=calloc(log_state.capacity,sizeof *log_state.lines);if(!log_state.lines){atomic_store(&log_state.io_error,ENOMEM);return;}
    const char*dir=getenv("MIRROR_GTK_OPAQUE_PAGE_DIR");if(!dir||!*dir)dir="/tmp";char path[512];int n=snprintf(path,sizeof path,"%s/mirror-gtk-opaque-page-v1-%d.jsonl",dir,log_state.pid);if(n<0||(size_t)n>=sizeof path){atomic_store(&log_state.io_error,ENAMETOOLONG);return;}
    log_state.fd=open(path,O_WRONLY|O_CREAT|O_EXCL|O_CLOEXEC|O_NOFOLLOW,0600);if(log_state.fd<0){atomic_store(&log_state.io_error,errno);return;}
    char h[512];n=snprintf(h,sizeof h,"{\"type\":\"header\",\"version\":2,\"mode\":\"%s\",\"preflight_confirmed\":%s,\"pid\":%d,\"start_ns\":%llu,\"deadline_ns\":%llu,\"capacity\":%u,\"identity_semantics\":\"requested API provenance; no new GL queries\"}\n",treatment_requested?"skip-background":"audit",preflight_confirmed?"true":"false",log_state.pid,(unsigned long long)start,(unsigned long long)log_state.deadline,log_state.capacity);
    if(n<0||(size_t)n>=sizeof h||!write_all(log_state.fd,h,(size_t)n)){atomic_store(&log_state.io_error,EIO);close(log_state.fd);return;}
    int e=pthread_create(&log_state.writer,NULL,writer,NULL);if(e){atomic_store(&log_state.io_error,e);close(log_state.fd);return;}atomic_store(&log_state.started,true);
}
static bool active(void){pthread_once(&init_once,init);return log_state.pid==getpid()&&atomic_load(&log_state.started)&&!atomic_load(&log_state.stop)&&!atomic_load(&log_state.io_error)&&now_ns()<log_state.deadline;}
static void event(const char*kind,const char*format,...){if(!active())return;pthread_mutex_lock(&admission);if(atomic_load(&log_state.stop)||now_ns()>=log_state.deadline){pthread_mutex_unlock(&admission);return;}uint64_t seq=atomic_fetch_add(&log_state.next,1);if(seq>=log_state.capacity){atomic_fetch_add(&log_state.dropped,1);pthread_mutex_unlock(&admission);return;}pthread_mutex_unlock(&admission);struct Line*l=&log_state.lines[seq];int a=snprintf(l->data,sizeof l->data,"{\"type\":\"%s\",\"seq\":%llu,\"ns\":%llu,\"tid\":%ld,\"scope\":%llu,\"depth\":%u,\"context\":\"%p\",\"context_known\":%s",kind,(unsigned long long)seq,(unsigned long long)now_ns(),syscall(SYS_gettid),(unsigned long long)scope_id,depth,current_context,context_known?"true":"false");int b=-1;if(a>0&&(size_t)a<sizeof l->data){va_list args;va_start(args,format);b=vsnprintf(l->data+a,sizeof l->data-(size_t)a,format,args);va_end(args);}if(a<0||b<0||(size_t)a+(size_t)b+3>sizeof l->data){atomic_fetch_add(&log_state.dropped,1);strcpy(l->data,"{\"type\":\"record_overflow\"}\n");l->size=strlen(l->data);}else{l->data[a+b]='}';l->data[a+b+1]='\n';l->size=(size_t)a+(size_t)b+2;}atomic_store_explicit(&l->ready,true,memory_order_release);}
static bool safe_read(const void*from,void*to,size_t n){struct iovec a={to,n},b={(void*)from,n};return process_vm_readv(getpid(),&a,1,&b,1,0)==(ssize_t)n;}
static struct OtContext*tracked_current(void){return context_known&&current_generation?ot_context(&tracker,(uintptr_t)current_display,(uintptr_t)current_context,current_generation):NULL;}
static void track_context_create(EGLDisplay d,EGLContext c,EGLContext share){pthread_mutex_lock(&tracker_mutex);ot_create_context(&tracker,(uintptr_t)d,(uintptr_t)c,(uintptr_t)share);pthread_mutex_unlock(&tracker_mutex);}
static void track_current(EGLDisplay d,EGLContext c){current_display=d;current_context=c;context_known=true;pthread_mutex_lock(&tracker_mutex);struct OtContext*p=ot_context(&tracker,(uintptr_t)d,(uintptr_t)c,0);current_generation=p?p->generation:0;pthread_mutex_unlock(&tracker_mutex);}
static void track_context_destroy(EGLDisplay d,EGLContext c){pthread_mutex_lock(&tracker_mutex);ot_destroy_context(&tracker,(uintptr_t)d,(uintptr_t)c);pthread_mutex_unlock(&tracker_mutex);}
static void track_images_destroy(EGLDisplay d,EGLImage image){pthread_mutex_lock(&tracker_mutex);ot_destroy_image(&tracker,(uintptr_t)d,(uintptr_t)image);pthread_mutex_unlock(&tracker_mutex);}
static void track_active(GLenum unit){pthread_mutex_lock(&tracker_mutex);ot_active_unit(tracked_current(),unit);pthread_mutex_unlock(&tracker_mutex);}
static void track_bind(GLenum target,GLuint name){pthread_mutex_lock(&tracker_mutex);ot_bind(&tracker,tracked_current(),target,name);pthread_mutex_unlock(&tracker_mutex);}
static void track_revoke(GLenum target){pthread_mutex_lock(&tracker_mutex);ot_revoke(&tracker,tracked_current(),target);pthread_mutex_unlock(&tracker_mutex);}
static void track_associate(GLenum target,EGLImage image){pthread_mutex_lock(&tracker_mutex);ot_associate(&tracker,tracked_current(),target,(uintptr_t)image);pthread_mutex_unlock(&tracker_mutex);}
static void track_names(GLsizei n,const GLuint*ids,bool generating){GLuint copy[64];bool okay=n>=0&&n<=64&&(!n||safe_read(ids,copy,(size_t)n*sizeof*ids));pthread_mutex_lock(&tracker_mutex);if(!okay)tracker.failed=true;else for(int i=0;i<n;i++){if(generating)ot_generate(&tracker,tracked_current(),copy[i]);else ot_delete_texture(&tracker,tracked_current(),copy[i]);}pthread_mutex_unlock(&tracker_mutex);if(!okay)event("coverage_error",",\"reason\":\"texture_names_unreadable_or_unbounded\"");}
static void track_parameter(GLenum target,GLenum pname){if(pname!=0x2800&&pname!=0x2801&&pname!=0x2802&&pname!=0x2803){pthread_mutex_lock(&tracker_mutex);ot_taint_parameters(&tracker,tracked_current(),target);pthread_mutex_unlock(&tracker_mutex);}}
static bool texture_proven(uint64_t*generation){pthread_mutex_lock(&tracker_mutex);bool yes=ot_proven(&tracker,tracked_current(),page_texture,generation);pthread_mutex_unlock(&tracker_mutex);return yes;}
static bool treatment_gate(bool contained,unsigned long caller,unsigned ordinal,uint64_t*generation){return active()&&treatment_requested&&preflight_confirmed&&depth==1&&scope_native&&contained&&gdk_symbol_valid&&ot_callsite(gdk_symbol_offset,(unsigned long)(gdk_end-gdk_start),caller,ordinal)&&atomic_load(&log_state.dropped)==0&&atomic_load(&log_state.next)<log_state.capacity&&texture_proven(generation);}
static void load_gdk(void){gdk_provider=dlopen("libgdk-3.so.0",RTLD_LAZY|RTLD_LOCAL);if(gdk_provider){true_gdk_draw=dlsym(gdk_provider,"gdk_cairo_draw_from_gl");void*p=dlsym(gdk_provider,"gdk_window_get_width");memcpy(&window_width,&p,sizeof p);p=dlsym(gdk_provider,"gdk_window_get_height");memcpy(&window_height,&p,sizeof p);p=dlsym(gdk_provider,"gdk_window_get_scale_factor");memcpy(&window_scale,&p,sizeof p);}Dl_info d;ElfW(Sym)*sym=NULL;if(true_gdk_draw&&dladdr1(true_gdk_draw,&d,(void**)&sym,RTLD_DL_SYMENT)&&sym&&d.dli_saddr==true_gdk_draw&&sym->st_size){gdk_start=(uintptr_t)true_gdk_draw;gdk_end=gdk_start+sym->st_size;gdk_symbol_offset=(unsigned long)((uintptr_t)true_gdk_draw-(uintptr_t)d.dli_fbase);gdk_symbol_valid=true;}}
static void*resolve(const char*name,int provider){if(!provider){void*p=dlsym(RTLD_NEXT,name);if(!p&&!strcmp(name,"gdk_cairo_draw_from_gl")){pthread_once(&gdk_once,load_gdk);p=true_gdk_draw;}return p;}pthread_mutex_lock(&providers);void**h=provider==1?&egl_provider:&gl_provider;if(!*h)*h=dlopen(provider==1?"libEGL.so.1":"libGLESv2.so.2",RTLD_LAZY|RTLD_LOCAL);void*p=*h?dlsym(*h,name):NULL;if(!p&&strcmp(name,"eglGetProcAddress")){if(!egl_provider)egl_provider=dlopen("libEGL.so.1",RTLD_LAZY|RTLD_LOCAL);void*q=egl_provider?dlsym(egl_provider,"eglGetProcAddress"):NULL;Proc(*fn)(const char*)=NULL;memcpy(&fn,&q,sizeof q);if(fn){Proc f=fn(name);memcpy(&p,&f,sizeof p);}}pthread_mutex_unlock(&providers);return p;}
#define ORIGINAL(name,Fn,provider) static _Atomic(void*) cache;void*p=atomic_load(&cache);if(!p){p=resolve(#name,provider);atomic_store(&cache,p);}Fn fn=NULL;memcpy(&fn,&p,sizeof p)
static bool from_webkit(void*pc){
#ifdef GO_TEST
    (void)pc;return true;
#else
    Dl_info d;if(!dladdr(pc,&d)||!d.dli_fname)return false;const char*b=strrchr(d.dli_fname,'/');b=b?b+1:d.dli_fname;return strncmp(b,"libwebkit2gtk-",14)==0;
#endif
}
static bool direct_gate(void*pc){return depth==1&&scope_id&&gdk_symbol_valid&&(uintptr_t)pc>=gdk_start&&(uintptr_t)pc<gdk_end;}
void gdk_cairo_draw_from_gl(cairo_t*cr,GdkWindow*w,int source,int type,int scale,int x,int y,int width,int height){
    int incoming=errno;typedef void(*Fn)(cairo_t*,GdkWindow*,int,int,int,int,int,int,int);ORIGINAL(gdk_cairo_draw_from_gl,Fn,0);if(!fn){errno=ENOSYS;return;}bool record=active()&&from_webkit(__builtin_return_address(0));if(!record){unsigned previous_depth=depth;uint64_t previous_scope=scope_id;if(scope_id){++depth;scope_id=0;}errno=incoming;fn(cr,w,source,type,scale,x,y,width,height);int saved=errno;depth=previous_depth;scope_id=previous_scope;errno=saved;return;}
    pthread_once(&gdk_once,load_gdk);unsigned old_depth=depth,old_gate=region_gate,old_maps=scope_maps,old_uploads=scope_uploads,old_draws=scope_draws,old_skipped=scope_skipped;bool old_native=scope_native;uint64_t old_scope=scope_id;GLuint old_texture=page_texture;depth++;scope_id=atomic_fetch_add(&log_state.calls,1)+1;region_gate=scope_maps=scope_uploads=scope_draws=scope_skipped=0;scope_native=false;page_texture=(GLuint)source;uint64_t start=now_ns();
    cairo_matrix_t m;cairo_get_matrix(cr,&m);cairo_surface_t*t=cairo_get_target(cr),*g=cairo_get_group_target(cr);double tsx,tsy,tox,toy,gsx,gsy,gox,goy;cairo_surface_get_device_scale(t,&tsx,&tsy);cairo_surface_get_device_offset(t,&tox,&toy);cairo_surface_get_device_scale(g,&gsx,&gsy);cairo_surface_get_device_offset(g,&gox,&goy);cairo_rectangle_list_t*clip=cairo_copy_clip_rectangle_list(cr);bool contained=clip&&clip->status==CAIRO_STATUS_SUCCESS&&clip->num_rectangles>=0&&clip->num_rectangles<=64;int rects=clip?clip->num_rectangles:-1;if(clip&&contained)for(int i=0;i<rects;++i){cairo_rectangle_t r=clip->rectangles[i];if(!(r.x>=0&&r.y>=0&&r.width>=0&&r.height>=0&&r.x+r.width<=1080&&r.y+r.height<=1920))contained=false;}if(clip)cairo_rectangle_list_destroy(clip);
    event("gdk_enter",",\"texture\":%u,\"source_type\":%d,\"buffer_scale\":%d,\"source_rect\":[%d,%d,%d,%d],\"matrix\":[%.17g,%.17g,%.17g,%.17g,%.17g,%.17g],\"target_scale_offset\":[%.17g,%.17g,%.17g,%.17g],\"group_scale_offset\":[%.17g,%.17g,%.17g,%.17g],\"clip_rectangles\":%d,\"clip_contained\":%s,\"cairo_status\":%d,\"gdk_symbol_valid\":%s,\"gdk_symbol_offset\":%lu,\"gdk_symbol_size\":%lu",page_texture,type,scale,x,y,width,height,m.xx,m.yx,m.xy,m.yy,m.x0,m.y0,tsx,tsy,tox,toy,gsx,gsy,gox,goy,rects,contained?"true":"false",cairo_status(cr),gdk_symbol_valid?"true":"false",gdk_symbol_offset,(unsigned long)(gdk_end-gdk_start));
    int ww=w&&window_width?window_width(w):0,wh=w&&window_height?window_height(w):0,ws=w&&window_scale?window_scale(w):0;double matrix[6]={m.xx,m.yx,m.xy,m.yy,m.x0,m.y0},target_info[4]={tsx,tsy,tox,toy},group_info[4]={gsx,gsy,gox,goy};scope_native=ot_native_geometry(type,scale,x,y,width,height,ws,ww,wh,matrix,target_info,group_info,cairo_status(cr)==CAIRO_STATUS_SUCCESS&&cairo_surface_status(t)==CAIRO_STATUS_SUCCESS&&cairo_surface_status(g)==CAIRO_STATUS_SUCCESS,contained,rects);event("scope_geometry",",\"native\":%s,\"window_width\":%d,\"window_height\":%d,\"window_scale\":%d",scope_native?"true":"false",ww,wh,ws);
    errno=incoming;fn(cr,w,source,type,scale,x,y,width,height);int saved=errno;event("gdk_exit",",\"texture\":%u,\"duration_ns\":%llu,\"region_queries\":%u,\"map_calls\":%u,\"upload_calls\":%u,\"draw_calls\":%u",page_texture,(unsigned long long)(now_ns()-start),region_gate,scope_maps,scope_uploads,scope_draws);
    event("treatment_scope",",\"skipped\":%u,\"total_skipped\":%llu",scope_skipped,(unsigned long long)atomic_load(&skipped_total));depth=old_depth;scope_id=old_scope;region_gate=old_gate;page_texture=old_texture;scope_maps=old_maps;scope_uploads=old_uploads;scope_draws=old_draws;scope_skipped=old_skipped;scope_native=old_native;errno=saved;
}
cairo_bool_t cairo_region_is_empty(const cairo_region_t*r){int incoming=errno;typedef cairo_bool_t(*Fn)(const cairo_region_t*);ORIGINAL(cairo_region_is_empty,Fn,0);if(!fn){errno=ENOSYS;return 1;}errno=incoming;cairo_bool_t result=fn(r),returned=result;int saved=errno;void*pc=__builtin_return_address(0);if(active()&&direct_gate(pc)){++region_gate;cairo_rectangle_int_t ext;cairo_region_get_extents(r,&ext);int n=cairo_region_num_rectangles(r);bool contained=cairo_region_status(r)==CAIRO_STATUS_SUCCESS&&n>=0&&n<=64;if(contained)for(int i=0;i<n;++i){cairo_rectangle_int_t q;cairo_region_get_rectangle(r,i,&q);if(q.x<0||q.y<0||q.width<0||q.height<0||(int64_t)q.x+q.width>1080||(int64_t)q.y+q.height>1920)contained=false;}unsigned long caller=(unsigned long)((uintptr_t)pc-gdk_start);uint64_t generation=0;bool proven=texture_proven(&generation),eligible=treatment_gate(contained,caller,region_gate,&generation);if(!result&&eligible){returned=1;++scope_skipped;atomic_fetch_add(&skipped_total,1);}event("region_query",",\"ordinal\":%u,\"real_empty\":%s,\"returned_empty\":%s,\"rectangles\":%d,\"extents\":[%d,%d,%d,%d],\"contained\":%s,\"caller_symbol_offset\":%lu,\"texture_proven\":%s,\"texture_generation\":%llu,\"eligible\":%s",region_gate,result?"true":"false",returned?"true":"false",n,ext.x,ext.y,ext.width,ext.height,contained?"true":"false",caller,proven?"true":"false",(unsigned long long)generation,eligible?"true":"false");}errno=saved;return returned;}
cairo_surface_t*cairo_surface_map_to_image(cairo_surface_t*s,const cairo_rectangle_int_t*e){int incoming=errno;typedef cairo_surface_t*(*Fn)(cairo_surface_t*,const cairo_rectangle_int_t*);ORIGINAL(cairo_surface_map_to_image,Fn,0);if(!fn){errno=ENOSYS;return NULL;}uint64_t start=now_ns();errno=incoming;cairo_surface_t*r=fn(s,e);int saved=errno;if(scope_id&&active()){++scope_maps;cairo_rectangle_int_t q={0};bool known=e&&safe_read(e,&q,sizeof q);event("map_image",",\"region_ordinal\":%u,\"duration_ns\":%llu,\"rect_known\":%s,\"rect\":[%d,%d,%d,%d],\"status\":%d,\"image_width\":%d,\"image_height\":%d",region_gate,(unsigned long long)(now_ns()-start),known?"true":"false",q.x,q.y,q.width,q.height,r?(int)cairo_surface_status(r):-1,r?cairo_image_surface_get_width(r):0,r?cairo_image_surface_get_height(r):0);}errno=saved;return r;}

static void import_event(EGLDisplay display,EGLContext context,EGLClientBuffer buffer,EGLImage image,EGLenum target,const void*attrs,bool wide){int64_t values[3]={0};unsigned known=0;bool terminated=false,readable=attrs!=NULL,duplicates=false;for(unsigned i=0;readable&&i<128;i+=2){intptr_t key=0,value=0;if(wide){EGLAttrib a,b;if(!safe_read((const EGLAttrib*)attrs+i,&a,sizeof a)){readable=false;break;}key=a;if(key==0x3038){terminated=true;break;}if(!safe_read((const EGLAttrib*)attrs+i+1,&b,sizeof b)){readable=false;break;}value=b;}else{EGLint a,b;if(!safe_read((const EGLint*)attrs+i,&a,sizeof a)){readable=false;break;}key=a;if(key==0x3038){terminated=true;break;}if(!safe_read((const EGLint*)attrs+i+1,&b,sizeof b)){readable=false;break;}value=b;}unsigned bit=key==0x3057?1:key==0x3056?2:key==0x3271?4:0;if(bit){if(known&bit)duplicates=true;known|=bit;values[bit==1?0:bit==2?1:2]=value;}}bool complete=readable&&terminated&&!duplicates;bool opaque=complete&&known==7&&target==0x3270&&!context&&!buffer&&values[0]==1080&&values[1]==1920&&(uint64_t)values[2]==OT_XR24;pthread_mutex_lock(&tracker_mutex);ot_import(&tracker,(uintptr_t)display,(uintptr_t)image,opaque);pthread_mutex_unlock(&tracker_mutex);event("egl_import",",\"display\":\"%p\",\"image\":\"%p\",\"target\":%u,\"known\":%u,\"width\":%lld,\"height\":%lld,\"fourcc\":%llu,\"attributes_complete\":%s,\"opaque_import\":%s",display,image,target,known,(long long)values[0],(long long)values[1],(unsigned long long)values[2],complete?"true":"false",opaque?"true":"false");}
#define GL_VOID(name,params,args,after) void name params{int incoming=errno;typedef void(*Fn)params;ORIGINAL(name,Fn,2);if(!fn){errno=ENOSYS;return;}uint64_t start=now_ns();errno=incoming;fn args;int saved=errno;if(active()){after;}(void)start;errno=saved;} void(*epoxy_##name)params=name;
#define EGL_RET(type,name,params,args,after) type name params{int incoming=errno;typedef type(*Fn)params;ORIGINAL(name,Fn,1);if(!fn){errno=ENOSYS;return (type)0;}errno=incoming;type result=fn args;int saved=errno;if(active()){after;}errno=saved;return result;} type(*epoxy_##name)params=name;
EGL_RET(EGLContext,eglCreateContext,(EGLDisplay d,EGLConfig config,EGLContext share,const EGLint*a),(d,config,share,a),if(result){track_context_create(d,result,share);event("context_create",",\"created\":\"%p\",\"share\":\"%p\",\"display\":\"%p\"",result,share,d);})
EGL_RET(EGLBoolean,eglMakeCurrent,(EGLDisplay d,EGLSurface draw,EGLSurface read,EGLContext c),(d,draw,read,c),if(result){track_current(d,c);event("context_current",",\"display\":\"%p\",\"generation\":%llu",d,(unsigned long long)current_generation);})
EGL_RET(EGLBoolean,eglDestroyContext,(EGLDisplay d,EGLContext c),(d,c),if(result){track_context_destroy(d,c);event("context_destroy",",\"destroyed\":\"%p\",\"display\":\"%p\"",c,d);})
EGL_RET(EGLImage,eglCreateImageKHR,(EGLDisplay d,EGLContext c,EGLenum t,EGLClientBuffer b,const EGLint*a),(d,c,t,b,a),if(result)import_event(d,c,b,result,t,a,false))
EGL_RET(EGLImage,eglCreateImage,(EGLDisplay d,EGLContext c,EGLenum t,EGLClientBuffer b,const EGLAttrib*a),(d,c,t,b,a),if(result)import_event(d,c,b,result,t,a,true))
EGL_RET(EGLBoolean,eglDestroyImageKHR,(EGLDisplay d,EGLImage image),(d,image),if(result){track_images_destroy(d,image);event("image_destroy",",\"display\":\"%p\",\"image\":\"%p\"",d,image);})
EGL_RET(EGLBoolean,eglDestroyImage,(EGLDisplay d,EGLImage image),(d,image),if(result){track_images_destroy(d,image);event("image_destroy",",\"display\":\"%p\",\"image\":\"%p\"",d,image);})
GL_VOID(glActiveTexture,(GLenum unit),(unit),track_active(unit);event("active_texture",",\"unit\":%u",unit))
GL_VOID(glBindTexture,(GLenum target,GLuint texture),(target,texture),track_bind(target,texture);event("bind_texture",",\"target\":%u,\"texture\":%u",target,texture))
GL_VOID(glEGLImageTargetTexture2DOES,(GLenum target,void*image),(target,image),track_associate(target,image);event("image_texture",",\"target\":%u,\"image\":\"%p\"",target,image))
GL_VOID(glGenTextures,(GLsizei n,GLuint*ids),(n,ids),track_names(n,ids,true);if(n>0&&n<=64){GLuint copy[64];if(safe_read(ids,copy,(size_t)n*sizeof*ids))for(int i=0;i<n;i++)event("texture_generate",",\"texture\":%u",copy[i]);})
GL_VOID(glDeleteTextures,(GLsizei n,const GLuint*ids),(n,ids),track_names(n,ids,false);if(n>0&&n<=64){GLuint copy[64];if(safe_read(ids,copy,(size_t)n*sizeof *ids))for(int i=0;i<n;++i)event("texture_delete",",\"texture\":%u",copy[i]);else event("coverage_error",",\"reason\":\"texture_delete_read\"");}else if(n>64)event("coverage_error",",\"reason\":\"texture_delete_limit\""))
GL_VOID(glTexImage2D,(GLenum target,GLint level,GLint internalformat,GLsizei w,GLsizei h,GLint border,GLenum format,GLenum type,const void*pixels),(target,level,internalformat,w,h,border,format,type,pixels),if(scope_id)++scope_uploads;track_revoke(target);event("texture_storage",",\"call\":\"glTexImage2D\",\"target\":%u,\"level\":%d,\"width\":%d,\"height\":%d,\"format\":%u,\"pixels_present\":%s,\"region_ordinal\":%u,\"duration_ns\":%llu",target,level,w,h,format,pixels?"true":"false",region_gate,(unsigned long long)(now_ns()-start)))
GL_VOID(glTexSubImage2D,(GLenum target,GLint level,GLint x,GLint y,GLsizei w,GLsizei h,GLenum format,GLenum type,const void*pixels),(target,level,x,y,w,h,format,type,pixels),if(scope_id)++scope_uploads;track_revoke(target);event("texture_update",",\"target\":%u,\"level\":%d,\"rect\":[%d,%d,%d,%d],\"pixels_present\":%s,\"region_ordinal\":%u",target,level,x,y,w,h,pixels?"true":"false",region_gate))
GL_VOID(glTexStorage2D,(GLenum target,GLsizei levels,GLenum format,GLsizei w,GLsizei h),(target,levels,format,w,h),track_revoke(target);event("texture_storage",",\"call\":\"glTexStorage2D\",\"target\":%u,\"level\":0,\"width\":%d,\"height\":%d",target,w,h))
GL_VOID(glTexStorage2DEXT,(GLenum target,GLsizei levels,GLenum format,GLsizei w,GLsizei h),(target,levels,format,w,h),track_revoke(target);event("texture_storage",",\"call\":\"glTexStorage2DEXT\",\"target\":%u,\"level\":0,\"width\":%d,\"height\":%d",target,w,h))
GL_VOID(glCopyTexImage2D,(GLenum target,GLint level,GLenum format,GLint x,GLint y,GLsizei w,GLsizei h,GLint border),(target,level,format,x,y,w,h,border),track_revoke(target);event("texture_storage",",\"call\":\"glCopyTexImage2D\",\"target\":%u,\"level\":%d,\"width\":%d,\"height\":%d",target,level,w,h))
GL_VOID(glCopyTexSubImage2D,(GLenum target,GLint level,GLint xo,GLint yo,GLint x,GLint y,GLsizei w,GLsizei h),(target,level,xo,yo,x,y,w,h),track_revoke(target);event("texture_mutation",",\"call\":\"glCopyTexSubImage2D\",\"target\":%u",target))
GL_VOID(glCompressedTexImage2D,(GLenum target,GLint level,GLenum format,GLsizei w,GLsizei h,GLint border,GLsizei bytes,const void*data),(target,level,format,w,h,border,bytes,data),track_revoke(target);event("texture_mutation",",\"call\":\"glCompressedTexImage2D\",\"target\":%u",target))
GL_VOID(glCompressedTexSubImage2D,(GLenum target,GLint level,GLint x,GLint y,GLsizei w,GLsizei h,GLenum format,GLsizei bytes,const void*data),(target,level,x,y,w,h,format,bytes,data),track_revoke(target);event("texture_mutation",",\"call\":\"glCompressedTexSubImage2D\",\"target\":%u",target))
GL_VOID(glGenerateMipmap,(GLenum target),(target),track_revoke(target);event("texture_mutation",",\"call\":\"glGenerateMipmap\",\"target\":%u",target))
GL_VOID(glTexParameteri,(GLenum target,GLenum pname,GLint param),(target,pname,param),track_parameter(target,pname))
GL_VOID(glTexParameterf,(GLenum target,GLenum pname,float param),(target,pname,param),track_parameter(target,pname))
GL_VOID(glTexParameteriv,(GLenum target,GLenum pname,const GLint*params),(target,pname,params),track_parameter(target,pname))
GL_VOID(glTexParameterfv,(GLenum target,GLenum pname,const float*params),(target,pname,params),track_parameter(target,pname))
GL_VOID(glDrawArrays,(GLenum mode,GLint first,GLsizei count),(mode,first,count),if(scope_id){++scope_draws;event("draw",",\"call\":\"glDrawArrays\",\"mode\":%u,\"count\":%d,\"region_ordinal\":%u",mode,count,region_gate);})
GL_VOID(glDrawElements,(GLenum mode,GLsizei count,GLenum type,const void*indices),(mode,count,type,indices),if(scope_id){++scope_draws;event("draw",",\"call\":\"glDrawElements\",\"mode\":%u,\"count\":%d,\"region_ordinal\":%u",mode,count,region_gate);})
struct NamedProc{const char*name;Proc fn;};
#define ENTRY(name) {#name,(Proc)name}
static const struct NamedProc wrappers[]={ENTRY(eglCreateContext),ENTRY(eglMakeCurrent),ENTRY(eglDestroyContext),ENTRY(eglCreateImageKHR),ENTRY(eglCreateImage),ENTRY(eglDestroyImageKHR),ENTRY(eglDestroyImage),ENTRY(glActiveTexture),ENTRY(glBindTexture),ENTRY(glEGLImageTargetTexture2DOES),ENTRY(glGenTextures),ENTRY(glDeleteTextures),ENTRY(glTexImage2D),ENTRY(glTexSubImage2D),ENTRY(glTexStorage2D),ENTRY(glTexStorage2DEXT),ENTRY(glCopyTexImage2D),ENTRY(glCopyTexSubImage2D),ENTRY(glCompressedTexImage2D),ENTRY(glCompressedTexSubImage2D),ENTRY(glGenerateMipmap),ENTRY(glTexParameteri),ENTRY(glTexParameterf),ENTRY(glTexParameteriv),ENTRY(glTexParameterfv),ENTRY(glDrawArrays),ENTRY(glDrawElements)};
Proc eglGetProcAddress(const char*name){int incoming=errno;typedef Proc(*Fn)(const char*);ORIGINAL(eglGetProcAddress,Fn,1);if(!fn){errno=ENOSYS;return NULL;}errno=incoming;Proc r=fn(name);int saved=errno;if(r&&name&&active())for(unsigned i=0;i<sizeof wrappers/sizeof wrappers[0];++i)if(!strcmp(name,wrappers[i].name)){r=wrappers[i].fn;break;}errno=saved;return r;}
Proc(*epoxy_eglGetProcAddress)(const char*)=eglGetProcAddress;
__attribute__((destructor))static void finish(void){int saved=errno;if(log_state.pid==getpid()&&atomic_load(&log_state.started)){pthread_mutex_lock(&admission);atomic_store(&log_state.stop,true);pthread_mutex_unlock(&admission);pthread_join(log_state.writer,NULL);}errno=saved;}
