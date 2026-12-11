/* Synthetic process-local guards only; never compiled into the runtime library. */
#define GO_TEST
#include "gtk-opaque-runtime.c"
#include <assert.h>

static void no_init(void){}
static void hash_case(const char*data,const char*expected){struct MirrorSha256 s;char hex[65];ms_init(&s);ms_update(&s,data,strlen(data));ms_final(&s,hex);assert(!strcmp(hex,expected));}
static void seed(void){
 memset(&tracker,0,sizeof tracker);ot_create_context(&tracker,1,2,0);struct OtContext*c=ot_context(&tracker,1,2,0);assert(c);
 current_display=(void*)1;current_context=(void*)2;context_known=true;current_generation=c->generation;
 ot_import(&tracker,1,3,true);ot_generate(&tracker,c,4);ot_bind(&tracker,c,0xde1,4);ot_associate(&tracker,c,0xde1,3);
 page_texture=4;depth=1;scope_native=true;gdk_symbol_valid=true;gdk_symbol_offset=281568;gdk_start=0x100000;gdk_end=gdk_start+3548;
}
static bool gate(void){uint64_t gen=0;return proven_gate(true,3224,1,&gen);}
int main(int argc,char**argv){
 assert(argc==2);pthread_once(&init_once,no_init);runtime_state.pid=getpid();runtime_state.start_ns=now_ns()-120000000000ULL;treatment_requested=true;
 atomic_store(&runtime_state.started,true);atomic_store(&runtime_state.identity,1);runtime_state.dirfd=open(argv[1],O_RDONLY|O_DIRECTORY|O_CLOEXEC|O_NOFOLLOW);assert(runtime_state.dirfd>=0);
 snprintf(runtime_state.status_name,sizeof runtime_state.status_name,"unit-%d.json",getpid());snprintf(runtime_state.tmp_name,sizeof runtime_state.tmp_name,"unit-%d.tmp",getpid());
 hash_case("","e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
 hash_case("abc","ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
 hash_case("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq","248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
 struct MirrorSha256 sha;char hex[65],chunk[1000];memset(chunk,'a',sizeof chunk);ms_init(&sha);for(int j=0;j<1000;j++)ms_update(&sha,chunk,sizeof chunk);ms_final(&sha,hex);assert(!strcmp(hex,"cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"));
 /* The actual mapped object's file, not an env assertion, must match. */
 void*symbol=dlsym(RTLD_NEXT,"cairo_version");assert(symbol);Dl_info info;assert(dladdr(symbol,&info)&&info.dli_fname);int fd=open(info.dli_fname,O_RDONLY);assert(fd>=0&&sha_fd(fd,hex));struct stat st;assert(!fstat(fd,&st));close(fd);
 char actual[65]={0};assert(runtime_file_identity(symbol,hex,actual));assert(!runtime_file_identity(symbol,"0000000000000000000000000000000000000000000000000000000000000000",actual));st.st_ino++;assert(!file_matches_mapping(symbol,&st));
 seed();assert(!gate());assert(publish_status());assert(gate());
 /* Old audit options and old cap do not disable tracking or proof. */
 assert(!setenv("MIRROR_GTK_OPAQUE_PAGE_SECONDS","1",1));assert(!setenv("MIRROR_GTK_OPAQUE_PAGE_MAX_RECORDS","1",1));
 for(unsigned i=0;i<200000;i++){assert(gate());atomic_fetch_add(&runtime_state.calls,1);}assert(now_ns()-runtime_state.start_ns>90000000000ULL);
 atomic_store(&runtime_state.identity,0);assert(!gate());atomic_store(&runtime_state.identity,-1);assert(!gate());atomic_store(&runtime_state.identity,1);
 atomic_store(&runtime_state.status_writes,0);assert(!gate());atomic_store(&runtime_state.status_writes,1);
 scope_native=false;assert(!gate());scope_native=true;depth=2;assert(!gate());depth=1;
 uint64_t gen=0;assert(!proven_gate(false,3224,1,&gen));assert(!proven_gate(true,3225,1,&gen));assert(!proven_gate(true,3224,2,&gen));assert(proven_gate(true,3292,2,&gen));
 current_generation++;assert(!gate());current_generation--;ot_revoke(&tracker,tracked_current(),0xde1);assert(!gate());ot_associate(&tracker,tracked_current(),0xde1,3);assert(gate());
 /* Repeated destruction/recreation reuses fixed storage without losing identity. */
 for(unsigned i=0;i<20000;i++){ot_delete_texture(&tracker,tracked_current(),4);ot_destroy_image(&tracker,1,3);ot_destroy_context(&tracker,1,2);ot_create_context(&tracker,1,2,0);struct OtContext*c=ot_context(&tracker,1,2,0);assert(c);current_generation=c->generation;ot_import(&tracker,1,3,true);ot_generate(&tracker,c,4);ot_bind(&tracker,c,0xde1,4);ot_associate(&tracker,c,0xde1,3);assert(gate());}
 /* Status is replaced in place, never append; no per-frame records exist. */
 for(int i=0;i<20;i++)assert(publish_status());assert(!fstatat(runtime_state.dirfd,runtime_state.status_name,&st,AT_SYMLINK_NOFOLLOW)&&st.st_size>0&&st.st_size<2048);
 char json[2048];assert(status_json(json,sizeof json));assert(strstr(json,"\"gdk_calls\":200000")&&strstr(json,"\"live_contexts\":1")&&strstr(json,"\"live_images\":1")&&strstr(json,"\"live_textures\":1"));
 /* Saturation and unobservable status disable treatment permanently. */
 for(unsigned i=0;i<OT_IMAGES;i++)ot_import(&tracker,1,100+i,true);assert(tracker.failed&&!gate());
 /* Reset synthetic fixture state solely to isolate I/O failure from table failure. */
 seed();assert(!tracker.failed&&gate());
 int blocked=openat(runtime_state.dirfd,runtime_state.tmp_name,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);assert(blocked>=0);close(blocked);assert(!publish_status()&&atomic_load(&runtime_state.io_error));assert(active()&&!gate());assert(!unlinkat(runtime_state.dirfd,runtime_state.tmp_name,0));assert(atomic_load(&runtime_state.io_error)&&!tracker.failed&&!gate());
 uint64_t before=now_ns();finish();assert(now_ns()-before<1000000000ULL);puts("Runtime guards: identity, >90s simulated uptime, >audit cap, lifecycle reuse, bounded status, sticky fallback passed");return 0;
}
