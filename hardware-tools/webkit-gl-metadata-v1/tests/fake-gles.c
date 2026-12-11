#include "coverage-abi.h"
#include <errno.h>
static struct WmFakeGL state;
const struct WmFakeGL *wm_fake_gl_state(void) { return &state; }
void glViewport(GLint x, GLint y, GLsizei w, GLsizei h)
{
    state.viewport_incoming_errno=errno; ++state.viewport_calls;
    state.viewport[0]=x; state.viewport[1]=y; state.viewport[2]=w; state.viewport[3]=h;
    errno=E2BIG;
}
void glScissor(GLint x, GLint y, GLsizei w, GLsizei h)
{ ++state.scissor_calls; state.scissor[0]=x;state.scissor[1]=y;state.scissor[2]=w;state.scissor[3]=h; }
void glEnable(GLenum cap) { ++state.enable_calls;state.last_enable=cap; }
void glDisable(GLenum cap) { ++state.disable_calls;state.last_disable=cap; }
void glUseProgram(GLuint program) { ++state.program_calls;state.program=program; }
void glActiveTexture(GLenum texture) { ++state.active_calls;state.active_texture=texture; }
void glBindTexture(GLenum target, GLuint texture) { ++state.texture_calls;state.texture_target=target;state.texture=texture; }
void glBindFramebuffer(GLenum target, GLuint framebuffer) { ++state.framebuffer_calls;state.framebuffer_target=target;state.framebuffer=framebuffer; }
void glDrawArrays(GLenum mode, GLint first, GLsizei count)
{
    state.arrays_incoming_errno=errno; ++state.arrays_calls;
    state.arrays_mode=mode;state.arrays_first=first;state.arrays_count=count;errno=ENOTTY;
}
void glDrawElements(GLenum mode, GLsizei count, GLenum type, const void *indices)
{
    ++state.elements_calls;state.elements_mode=mode;state.elements_count=count;
    state.elements_type=type;state.elements_indices=(uintptr_t)indices;errno=EOVERFLOW;
}
