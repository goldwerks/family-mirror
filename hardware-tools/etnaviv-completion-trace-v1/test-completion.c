#define EC_TEST 1
#include "completion-trace.c"
#include <assert.h>

static _Atomic uint64_t test_clock=1000000000ULL;
static unsigned real_calls, dup_calls, close_calls, wait_calls;
static int command_result, command_errno, dup_error, wait_error;
static bool invalid_pointer, hold_original;
static _Atomic bool original_entered, release_original;
static int query_script[16], query_length, query_index;
static unsigned next_dup, next_fence;
static bool open_duplicates[10000];
static int expected_fd; static unsigned long expected_command, expected_size; static void *expected_data;
static uint64_t ec_test_now(void) { return atomic_fetch_add(&test_clock,1000); }
static int ec_test_command(int fd,unsigned long command,void *data,unsigned long size)
{
    ++real_calls; assert(fd==expected_fd && command==expected_command && data==expected_data && size==expected_size);
    if (hold_original) {
        atomic_store(&original_entered,true);
        while (!atomic_load(&release_original)) sched_yield();
    }
    if (!command_result && command==EC_GEM_SUBMIT && size==sizeof(struct EcSubmit) && data && !invalid_pointer) {
        struct EcSubmit *s=data; s->fence=++next_fence; s->fence_fd=-1;
    }
    errno=command_errno; return command_result;
}
static int ec_test_dup(int fd)
{
    assert(fd==expected_fd); ++dup_calls;
    if (dup_error) { errno=dup_error; return -1; }
    int result=(int)++next_dup; assert(result<10000 && !open_duplicates[result]);
    open_duplicates[result]=true; return result;
}
static int ec_test_close(int fd)
{
    assert(fd>0 && fd<10000 && open_duplicates[fd]); open_duplicates[fd]=false; ++close_calls; return 0;
}
static int ec_test_wait(int fd,struct EcWait *request)
{
    assert(fd>0 && fd<10000 && open_duplicates[fd]); ++wait_calls;
    assert(request->flags==EC_WAIT_NONBLOCK && request->pad==0 && request->timeout_sec==0 && request->timeout_nsec==0);
    assert(request->pipe==2 && request->fence>0);
    int error=query_index<query_length ? query_script[query_index++] : wait_error;
    if (error) { errno=error; return -1; } return 0;
}
static struct EcState *fixture(unsigned pending,unsigned records)
{
    struct EcState *old=atomic_exchange(&ec_state,NULL);
    if (old) { assert(!atomic_load(&old->pending)); pthread_mutex_destroy(&old->admission); free(old); }
    real_calls=dup_calls=close_calls=wait_calls=0; command_result=command_errno=dup_error=0;
    wait_error=EBUSY; query_length=query_index=0; invalid_pointer=hold_original=false;
    atomic_store(&original_entered,false); atomic_store(&release_original,false);
    char value[32]; snprintf(value,sizeof value,"%u",pending); setenv("MIRROR_ETNA_COMPLETION_MAX_PENDING",value,1);
    snprintf(value,sizeof value,"%u",records); setenv("MIRROR_ETNA_COMPLETION_MAX_RECORDS",value,1);
    atomic_fetch_add(&test_clock,1000000000ULL); return ec_get_state();
}
static int invoke(struct EcSubmit *submit)
{
    expected_fd=41; expected_command=EC_GEM_SUBMIT; expected_data=submit; expected_size=sizeof *submit;
    errno=77; return drmCommandWriteRead(expected_fd,expected_command,expected_data,expected_size);
}
static struct EcSubmit input(void) { return (struct EcSubmit){.pipe=2,.flags=8,.nr_bos=5,.stream_size=1304}; }
static void check_closed(struct EcState *s) { assert(!atomic_load(&s->pending)); assert(atomic_load(&s->dup_opened)==atomic_load(&s->dup_closed)); }
static void test_busy_ready(void)
{
    struct EcState *s=fixture(4,20); struct EcSubmit in=input(); command_errno=EAGAIN;
    assert(!invoke(&in) && errno==EAGAIN); assert(real_calls==1 && dup_calls==1);
    struct EcRecord *r=&s->slots[0].record; assert(r->pipe==2 && r->fence==in.fence && r->flags==8);
    ec_step(s); assert(r->busy_count==1 && !close_calls);
    atomic_fetch_add(&test_clock,2000000); wait_error=0; ec_step(s);
    assert(r->status==EC_BOUNDED && r->poll_count==2 && r->busy_count==1);
    assert(r->last_busy_begin_ns<=r->last_busy_end_ns && r->last_busy_end_ns<r->ready_begin_ns && r->ready_begin_ns<=r->ready_end_ns);
    assert(r->max_poll_gap_ns>=2000000 && close_calls==1); check_closed(s);
}
static void test_ready_first(void)
{
    struct EcState *s=fixture(4,20); struct EcSubmit in=input(); assert(!invoke(&in)); wait_error=0; ec_step(s);
    assert(s->slots[0].record.status==EC_READY_FIRST && !s->slots[0].record.last_busy_begin_ns); check_closed(s);
}
static void test_query_error(void)
{
    struct EcState *s=fixture(4,20); struct EcSubmit in=input(); invoke(&in); wait_error=EINVAL; ec_step(s);
    assert(s->slots[0].record.status==EC_QUERY_ERROR && s->slots[0].record.query_errno==EINVAL && atomic_load(&s->query_errors)==1); check_closed(s);
}
static void test_dup_failure(void)
{
    struct EcState *s=fixture(4,20); struct EcSubmit in=input(); dup_error=EMFILE; invoke(&in); ec_step(s);
    assert(s->slots[0].record.status==EC_DUP_FAILED && s->slots[0].record.dup_errno==EMFILE && !wait_calls && !close_calls); check_closed(s);
}
static void test_submit_failure(void)
{
    struct EcState *s=fixture(4,20); struct EcSubmit in=input(); command_result=-EINVAL; command_errno=EIO;
    assert(invoke(&in)==-EINVAL && errno==EIO); ec_step(s);
    assert(s->slots[0].record.status==EC_SUBMIT_FAILED && !dup_calls && !wait_calls); check_closed(s);
}
static void test_bad_pointer(void)
{
    struct EcState *s=fixture(4,20); invalid_pointer=true; assert(!invoke((struct EcSubmit *)1)); ec_step(s);
    assert(s->slots[0].record.status==EC_INVALID_METADATA && s->slots[0].record.copy_errno==EFAULT && !dup_calls); check_closed(s);
}
static void test_pending_cap(void)
{
    struct EcState *s=fixture(2,20); struct EcSubmit in=input(); invoke(&in); invoke(&in); invoke(&in);
    assert(real_calls==3 && dup_calls==2 && atomic_load(&s->pending_drops)==1 && atomic_load(&s->peak_pending)==2);
    atomic_store(&s->stop,true); ec_step(s); assert(close_calls==2 && !wait_calls); check_closed(s);
}
static void test_record_cap(void)
{
    struct EcState *s=fixture(4,2); struct EcSubmit in=input(); invoke(&in); invoke(&in); invoke(&in);
    assert(real_calls==3 && dup_calls==2 && atomic_load(&s->record_drops)==1);
    atomic_store(&s->stop,true); ec_step(s); check_closed(s);
}
static void test_deadline(void)
{
    struct EcState *s=fixture(4,20); struct EcSubmit in=input(); invoke(&in);
    atomic_store(&test_clock,s->deadline_ns+1); ec_step(s); assert(s->slots[0].record.status==EC_DEADLINE && !wait_calls);
    assert(ec_end_if_drained(s)); invoke(&in); assert(real_calls==2 && dup_calls==1 && !atomic_load(&s->active)); check_closed(s);
}
static void test_passthrough(void)
{
    struct EcState *s=fixture(4,20); struct EcSubmit in=input(); expected_fd=9;expected_command=77;expected_data=&in;expected_size=3;
    command_result=19; command_errno=ERANGE;
    assert(drmCommandWriteRead(expected_fd,expected_command,expected_data,expected_size)==19 && errno==ERANGE);
    assert(real_calls==1 && !atomic_load(&s->seen) && !dup_calls); check_closed(s);
}
static void *held_submit(void *data) { assert(!invoke(data)); return NULL; }
static void test_termination_race(void)
{
    struct EcState *s=fixture(4,20); struct EcSubmit in=input(); hold_original=true;
    pthread_t producer; assert(!pthread_create(&producer,NULL,held_submit,&in));
    while (!atomic_load(&original_entered)) sched_yield();
    assert(atomic_load(&s->pending)==1); atomic_store(&s->expired,true);
    assert(!ec_end_if_drained(s)); /* RESERVED producer prevents worker exit. */
    atomic_store(&release_original,true); assert(!pthread_join(producer,NULL));
    ec_step(s); assert(close_calls==1 && !wait_calls); assert(ec_end_if_drained(s));
    hold_original=false; invoke(&in); assert(real_calls==2 && dup_calls==1); check_closed(s);
}
int main(void)
{
    (void)ec_worker;
    test_busy_ready(); test_ready_first(); test_query_error(); test_dup_failure();
    test_submit_failure(); test_bad_pointer(); test_pending_cap(); test_record_cap();
    test_deadline(); test_passthrough(); test_termination_race();
    fixture(4,20); puts("11 completion helper tests passed"); return 0;
}
