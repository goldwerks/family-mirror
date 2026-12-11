#include <errno.h>
#include <stdint.h>
static unsigned calls;
unsigned audit_fixture_gl_calls(void){return calls;}
void glGenTextures(int n,unsigned*ids){if(n!=1)__builtin_abort();ids[0]=17;++calls;errno=E2BIG;}
void glActiveTexture(unsigned unit){if(unit!=0x84c0)__builtin_abort();++calls;errno=E2BIG;}
void glBindTexture(unsigned target,unsigned texture){if(target!=0xde1||texture!=17)__builtin_abort();++calls;errno=E2BIG;}
void glEGLImageTargetTexture2DOES(unsigned target,void*image){if(target!=0xde1||(uintptr_t)image!=0x4040)__builtin_abort();++calls;errno=E2BIG;}
void glTexImage2D(unsigned target,int level,int internal,int width,int height,int border,unsigned format,unsigned type,const void*data){(void)internal;(void)border;(void)format;(void)type;if(target!=0xde1||level!=0||width!=8||height!=8||(uintptr_t)data!=0x1234)__builtin_abort();++calls;errno=E2BIG;}
void glDeleteTextures(int n,const unsigned*ids){if(n!=1||ids[0]!=17)__builtin_abort();++calls;errno=E2BIG;}
