"""Public opaque GStreamer1.26 API; no struct layout assumptions."""
import ctypes as C

class Gst:
    """Only public functions; every returned pointer stays opaque."""

    def __init__(self):
        self.lib = C.CDLL('libgstreamer-1.0.so.0')
        self.glib = C.CDLL('libglib-2.0.so.0')
        self.init = self.bind('gst_init', [C.c_void_p, C.c_void_p], None)
        self.parse = self.bind('gst_parse_launch', [C.c_char_p, C.POINTER(C.c_void_p)], C.c_void_p)
        self.get_bus = self.bind('gst_element_get_bus', [C.c_void_p], C.c_void_p)
        self.state = self.bind('gst_element_set_state', [C.c_void_p, C.c_int], C.c_int)
        self.pop = self.bind('gst_bus_timed_pop_filtered', [C.c_void_p, C.c_uint64, C.c_int], C.c_void_p)
        self.has_name = self.bind('gst_message_has_name', [C.c_void_p, C.c_char_p], C.c_int)
        self.structure = self.bind('gst_message_get_structure', [C.c_void_p], C.c_void_p)
        self.structure_name = self.bind('gst_structure_get_name', [C.c_void_p], C.c_char_p)
        self.structure_get_string = self.bind('gst_structure_get_string', [C.c_void_p, C.c_char_p], C.c_char_p)
        self.structure_string = self.bind('gst_structure_to_string', [C.c_void_p], C.c_void_p)
        self.message_unref = self.bind('gst_message_unref', [C.c_void_p], None)
        self.object_unref = self.bind('gst_object_unref', [C.c_void_p], None)
        self.seek = self.bind('gst_element_seek_simple', [C.c_void_p, C.c_int, C.c_int, C.c_int64], C.c_int)
        self.free = self.bind('g_free', [C.c_void_p], None, self.glib)
        self.error_free = self.bind('g_error_free', [C.c_void_p], None, self.glib)
        self.init(None, None)

    def bind(self, name, arguments, returns, library=None):
        function = getattr(library or self.lib, name)
        function.argtypes = arguments
        function.restype = returns
        return function

    def classify(self, message):
        # Exact source creates ERROR with structure name GstMessageError.
        # EOS has NULL structure, or name "eos" if optional details were added.
        # The combined bus filter guarantees these are the only two types.
        if self.has_name(message, b'GstMessageError'):
            return 'error'
        structure = self.structure(message)
        if not structure or self.structure_name(structure) == b'eos':
            return 'eos'
        raise RuntimeError('Unexpected structured message in EOS|ERROR filter')

    def describe_error(self, message):
        structure = self.structure(message)
        if not structure:
            return 'Error message has no details'
        debug = self.structure_get_string(structure, b'debug')
        if debug:
            return debug[:4096].decode('utf-8', errors='replace')
        text = self.structure_string(structure)
        if not text:
            return 'Error details unavailable'
        try:
            return C.string_at(text)[:4096].decode('utf-8', errors='replace')
        finally:
            self.free(text)

