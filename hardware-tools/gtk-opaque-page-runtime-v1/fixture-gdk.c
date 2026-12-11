#include <cairo.h>
#include <errno.h>
#include <stdlib.h>
void gdk_cairo_draw_from_gl(cairo_t*cr,void*window,int source,int type,int scale,int x,int y,int w,int h){
    (void)window;(void)source;(void)type;(void)scale;(void)x;(void)y;(void)w;(void)h;
    cairo_rectangle_int_t q={0,0,8,8};cairo_region_t*r=cairo_region_create_rectangle(&q);
    if(cairo_region_is_empty(r))abort();
    cairo_surface_t*s=cairo_get_target(cr);cairo_surface_t*image=cairo_surface_map_to_image(s,&q);
    if(cairo_surface_status(image)!=CAIRO_STATUS_SUCCESS)abort();cairo_surface_unmap_image(s,image);
    cairo_region_subtract_rectangle(r,&q);if(!cairo_region_is_empty(r))abort();cairo_region_destroy(r);errno=EAGAIN;
}
