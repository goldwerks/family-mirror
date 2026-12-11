/* Included after the runtime state declarations. No GPU calls live here. */
#define MIRROR_GDK_SHA "4e6c156bd76bf00ad727cdf5f9760e75da00b4c7f6798aeac97330f171c31be0"
static uint64_t now_ns(void){struct timespec t;if(clock_gettime(CLOCK_MONOTONIC,&t))return 0;return (uint64_t)t.tv_sec*1000000000ULL+t.tv_nsec;}
static bool write_all(int fd,const char*p,size_t n){while(n){ssize_t r=write(fd,p,n);if(r<0&&errno==EINTR)continue;if(r<=0)return false;p+=r;n-=(size_t)r;}return true;}
static bool sha_fd(int fd,char result[65]){
 struct MirrorSha256 s;ms_init(&s);unsigned char bytes[16384];off_t offset=0;
 for(;;){ssize_t n=pread(fd,bytes,sizeof bytes,offset);if(n<0&&errno==EINTR)continue;if(n<0)return false;if(!n)break;ms_update(&s,bytes,(size_t)n);offset+=n;}
 ms_final(&s,result);return true;
}
static bool file_matches_mapping(void*address,const struct stat*st){
 FILE*f=fopen("/proc/self/maps","re");if(!f)return false;char line[1024];bool matched=false;
 while(fgets(line,sizeof line,f)){unsigned long lo=0,hi=0;unsigned long long offset=0,inode=0;unsigned maj=0,min=0;char perms[5]={0};
  if(sscanf(line,"%lx-%lx %4s %llx %x:%x %llu",&lo,&hi,perms,&offset,&maj,&min,&inode)!=7)continue;
  if((uintptr_t)address>=lo&&(uintptr_t)address<hi){matched=perms[2]=='x'&&inode==(unsigned long long)st->st_ino&&maj==major(st->st_dev)&&min==minor(st->st_dev);break;}}
 fclose(f);return matched;
}
static bool runtime_file_identity(void*symbol,const char*expected,char result[65]){
 Dl_info d;if(!symbol||!dladdr(symbol,&d)||!d.dli_fname||d.dli_fname[0]!='/')return false;
 int fd=open(d.dli_fname,O_RDONLY|O_CLOEXEC);if(fd<0)return false;struct stat before,after;bool okay=false;
 if(!fstat(fd,&before)&&S_ISREG(before.st_mode)&&before.st_size>0&&before.st_size<=64*1024*1024&&file_matches_mapping(symbol,&before)&&sha_fd(fd,result)&&!fstat(fd,&after)){
  okay=before.st_dev==after.st_dev&&before.st_ino==after.st_ino&&before.st_size==after.st_size&&before.st_mtim.tv_sec==after.st_mtim.tv_sec&&before.st_mtim.tv_nsec==after.st_mtim.tv_nsec&&before.st_ctim.tv_sec==after.st_ctim.tv_sec&&before.st_ctim.tv_nsec==after.st_ctim.tv_nsec&&file_matches_mapping(symbol,&after)&&!strcmp(result,expected);}
 close(fd);return okay;
}
static bool kiosk_process(void){
#ifdef GO_TEST
 return true;
#else
 char cmdline[1024];int fd=open("/proc/self/cmdline",O_RDONLY|O_CLOEXEC);if(fd<0)return false;ssize_t n=read(fd,cmdline,sizeof cmdline);close(fd);
 static const char expected[]="/usr/bin/python3\0-B\0/usr/local/lib/family-mirror/kiosk.py\0";
 if(n!=(ssize_t)(sizeof expected-1)||memcmp(cmdline,expected,sizeof expected-1))return false;
 char exe[512];n=readlink("/proc/self/exe",exe,sizeof exe-1);if(n<=0||n>=(ssize_t)sizeof exe-1)return false;exe[n]=0;const char*base=strrchr(exe,'/');base=base?base+1:exe;
 return !strncmp(base,"python3",7);
#endif
}
static bool tracking_ready(void){return runtime_state.pid==getpid()&&atomic_load(&runtime_state.started)&&!atomic_load(&runtime_state.stop);}
static size_t status_json(char*buffer,size_t size){
 unsigned contexts=0,images=0,textures=0;bool failed;
 pthread_mutex_lock(&tracker_mutex);failed=tracker.failed;
 for(unsigned i=0;i<OT_CONTEXTS;i++)contexts+=tracker.contexts[i].alive;
 for(unsigned i=0;i<OT_IMAGES;i++)images+=tracker.images[i].alive;
 for(unsigned i=0;i<OT_TEXTURES;i++)textures+=tracker.textures[i].alive;
 pthread_mutex_unlock(&tracker_mutex);
 int identity=atomic_load_explicit(&runtime_state.identity,memory_order_acquire),io=atomic_load(&runtime_state.io_error);
 bool ready=tracking_ready()&&treatment_requested&&identity==1&&!io&&!failed&&atomic_load(&runtime_state.status_writes)>0;
 const char*reason=!tracking_ready()?"inactive":io?"status-io-failure":failed?"provenance-unavailable":identity<0?"gdk-identity-rejected":identity==0?"gdk-identity-pending":!treatment_requested?"observation-only":!atomic_load(&runtime_state.status_writes)?"status-pending":"ready";
 uint64_t n=now_ns(),uptime=n>=runtime_state.start_ns?n-runtime_state.start_ns:0;
 int count=snprintf(buffer,size,"{\"version\":1,\"pid\":%d,\"mode\":\"%s\",\"tracking_active\":%s,\"treatment_ready\":%s,\"reason\":\"%s\",\"gdk_identity\":%d,\"gdk_sha256\":\"%s\",\"tracker_failed\":%s,\"io_error\":%d,\"uptime_ns\":%llu,\"gdk_calls\":%llu,\"native_scopes\":%llu,\"qualified_region_queries\":%llu,\"skipped_regions\":%llu,\"changed_scopes\":%llu,\"map_calls\":%llu,\"upload_calls\":%llu,\"draw_calls\":%llu,\"gdk_wall_ns\":%llu,\"status_writes\":%llu,\"live_contexts\":%u,\"live_images\":%u,\"live_textures\":%u,\"table_capacities\":[%u,%u,%u]}\n",
  runtime_state.pid,treatment_requested?"enabled":"observe",tracking_ready()?"true":"false",ready?"true":"false",reason,identity,identity?runtime_state.gdk_sha:"",failed?"true":"false",io,(unsigned long long)uptime,
  (unsigned long long)atomic_load(&runtime_state.calls),(unsigned long long)atomic_load(&runtime_state.native_scopes),(unsigned long long)atomic_load(&runtime_state.qualified_queries),(unsigned long long)atomic_load(&skipped_total),(unsigned long long)atomic_load(&runtime_state.changed_scopes),
  (unsigned long long)atomic_load(&runtime_state.maps),(unsigned long long)atomic_load(&runtime_state.uploads),(unsigned long long)atomic_load(&runtime_state.draws),(unsigned long long)atomic_load(&runtime_state.wall_ns),(unsigned long long)atomic_load(&runtime_state.status_writes),contexts,images,textures,OT_CONTEXTS,OT_IMAGES,OT_TEXTURES);
 return count>0&&(size_t)count<size?(size_t)count:0;
}
/* Optional read-only diagnostics; callers provide their own fixed buffer. */
size_t mirror_gtk_runtime_status_json(char*buffer,size_t size){int saved=errno;size_t n=buffer&&size?status_json(buffer,size):0;errno=saved;return n;}
static bool publish_status(void){
 char output[2048];size_t n=status_json(output,sizeof output);if(!n){atomic_store(&runtime_state.io_error,EOVERFLOW);return false;}
 int fd=openat(runtime_state.dirfd,runtime_state.tmp_name,O_WRONLY|O_CREAT|O_EXCL|O_CLOEXEC|O_NOFOLLOW,0600);if(fd<0){atomic_store(&runtime_state.io_error,errno?errno:EIO);return false;}
 bool okay=write_all(fd,output,n);int error=errno; if(close(fd)&&okay){okay=false;error=errno;}
 if(okay&&renameat(runtime_state.dirfd,runtime_state.tmp_name,runtime_state.dirfd,runtime_state.status_name)){okay=false;error=errno;}
 if(!okay){unlinkat(runtime_state.dirfd,runtime_state.tmp_name,0);atomic_store(&runtime_state.io_error,error?error:EIO);return false;}
 atomic_fetch_add(&runtime_state.status_writes,1);return true;
}
static void*status_writer(void*unused){
 (void)unused;for(;;){if(!publish_status())break;pthread_mutex_lock(&runtime_state.wait_mutex);
  if(!atomic_load(&runtime_state.stop)){struct timespec until;clock_gettime(CLOCK_MONOTONIC,&until);until.tv_sec+=5;while(!atomic_load(&runtime_state.stop)){int rc=pthread_cond_clockwait(&runtime_state.wake,&runtime_state.wait_mutex,CLOCK_MONOTONIC,&until);if(rc==ETIMEDOUT)break;if(rc){atomic_store(&runtime_state.io_error,rc);break;}}}
  bool stop=atomic_load(&runtime_state.stop)||atomic_load(&runtime_state.io_error);pthread_mutex_unlock(&runtime_state.wait_mutex);if(stop)break;}
 return NULL;
}
static void init(void){
 if(!kiosk_process())return;const char*mode=getenv("MIRROR_GTK_OPAQUE_RUNTIME_MODE");if(!mode||(strcmp(mode,"enabled")&&strcmp(mode,"observe")))return;
 treatment_requested=!strcmp(mode,"enabled");runtime_state.pid=getpid();runtime_state.start_ns=now_ns();
 const char*dir=getenv("MIRROR_GTK_OPAQUE_RUNTIME_STATUS_DIR");if(!dir||!*dir)dir="/run/family-mirror-kiosk";
 int fd=open(dir,O_RDONLY|O_DIRECTORY|O_CLOEXEC|O_NOFOLLOW);struct stat st;
 if(fd<0||fstat(fd,&st)||st.st_uid!=geteuid()||(st.st_mode&077)){if(fd>=0)close(fd);atomic_store(&runtime_state.io_error,EACCES);return;}
 runtime_state.dirfd=fd;snprintf(runtime_state.status_name,sizeof runtime_state.status_name,"gtk-opaque-runtime-v1-%d.json",runtime_state.pid);snprintf(runtime_state.tmp_name,sizeof runtime_state.tmp_name,"gtk-opaque-runtime-v1-%d.tmp",runtime_state.pid);
 atomic_store(&runtime_state.started,true);int error=pthread_create(&runtime_state.writer,NULL,status_writer,NULL);
 if(error){atomic_store(&runtime_state.started,false);atomic_store(&runtime_state.io_error,error);close(fd);runtime_state.dirfd=-1;return;}
 atomic_store(&runtime_state.writer_started,true);
}
static bool active(void){pthread_once(&init_once,init);return tracking_ready();}
/* Remove argument evaluation and event formatting entirely from production. */
#define event(...) ((void)0)
