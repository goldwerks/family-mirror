#define ET_TEST 1
#define ET_TEST_NO_WRITER 1
#define ET_PUBLIC_COMMAND et_interposed_command
#include "etnaviv-submit-trace.c"
#include <sys/wait.h>

#define CHECK(x) do { if (!(x)) { fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x); exit(1); } } while(0)
static _Atomic unsigned test_calls, test_queries;
static int test_failure, test_query_failure, test_count = 1, test_signal_race;
static _Atomic int test_received_errno;
static void *test_expected_pointer;
static int et_test_real_command(int fd, unsigned long command, void *data, unsigned long size)
{
    atomic_fetch_add(&test_calls, 1);
    atomic_store(&test_received_errno, errno);
    CHECK(fd == 123);
    if (test_expected_pointer) CHECK(data == test_expected_pointer);
    if (!data || data == (void *)1) { errno = EFAULT; return -1; }
    if (command != DRM_ETNAVIV_GEM_SUBMIT || size != sizeof(struct drm_etnaviv_gem_submit)) {
        errno = ENOTTY; return -1;
    }
    if (test_failure) { errno = EIO; return -37; }
    struct drm_etnaviv_gem_submit *request = data;
    request->fence = 456;
    if (request->flags & ETNA_SUBMIT_FENCE_FD_OUT) request->fence_fd = 789;
    errno = EALREADY;
    return 0;
}
static int et_test_sync_ioctl(int fd, struct sync_file_info *info)
{
    atomic_fetch_add(&test_queries, 1);
    CHECK(fd == 789);
    if (test_query_failure) { errno = ENOTTY; return -1; }
    bool components = info->num_fences != 0;
    memset(info->name, 0, 32);
    memcpy(info->name, components && test_signal_race ? "detached" : "drm_sched_context_seq", components && test_signal_race ? 8 : 21);
    info->status = components && test_signal_race ? 1 : 0;
    if (components) {
        CHECK(info->num_fences == 8);
        struct sync_fence_info *array = (void *)(uintptr_t)info->sync_fence_info;
        for (int i = 0; i < test_count && i < 8; ++i) {
            memset(array[i].obj_name, 'O', 32);
            memset(array[i].driver_name, 'D', 32);
            array[i].status = info->status;
            array[i].timestamp_ns = test_signal_race ? 987654321 : 0;
        }
    }
    info->num_fences = (unsigned)test_count;
    errno = 0;
    return 0;
}
static struct drm_etnaviv_gem_submit test_request(void)
{
    return (struct drm_etnaviv_gem_submit){ .pipe=0, .exec_state=ETNA_PIPE_3D,
        .nr_bos=7, .nr_relocs=11, .stream_size=4096, .bos=0x11111111,
        .relocs=0x22222222, .stream=0x33333333,
        .flags=ETNA_SUBMIT_FENCE_FD_IN|ETNA_SUBMIT_FENCE_FD_OUT,
        .fence_fd=42, .pmrs=0, .nr_pmrs=0 };
}
static struct EtTraceRecord *one_submit(struct drm_etnaviv_gem_submit *request)
{
    unsigned calls = atomic_load(&test_calls);
    struct drm_etnaviv_gem_submit before = *request;
    test_expected_pointer = request;
    errno = EDOM;
    int result = et_interposed_command(123, DRM_ETNAVIV_GEM_SUBMIT, request, sizeof *request);
    CHECK(atomic_load(&test_calls) == calls + 1);
    CHECK(atomic_load(&test_received_errno) == EDOM);
    CHECK(result == (test_failure ? -37 : 0));
    CHECK(errno == (test_failure ? EIO : EALREADY));
    struct EtState *state = atomic_load(&et_state);
    unsigned long long index = atomic_load(&state->next) - 1;
    CHECK(index < state->capacity);
    struct EtSlot *slot = &state->slots[index];
    CHECK(atomic_load(&slot->ready));
    struct EtTraceRecord *record = &slot->record;
    CHECK(record->valid_flags == 3);
    CHECK(record->input.fence_fd == before.fence_fd);
    CHECK(record->input.flags == before.flags);
    CHECK(record->input.stream_size == before.stream_size && record->input.nr_bos == 7 && record->input.nr_relocs == 11);
    CHECK(record->entry_ns <= record->exit_ns);
    CHECK(request->bos == before.bos && request->relocs == before.relocs && request->stream == before.stream);
    CHECK(request->flags == before.flags && request->nr_pmrs == before.nr_pmrs && request->pmrs == before.pmrs);
    if (!test_failure) { before.fence=456; if(before.flags & ETNA_SUBMIT_FENCE_FD_OUT) before.fence_fd=789; }
    CHECK(memcmp(request,&before,sizeof before)==0);
    test_expected_pointer = NULL;
    return record;
}
static void *thread_submit(void *unused)
{
    (void)unused;
    for (unsigned i=0;i<24;++i) {
        struct drm_etnaviv_gem_submit request=test_request();
        errno=EDOM;
        CHECK(et_interposed_command(123,DRM_ETNAVIV_GEM_SUBMIT,&request,sizeof request)==0);
        CHECK(errno==EALREADY);
    }
    return NULL;
}
static void run_case(int which)
{
    setenv("MIRROR_ETNAVIV_TRACE_MAX_RECORDS","64",1);
    struct drm_etnaviv_gem_submit request=test_request();
    if (which==0) {
        struct EtTraceRecord *record=one_submit(&request);
        CHECK(record->output.fence==456 && record->output.fence_fd==789);
        CHECK(record->component_count==1 && record->initial_file.status==0);
        CHECK(record->components[0].obj_name[31]=='O' && record->components[0].driver_name[31]=='D');
        CHECK(atomic_load(&test_queries)==2);
    } else if(which==1) {
        test_failure=1;
        CHECK(one_submit(&request)->query_skipped==2);
        CHECK(!atomic_load(&test_queries));
    } else if(which==2) {
        request.flags=ETNA_SUBMIT_FENCE_FD_IN;
        CHECK(one_submit(&request)->query_skipped==1);
        CHECK(!atomic_load(&test_queries));
    } else if(which==3) {
        errno=EDOM;
        CHECK(et_interposed_command(123,0x02,&request,sizeof request)==-1 && errno==ENOTTY);
        CHECK(!atomic_load(&et_state));
        errno=EDOM;
        CHECK(et_interposed_command(123,0x06,&request,sizeof request-1)==-1 && errno==ENOTTY);
        CHECK(!atomic_load(&et_state));
        errno=EDOM;
        CHECK(et_interposed_command(123,0x06,NULL,sizeof request)==-1 && errno==EFAULT);
        CHECK(!atomic_load(&et_state));
        CHECK(atomic_load(&test_received_errno)==EDOM);
    } else if(which==4) {
        errno=EDOM;
        CHECK(et_interposed_command(123,0x06,(void *)1,sizeof request)==-1 && errno==EFAULT);
        struct EtTraceRecord *record=&atomic_load(&et_state)->slots[0].record;
        CHECK(!record->valid_flags && record->input_copy_errno==EFAULT && record->output_copy_errno==EFAULT);
        CHECK(!atomic_load(&test_queries));
    } else if(which==5) {
        test_query_failure=1;
        struct EtTraceRecord *record=one_submit(&request);
        CHECK(record->initial_file.result==-1 && record->initial_file.error==ENOTTY);
        CHECK(record->component_file.result==-2);
    } else if(which==6) {
        test_count=9;
        struct EtTraceRecord *record=one_submit(&request);
        CHECK(record->initial_file.num_fences==9 && record->query_skipped==4 && !record->component_count);
        CHECK(atomic_load(&test_queries)==1);
    } else if(which==7) {
        test_count=8; test_signal_race=1;
        struct EtTraceRecord *record=one_submit(&request);
        CHECK(record->initial_file.status==0 && record->component_file.status==1 && record->component_count==8);
        CHECK(memcmp(record->initial_file.name,record->component_file.name,32)!=0);
        CHECK(record->components[7].timestamp_ns==987654321);
    } else if(which==8) {
        for(unsigned i=0;i<12;++i) { request=test_request(); one_submit(&request); }
        CHECK(atomic_load(&test_queries)==24); /* Not limited to the first eight submissions. */
    } else if(which==9) {
        pthread_t threads[8];
        for(unsigned i=0;i<8;++i) CHECK(!pthread_create(&threads[i],NULL,thread_submit,NULL));
        for(unsigned i=0;i<8;++i) CHECK(!pthread_join(threads[i],NULL));
        struct EtState *state=atomic_load(&et_state);
        CHECK(atomic_load(&state->next)==192 && atomic_load(&state->dropped)==128);
        CHECK(atomic_load(&test_calls)==192 && atomic_load(&test_queries)==128);
        for(unsigned i=0;i<64;++i) CHECK(atomic_load(&state->slots[i].ready) && state->slots[i].record.sequence==i);
    } else if(which==10 || which==11) {
        uint32_t words[]={3u<<27,0,3u<<27,0};
        request.stream=(uintptr_t)words; request.stream_size=sizeof words;
        if(which==11) test_failure=1;
        struct EtTraceRecord *record=one_submit(&request);
        if(which==10) {
            CHECK(record->command_counts_available==1 && record->packet_metadata.status==1);
            CHECK(record->packet_metadata.nop==2 && record->packet_metadata.copied_bytes==sizeof words);
            CHECK(record->packet_metadata.read_begin_ns>=record->component_file.end_ns);
        } else {
            CHECK(!record->command_counts_available && !record->packet_metadata.status);
            CHECK(!record->packet_metadata.read_begin_ns);
        }
    }
}
int main(void)
{
    for(int which=0;which<12;++which) {
        pid_t pid=fork(); CHECK(pid>=0);
        if(!pid) { run_case(which); _exit(0); }
        int status; CHECK(waitpid(pid,&status,0)==pid);
        if(!WIFEXITED(status)||WEXITSTATUS(status)) { fprintf(stderr,"FAILED case %d\n",which); return 1; }
    }
    puts("PASS: 12 isolated submit tests, invalid pointer/failure/errno, scope, no-OUT, all OUT queries, components, snapshots, cap/concurrency, success-only packet parsing");
    return 0;
}
