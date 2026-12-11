/* Display-free cache/alpha/edge fixtures. No device or compositor access. */
#include <assert.h>
#include <stdio.h>
#include "../cage-source/ui-diff.h"
#define W 65
#define H 4
#define STRIDE (W*4+12)
static uint8_t input[STRIDE*H], previous[W*4*H], output[W*4*H], lut[256][256];
static int lo[H],hi[H];
static struct ui_diff_stats run(bool force,int x1,int y1,int x2,int y2){
 struct ui_diff_stats s={0};for(int y=0;y<H;y++){lo[y]=W;hi[y]=0;}
 ui_diff_rect(input,STRIDE,previous,output,W*4,x1,y1,x2,y2,force,lut,lo,hi,&s);return s;
}
static void reference_check(void){
 for(int y=0;y<H;y++)for(int x=0;x<W;x++){
  const uint8_t *in=input+y*STRIDE+x*4;const uint8_t *out=output+(y*W+x)*4;unsigned a=in[3];
  assert(out[3]==a);
  for(int c=0;c<3;c++){unsigned expected=a?((unsigned)in[c]*255+a/2)/a:0;if(expected>255)expected=255;assert(out[c]==expected);}
  assert(memcmp(in,previous+(y*W+x)*4,4)==0);
 }
}
static void set(int x,int y,uint8_t b,uint8_t g,uint8_t r,uint8_t a){uint8_t *p=input+y*STRIDE+x*4;p[0]=b;p[1]=g;p[2]=r;p[3]=a;}
int main(void){
 for(unsigned a=0;a<256;a++)for(unsigned c=0;c<256;c++){unsigned v=a?(c*255+a/2)/a:0;lut[a][c]=v>255?255:v;}
 for(int y=0;y<H;y++)for(int x=0;x<W;x++){unsigned a=x%3==0?0:x%3==1?128:255;set(x,y,((x+1)*7%256)*a/255,((y+1)*19%256)*a/255,((x+y)*13%256)*a/255,a);}
 struct ui_diff_stats s=run(true,0,0,W,H);assert(s.converted==W*H&&s.equal==0);reference_check();
 for(int y=0;y<H;y++)assert(lo[y]==0&&hi[y]==W);
 assert(s.alpha_zero+s.alpha_fractional+s.alpha_opaque==W*H);
 s=run(false,0,0,W,H);assert(s.converted==0&&s.equal==W*H);for(int y=0;y<H;y++)assert(lo[y]==W&&hi[y]==0);
 set(15,2,64,32,16,128);s=run(false,0,0,W,H);assert(s.converted==32&&lo[2]==0&&hi[2]==32);reference_check();
 const uint8_t *known=output+(2*W+15)*4;assert(known[0]==128&&known[1]==64&&known[2]==32&&known[3]==128);
 set(64,3,12,24,36,255);s=run(false,0,0,W,H);assert(s.converted==1&&lo[3]==64&&hi[3]==65);reference_check();
 set(1,1,4,8,16,128);set(64,1,1,2,3,255);s=run(false,0,0,W,H);assert(s.converted==33&&lo[1]==0&&hi[1]==65);reference_check();
 input[W*4]=77;input[STRIDE+W*4+5]=99;s=run(false,0,0,W,H);assert(s.converted==0&&s.equal==W*H);reference_check();
 set(31,0,10,20,30,255);s=run(false,30,0,34,1);assert(s.converted==4&&s.considered==4&&lo[0]==30&&hi[0]==34);reference_check();
 set(20,3,100,200,99,0);s=run(false,0,0,W,H);assert(s.converted==32);reference_check();
 s=run(false,0,0,W,H);assert(s.converted==0&&s.equal==W*H);reference_check();
 s=run(false,10,2,10,2);assert(s.converted==0&&s.considered==0);reference_check();
 puts("PASS: 10 CPU-only diff fixtures (full initialization, unchanged rows, fractional alpha, 32px chunk, right edge, separated changes, stride padding, partial damage, transparent RGB, empty damage)");
 return 0;
}
