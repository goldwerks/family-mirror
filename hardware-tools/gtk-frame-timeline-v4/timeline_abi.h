#ifndef MIRROR_GTK_TIMELINE_ABI_H
#define MIRROR_GTK_TIMELINE_ABI_H
#include <glib.h>
#include <cairo/cairo.h>
typedef struct _GdkWindow GdkWindow;
typedef struct _GdkDrawingContext GdkDrawingContext;
typedef struct _GtkWidget GtkWidget;
void gdk_cairo_draw_from_gl(cairo_t *,GdkWindow *,int,int,int,int,int,int,int);
void gdk_window_end_draw_frame(GdkWindow *,GdkDrawingContext *);
void gtk_widget_queue_draw(GtkWidget *);
#endif
