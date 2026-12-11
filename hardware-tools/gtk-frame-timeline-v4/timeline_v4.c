#define _GNU_SOURCE
#include "timeline_abi.h"
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/ioctl.h>
#include <linux/sync_file.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

enum { DRAW_GL=1, END_FRAME, QUEUE_DRAW, FENCE_ADD, FENCE_REMOVE, FENCE_QUERY, FENCE_SIGNAL, FENCE_NAME, FENCE_MAP, FENCE_REG_QUERY, FENCE_REG_COMPONENT, FENCE_REG_NAME, FENCE_REG_FILE_NAME };
enum { ENTER=0, EXIT=1, CAPACITY=4096 };
struct event { uint64_t ns, sequence, call, tid, object, aux0, aux1; int64_t a0,a1,a2,a3; uint32_t kind,phase; };
struct header { char magic[8];uint32_t event_size,count;uint64_t pid,dropped,flushed_ns; };
_Static_assert(sizeof(struct event)==96,"event ABI size");
_Static_assert(sizeof(struct header)==40,"header ABI size");
static struct event ring[CAPACITY],snapshot[CAPACITY];
static unsigned used;
struct tracked_fence { GSource *source;gpointer tag;int fd,valid; };
static struct tracked_fence tracked[128];
static atomic_flag tracked_lock=ATOMIC_FLAG_INIT;
static int remember_fence(GSource *source,gpointer tag,int fd) {
 if(atomic_flag_test_and_set_explicit(&tracked_lock,memory_order_acquire))return -4;
 int slot=-1;
 for(unsigned i=0;i<128;i++){if(tracked[i].valid&&tracked[i].source==source&&tracked[i].tag==tag){slot=(int)i;break;}if(!tracked[i].valid&&slot<0)slot=(int)i;}
 if(slot>=0)tracked[slot]=(struct tracked_fence){source,tag,fd,1};
 atomic_flag_clear_explicit(&tracked_lock,memory_order_release);return slot>=0?0:-3;
}
static int take_fence(GSource *source,gpointer tag,int *fd) {
 if(atomic_flag_test_and_set_explicit(&tracked_lock,memory_order_acquire))return -4;
 int found=0;
 for(unsigned i=0;i<128;i++)if(tracked[i].valid&&tracked[i].source==source&&tracked[i].tag==tag){*fd=tracked[i].fd;tracked[i].valid=0;found=1;break;}
 atomic_flag_clear_explicit(&tracked_lock,memory_order_release);return found?0:-3;
}
static atomic_flag ring_lock=ATOMIC_FLAG_INIT,flush_lock=ATOMIC_FLAG_INIT;
static _Atomic uint64_t call_counter,sequence_counter,dropped,next_flush;
static _Thread_local uint64_t thread_id;
static int log_fd=-1,log_attempted;
static const uint64_t interval=UINT64_C(5000000000);
static uint64_t now_ns(void) { struct timespec t;if(clock_gettime(CLOCK_MONOTONIC,&t))return 0;return (uint64_t)t.tv_sec*UINT64_C(1000000000)+(uint64_t)t.tv_nsec; }
static void resolve(void *target,size_t size,const char *name) {
 void *symbol=dlsym(RTLD_NEXT,name);
 if(!symbol) {
  const char *soname=!strncmp(name,"g_source_",9)?"libglib-2.0.so.0":!strncmp(name,"gtk_",4)?"libgtk-3.so.0":"libgdk-3.so.0";
  void *loaded=dlopen(soname,RTLD_LAZY|RTLD_NOLOAD);
  if(loaded){symbol=dlsym(loaded,name);if(!symbol)dlclose(loaded);}
 }
 if(!symbol||size!=sizeof(symbol)){fprintf(stderr,"[mirror-gtk-timeline] cannot resolve %s\n",name);abort();}
 memcpy(target,&symbol,size);
}
static void open_log(void) {
 if(log_attempted)return;
 log_attempted=1;char directory[512],path[640];const char *d=getenv("MIRROR_GTK_TIMELINE_DIR");
 if(d&&*d){if(d[0]!='/'||strlen(d)>=sizeof(directory))return;snprintf(directory,sizeof(directory),"%s",d);}
 else snprintf(directory,sizeof(directory),"/tmp/mirror-gtk-timeline-%lu",(unsigned long)getuid());
 if(mkdir(directory,0700)&&errno!=EEXIST)return;
 struct stat st;if(lstat(directory,&st)||!S_ISDIR(st.st_mode)||st.st_uid!=getuid()||(st.st_mode&0077))return;
 snprintf(path,sizeof(path),"%s/timeline-%ld.bin",directory,(long)getpid());
 log_fd=open(path,O_WRONLY|O_CREAT|O_APPEND|O_CLOEXEC|O_NOFOLLOW,0600);
 if(log_fd<0)return;
 if(fstat(log_fd,&st)||!S_ISREG(st.st_mode)||st.st_uid!=getuid()||(st.st_mode&0077)){close(log_fd);log_fd=-1;}
}
static int write_all(const void *data,size_t len) {
 const char *p=data;while(len){ssize_t n=write(log_fd,p,len);if(n<0&&errno==EINTR)continue;if(n<=0)return -1;p+=n;len-=(size_t)n;}return 0;
}
static void flush(uint64_t ns,int final) {
 if(!final&&ns<atomic_load_explicit(&next_flush,memory_order_relaxed))return;
 if(atomic_flag_test_and_set_explicit(&flush_lock,memory_order_acquire))return;
 if(atomic_flag_test_and_set_explicit(&ring_lock,memory_order_acquire)){atomic_flag_clear_explicit(&flush_lock,memory_order_release);return;}
 unsigned count=used;if(count)memcpy(snapshot,ring,count*sizeof(*ring));used=0;
 atomic_flag_clear_explicit(&ring_lock,memory_order_release);
 atomic_store_explicit(&next_flush,ns+interval,memory_order_relaxed);
 if(count){open_log();if(log_fd>=0){struct header h={{'M','M','G','T','K','4',0,0},sizeof(struct event),count,(uint64_t)getpid(),atomic_load_explicit(&dropped,memory_order_relaxed),ns};if(write_all(&h,sizeof(h))||write_all(snapshot,count*sizeof(*snapshot))){close(log_fd);log_fd=-1;}}}
 atomic_flag_clear_explicit(&flush_lock,memory_order_release);
}
static void emit(struct event e) {
 e.ns=now_ns();e.sequence=atomic_fetch_add_explicit(&sequence_counter,1,memory_order_relaxed)+1;
 if(!thread_id)thread_id=(uint64_t)syscall(SYS_gettid);
 e.tid=thread_id;
 uint64_t unset=0;atomic_compare_exchange_strong_explicit(&next_flush,&unset,e.ns+interval,memory_order_relaxed,memory_order_relaxed);
 if(atomic_flag_test_and_set_explicit(&ring_lock,memory_order_acquire))atomic_fetch_add_explicit(&dropped,1,memory_order_relaxed);
 else {if(used<CAPACITY)ring[used++]=e;else atomic_fetch_add_explicit(&dropped,1,memory_order_relaxed);atomic_flag_clear_explicit(&ring_lock,memory_order_release);}
 if(e.phase==EXIT)flush(e.ns,0);
}
static struct event entry(uint32_t kind,void *object,void *aux0,uint64_t aux1,int64_t a0,int64_t a1,int64_t a2,int64_t a3) {
 struct event e={.call=atomic_fetch_add_explicit(&call_counter,1,memory_order_relaxed)+1,.object=(uintptr_t)object,.aux0=(uintptr_t)aux0,.aux1=aux1,.a0=a0,.a1=a1,.a2=a2,.a3=a3,.kind=kind,.phase=ENTER};emit(e);return e;
}
static void leave(struct event e) {e.phase=EXIT;emit(e);}
static void child_reset(void) {memset(tracked,0,sizeof(tracked));atomic_flag_clear(&tracked_lock);used=0;atomic_flag_clear(&ring_lock);atomic_flag_clear(&flush_lock);atomic_store(&call_counter,0);atomic_store(&sequence_counter,0);atomic_store(&dropped,0);atomic_store(&next_flush,0);thread_id=0;if(log_fd>=0)close(log_fd);log_fd=-1;log_attempted=0;}
__attribute__((constructor))static void initialize(void){pthread_atfork(NULL,NULL,child_reset);}
__attribute__((destructor))static void finish(void){if(atomic_load(&next_flush))flush(now_ns(),1);if(log_fd>=0)close(log_fd);}
#define ORIGINAL(NAME,TYPE) static TYPE real_##NAME;static pthread_once_t once_##NAME=PTHREAD_ONCE_INIT;static void resolve_##NAME(void){resolve(&real_##NAME,sizeof(real_##NAME),#NAME);}
#define RESOLVE(NAME) int incoming_errno=errno;pthread_once(&once_##NAME,resolve_##NAME)
#define RETURN_VOID(E) int returned_errno=errno;leave(E);errno=returned_errno

typedef void(*DrawFn)(cairo_t*,GdkWindow*,int,int,int,int,int,int,int);
ORIGINAL(gdk_cairo_draw_from_gl,DrawFn)
void gdk_cairo_draw_from_gl(cairo_t *cr,GdkWindow *window,int source,int type,int scale,int x,int y,int width,int height){
 RESOLVE(gdk_cairo_draw_from_gl);struct event e=entry(DRAW_GL,window,cr,(uint64_t)(uint32_t)type,width,height,source,scale);errno=incoming_errno;
 real_gdk_cairo_draw_from_gl(cr,window,source,type,scale,x,y,width,height);RETURN_VOID(e);
}
typedef void(*EndFn)(GdkWindow*,GdkDrawingContext*);
ORIGINAL(gdk_window_end_draw_frame,EndFn)
void gdk_window_end_draw_frame(GdkWindow *window,GdkDrawingContext *context){RESOLVE(gdk_window_end_draw_frame);struct event e=entry(END_FRAME,window,context,0,0,0,0,0);errno=incoming_errno;real_gdk_window_end_draw_frame(window,context);RETURN_VOID(e);}
typedef void(*QueueFn)(GtkWidget*);
ORIGINAL(gtk_widget_queue_draw,QueueFn)
void gtk_widget_queue_draw(GtkWidget *widget){RESOLVE(gtk_widget_queue_draw);struct event e=entry(QUEUE_DRAW,widget,NULL,0,0,0,0,0);errno=incoming_errno;real_gtk_widget_queue_draw(widget);RETURN_VOID(e);}
typedef const char*(*NameFn)(GSource*);
ORIGINAL(g_source_get_name,NameFn)
static int is_fence(GSource *source){if(!source)return 0;pthread_once(&once_g_source_get_name,resolve_g_source_get_name);const char *name=real_g_source_get_name(source);return name&&!strcmp(name,"[WebKit] Fence monitor");}
_Static_assert(sizeof(struct sync_file_info)==56,"sync_file_info ABI");
_Static_assert(sizeof(struct sync_fence_info)==80,"sync_fence_info ABI");
/* One read-only snapshot, bounded to eight records. No poll/wait or fd ownership changes. */
static void query_fence(struct event removal,int fd,int mapping_status) {
 struct sync_file_info info={0};struct sync_fence_info rows[8];memset(rows,0,sizeof(rows));
 int result=mapping_status,error=0;uint64_t started=now_ns();
 if(!result){
  if(ioctl(fd,SYNC_IOC_FILE_INFO,&info)<0){result=-1;error=errno;}
  else if(info.num_fences>8)result=-2;
  else if(info.num_fences){
   unsigned capacity=info.num_fences;
   info.sync_fence_info=(uint64_t)(uintptr_t)rows;
   if(ioctl(fd,SYNC_IOC_FILE_INFO,&info)<0){result=-1;error=errno;}
   else if(info.num_fences>capacity||info.num_fences>8)result=-5;
  }
 }
 uint64_t ended=now_ns();
 struct event q=removal;q.kind=FENCE_QUERY;q.phase=2;q.aux1=((uint64_t)(uint32_t)info.status<<32)|info.num_fences;
 q.a0=fd;q.a1=result;q.a2=error;q.a3=ended>=started?(int64_t)(ended-started):0;emit(q);
 if(result)return;
 for(unsigned i=0;i<info.num_fences;i++){
  struct event f=removal;f.kind=FENCE_SIGNAL;f.phase=2;f.aux1=rows[i].timestamp_ns;f.a0=fd;f.a1=rows[i].status;f.a2=i;f.a3=info.status;emit(f);
  for(unsigned name_kind=0;name_kind<2;name_kind++){
   struct event n=removal;n.kind=FENCE_NAME;n.phase=2;
   const char *name=name_kind?rows[i].driver_name:rows[i].obj_name;
   memcpy(&n.aux1,name,8);memcpy(&n.a0,name+8,8);memcpy(&n.a1,name+16,8);memcpy(&n.a2,name+24,8);
   n.a3=((uint64_t)i<<32)|name_kind;emit(n);
  }
 }
}

/* Registration-only snapshot after ADD exit. No fence wait or fd mutation.
 * Preserve the first ioctl's name before a second ioctl can observe signaling.
 * All 32 ABI bytes are recorded; the kernel may already have truncated them. */
static void query_registration(struct event registration,int fd) {
 struct sync_file_info info={0};struct sync_fence_info rows[8];
 memset(rows,0,sizeof(rows));
 int result=0,error=0;uint64_t started=now_ns();
 if(ioctl(fd,SYNC_IOC_FILE_INFO,&info)<0){result=-1;error=errno;}
 else {
  struct event name=registration;name.kind=FENCE_REG_FILE_NAME;name.phase=2;
  memcpy(&name.aux1,info.name,8);memcpy(&name.a0,info.name+8,8);
  memcpy(&name.a1,info.name+16,8);memcpy(&name.a2,info.name+24,8);
  name.a3=(int64_t)(((uint64_t)(uint32_t)info.status<<32)|info.num_fences);
  emit(name);
  if(info.num_fences>8)result=-2;
  else if(info.num_fences){
   unsigned capacity=info.num_fences;
   info.sync_fence_info=(uint64_t)(uintptr_t)rows;
   if(ioctl(fd,SYNC_IOC_FILE_INFO,&info)<0){result=-1;error=errno;}
   else if(info.num_fences>capacity||info.num_fences>8)result=-5;
  }
 }
 uint64_t ended=now_ns();
 struct event q=registration;q.kind=FENCE_REG_QUERY;q.phase=2;
 q.aux1=((uint64_t)(uint32_t)info.status<<32)|info.num_fences;
 q.a0=fd;q.a1=result;q.a2=error;
 q.a3=ended>=started?(int64_t)(ended-started):0;emit(q);
 if(result)return;
 for(unsigned i=0;i<info.num_fences;i++){
  struct event f=registration;f.kind=FENCE_REG_COMPONENT;f.phase=2;
  f.aux1=rows[i].timestamp_ns;f.a0=fd;f.a1=rows[i].status;f.a2=i;f.a3=info.status;
  emit(f);
  for(unsigned name_kind=0;name_kind<2;name_kind++){
   struct event n=registration;n.kind=FENCE_REG_NAME;n.phase=2;
   const char *value=name_kind?rows[i].driver_name:rows[i].obj_name;
   memcpy(&n.aux1,value,8);memcpy(&n.a0,value+8,8);
   memcpy(&n.a1,value+16,8);memcpy(&n.a2,value+24,8);
   n.a3=((uint64_t)i<<32)|name_kind;emit(n);
  }
 }
}

typedef gpointer(*AddFn)(GSource*,gint,GIOCondition);
ORIGINAL(g_source_add_unix_fd,AddFn)
gpointer g_source_add_unix_fd(GSource *source,gint fd,GIOCondition condition){
 RESOLVE(g_source_add_unix_fd);if(!is_fence(source)){errno=incoming_errno;return real_g_source_add_unix_fd(source,fd,condition);}
 struct event e=entry(FENCE_ADD,source,NULL,0,fd,condition,0,0);errno=incoming_errno;
 gpointer result=real_g_source_add_unix_fd(source,fd,condition);int returned_errno=errno;e.aux0=(uintptr_t)result;if(result){int status=remember_fence(source,result,fd);if(status){struct event failure=e;failure.kind=FENCE_MAP;failure.phase=2;failure.a1=status;emit(failure);}}leave(e);if(result)query_registration(e,fd);errno=returned_errno;return result;
}
typedef void(*RemoveFn)(GSource*,gpointer);
ORIGINAL(g_source_remove_unix_fd,RemoveFn)
void g_source_remove_unix_fd(GSource *source,gpointer tag){
 RESOLVE(g_source_remove_unix_fd);if(!is_fence(source)){errno=incoming_errno;real_g_source_remove_unix_fd(source,tag);return;}
 struct event e=entry(FENCE_REMOVE,source,tag,0,-1,0,0,0);int fd=-1;int mapping=take_fence(source,tag,&fd);query_fence(e,fd,mapping);errno=incoming_errno;real_g_source_remove_unix_fd(source,tag);RETURN_VOID(e);
}
