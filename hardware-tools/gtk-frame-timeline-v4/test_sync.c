
#include "timeline_abi.h"
#include <assert.h>
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
void verify_mock(void);
static void cycle(uintptr_t value,int fd){
 GSource *s=(GSource*)value;errno=EINTR;
 gpointer tag=g_source_add_unix_fd(s,fd,G_IO_IN);
 assert((uintptr_t)tag==(value<<8)+(unsigned)fd);assert(errno==ERANGE);
 errno=EINTR;g_source_remove_unix_fd(s,tag);assert(errno==ENOSPC);
}
int main(void){
 for(int fd=42;fd<=49;fd++)cycle(0x100,fd);
 cycle(0x101,50);
 errno=EINTR;assert(!g_source_add_unix_fd((GSource*)0x100,51,G_IO_IN));assert(errno==ERANGE);
 errno=EINTR;g_source_remove_unix_fd((GSource*)0x100,(gpointer)0xdead);assert(errno==ENOSPC);
 cycle(0x100,42);
 verify_mock();puts("registration/removal forwarding, errno, query bounds and tag reuse passed");return 0;
}
