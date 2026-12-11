#ifndef WM_COVERAGE_ABI_H
#define WM_COVERAGE_ABI_H
#include <stdint.h>
/* Linux EGL/GLES2 ABI subset; no development packages or graphics calls needed.
 * Types match Khronos egl.h/gl2.h and libepoxy's generated public data symbols. */
typedef unsigned int GLenum;
typedef unsigned int GLuint;
typedef int GLint;
typedef int GLsizei;
typedef unsigned int EGLBoolean;
typedef void *EGLDisplay;
typedef void *EGLConfig;
typedef void *EGLSurface;
typedef void *EGLContext;
typedef int EGLint;
typedef void (*EGLProc)(void);
struct WmFakeGL {
    unsigned viewport_calls, scissor_calls, arrays_calls, elements_calls;
    unsigned enable_calls, disable_calls, program_calls, active_calls;
    unsigned texture_calls, framebuffer_calls;
    GLint viewport[4], scissor[4], arrays_first;
    GLsizei arrays_count, elements_count;
    GLenum arrays_mode, elements_mode, elements_type;
    uintptr_t elements_indices;
    GLenum last_enable, last_disable, active_texture, texture_target, framebuffer_target;
    GLuint program, texture, framebuffer;
    int viewport_incoming_errno, arrays_incoming_errno;
};
struct WmFakeEGL {
    unsigned create_calls, destroy_calls, current_calls, getproc_calls, unwrapped_calls;
    uintptr_t last_display, last_draw, last_read, last_context, last_share;
    int current_incoming_errno;
};
#endif
