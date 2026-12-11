
#include "timeline_abi.h"
#include <linux/sync_file.h>
#include <sys/ioctl.h>
#include <assert.h>
#include <errno.h>
#include <stdarg.h>
#include <stdint.h>
#include <string.h>
static unsigned counts[64],snapshots[64];
const char *g_source_get_name(GSource *source){
 assert(source);errno=EACCES;
 return (uintptr_t)source==0x100?"[WebKit] Fence monitor":"other";
}
gpointer g_source_add_unix_fd(GSource *source,gint fd,GIOCondition condition){
 assert(errno==EINTR);assert(condition==G_IO_IN);assert(fd>=42&&fd<=51);
 errno=ERANGE;return fd==51?NULL:(gpointer)(((uintptr_t)source<<8)+(unsigned)fd);
}
void g_source_remove_unix_fd(GSource *source,gpointer tag){
 assert(errno==EINTR);assert(source);assert(tag);errno=ENOSPC;
}
int ioctl(int fd,unsigned long request,...){
 assert(request==SYNC_IOC_FILE_INFO);assert(fd>=42&&fd<=49);counts[fd]++;
 va_list args;va_start(args,request);struct sync_file_info *info=va_arg(args,struct sync_file_info*);va_end(args);
 assert(info->flags==0&&info->pad==0);
 if(!info->num_fences)snapshots[fd]++;
 int registration=snapshots[fd]&1;
 if(fd==43){errno=EBADF;return -1;}
 if(!info->num_fences){
  assert(!info->sync_fence_info);
  info->status=registration?0:1;
  info->num_fences=fd==44?9:fd==46?0:fd==48?3:fd==49?8:1;
  if(fd==49)memcpy(info->name,"0123456789abcdefghijklmnopqrstuv",32);
  else strcpy(info->name,registration?"drm_sched-mock4711-12345":"signaled-generic");
  errno=EAGAIN;return 0;
 }
 assert(info->num_fences<=8&&info->sync_fence_info);
 if(fd==45){errno=EIO;return -1;}
 if(fd==47){info->num_fences=2;errno=EAGAIN;return 0;}
 /* Simulate signaling between the first and second registration ioctls. */
 if(registration&&fd==42){strcpy(info->name,"signaled-after-count");info->status=1;}
 struct sync_fence_info *rows=(struct sync_fence_info*)(uintptr_t)info->sync_fence_info;
 for(unsigned i=0;i<info->num_fences;i++){
  memset(&rows[i],0,sizeof(rows[i]));
  strcpy(rows[i].obj_name,"mock-gpu-timeline");strcpy(rows[i].driver_name,"mock-etnaviv");
  rows[i].status=registration?(fd==42?1:0):fd==48?(i==0?1:i==1?0:-5):1;
  rows[i].timestamp_ns=registration?(fd==42?999:0):fd==48?(i==0?111:i==1?0:222):fd==42?UINT64_C(111222333444):1000+i;
 }
 errno=EAGAIN;return 0;
}
void verify_mock(void){
 assert(counts[42]==8);assert(counts[43]==2);assert(counts[44]==2);
 assert(counts[45]==4);assert(counts[46]==2);assert(counts[47]==4);
 assert(counts[48]==4);assert(counts[49]==4);
 assert(!counts[50]&&!counts[51]);
}
