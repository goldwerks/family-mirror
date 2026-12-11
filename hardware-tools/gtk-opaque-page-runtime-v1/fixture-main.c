#include <cairo.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
void gdk_cairo_draw_from_gl(cairo_t*,void*,int,int,int,int,int,int,int);
int main(void){
    cairo_surface_t*s=cairo_image_surface_create(CAIRO_FORMAT_ARGB32,16,16);cairo_t*cr=cairo_create(s);
    cairo_matrix_t before,after;cairo_get_matrix(cr,&before);errno=ENOTTY;
    gdk_cairo_draw_from_gl(cr,NULL,17,0x1702,1,0,0,1080,1920);
    if(errno!=EAGAIN)return 2;cairo_get_matrix(cr,&after);
    if(before.xx!=after.xx||before.yy!=after.yy||before.x0!=after.x0||before.y0!=after.y0)return 3;
    cairo_rectangle_int_t q={0,0,1,1};cairo_region_t*r=cairo_region_create_rectangle(&q);
    if(cairo_region_is_empty(r))return 4;cairo_region_destroy(r);cairo_destroy(cr);cairo_surface_destroy(s);puts("Cairo/GDK passthrough fixture passed");return 0;
}
