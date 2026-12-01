import test from 'node:test';
import assert from 'node:assert/strict';
import {isDecorativeDividerPixels,isDecorativeDivider} from '../extension/lib/dividers.js';
import {JSDOM} from 'jsdom';
import {crc32,deflateSync} from 'node:zlib';
import {cleanArticle} from '../extension/lib/article.js';
import {migrateImages} from '../extension/lib/media.js';

function artwork(width,height,ink,accent,{loops=true,marks=true,opaque=false}={}){
  const rgba=new Uint8ClampedArray(width*height*4);
  const fill=(x,y,w,h,color)=>{
    for(let row=y;row<y+h;row++)for(let col=x;col<x+w;col++){
      if(col<0||row<0||col>=width||row>=height)continue;
      rgba.set([...color,255],(row*width+col)*4);
    }
  };
  if(opaque)fill(0,0,width,height,[255,255,255]);
  const lineY=Math.floor(height*.65),thick=Math.max(1,Math.round(height*.035)),loopWidth=Math.round(height*.4),loopHeight=Math.round(height*.3);
  fill(0,lineY,width,thick,ink);
  if(loops)for(const x of [Math.round(width*.15),Math.round(width*.65)]){
    fill(x,lineY-loopHeight,loopWidth,thick,ink);
    fill(x,lineY-loopHeight,thick,loopHeight,ink);
    fill(x+loopWidth-thick,lineY-loopHeight,thick,loopHeight,ink);
  }
  if(marks)for(const x of [Math.round(width*.3),Math.round(width*.8)]){
    const size=Math.round(height*.15);
    fill(x,Math.round(height*.12),size,size,accent);
    fill(x+size*2,Math.round(height*.82),size,size,accent);
  }
  return rgba;
}

test('recognizes repeating transparent ornamental borders across palettes and dimensions',()=>{
  for(const [width,height,ink,accent] of [[720,48,[49,124,100],[241,170,175]],[1440,100,[45,69,177],[235,174,74]],[500,40,[133,89,36],[47,165,196]]]){
    assert.equal(isDecorativeDividerPixels(width,height,artwork(width,height,ink,accent)),true);
    for(const options of [{loops:false},{marks:false},{opaque:true}]){
      assert.equal(isDecorativeDividerPixels(width,height,artwork(width,height,ink,accent,options)),false,'unlabelled graphs, ordinary sparse lines, and opaque strips are retained');
    }
    assert.equal(isDecorativeDividerPixels(width,height,artwork(width,height,ink,ink)),false,'single-color diagram with loops is ambiguous');
  }
});

test('uncertain, animated, and large images stay unmodified',async()=>{
  const source={width:720,height:48,mime:'image/png',frames:1,animated:false};
  const pixels=artwork(720,48,[49,124,100],[241,170,175]);
  assert.equal(await isDecorativeDivider(source,async()=>pixels),true);
  assert.equal(await isDecorativeDivider(source,async()=>{throw new Error('cannot decode')}),false);
  for(const variant of [{...source,animated:true,frames:2},{...source,mime:'image/gif'},{...source,height:500}]){
    assert.equal(await isDecorativeDivider(variant,async()=>assert.fail('do not decode')),false);
  }
});

test('a confirmed ornamental divider is removed before upload, but the same bitmap used as a figure stays',async()=>{
  globalThis.DOMParser=new JSDOM('').window.DOMParser;
  const width=720,height=48,pixels=artwork(width,height,[49,124,100],[241,170,175]);
  const pngChunk=(type,data)=>{
    const name=Buffer.from(type),size=Buffer.alloc(4),checksum=Buffer.alloc(4);
    size.writeUInt32BE(data.length);checksum.writeUInt32BE(crc32(Buffer.concat([name,data])));
    return Buffer.concat([size,name,data,checksum]);
  };
  const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
  const scanlines=Buffer.alloc((width*4+1)*height);
  for(let y=0;y<height;y++)scanlines.set(pixels.slice(y*width*4,(y+1)*width*4),y*(width*4+1)+1);
  const bytes=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',header),pngChunk('IDAT',deflateSync(scanlines)),pngChunk('IEND',Buffer.alloc(0))]);
  const src='https://mmbiz.qpic.cn/synthetic/ornament.png';
  const before='<p>前文是一段完整的说明内容，和后面的段落保持同样的阅读顺序。</p>';
  const after='<p>后面的正文也需要继续保留，不能因为分隔装饰而被删去。</p>';
  const separator=`<section style="text-align:center;line-height:0;margin:10px 0"><section><img src="${src}" alt="图片"></section></section>`;
  const clean=cleanArticle(before+separator+after);
  const result=await migrateImages(clean.html,{dividerSources:new Set(clean.dividerSources),fetchImpl:async()=>new Response(bytes),
    readDividerPixelsImpl:async()=>pixels,client:{uploadImage:async()=>assert.fail('ornament needs no upload')}});
  const document=new DOMParser().parseFromString(result.html,'text/html');
  assert.equal(document.images.length,0);assert.equal(document.body.children.length,2);
  assert.equal(result.notices[0].severity,'info');assert.match(result.notices[0].message,/透明花边分隔装饰/);
  const figure=cleanArticle(before+separator+after+`<figure><img src="${src}" alt="实验图"><figcaption>实验图</figcaption></figure>`);
  let uploads=0;
  const retained=await migrateImages(figure.html,{dividerSources:new Set(figure.dividerSources),fetchImpl:async()=>new Response(bytes),
    readDividerPixelsImpl:async()=>assert.fail('source with a content occurrence is not eligible'),client:{uploadImage:async()=>{uploads++;return {url:'https://i0.hdslb.com/bfs/mock/figure.png',width,height,size:80};}}});
  assert.equal(uploads,1);assert.equal(new DOMParser().parseFromString(retained.html,'text/html').images.length,2);
});
