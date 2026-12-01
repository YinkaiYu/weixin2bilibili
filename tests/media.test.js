import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {crc32,deflateSync} from 'node:zlib';
import {allowedImageUrl,biliImageUrl,sniffImage,inspectBlob,downloadImage,verifyAnimation,migrateImages,rasterPaddingSizes} from '../extension/lib/media.js';

globalThis.DOMParser=new JSDOM('').window.DOMParser;
const gif=Uint8Array.from(Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64'));
const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX6kAAAAASUVORK5CYII=','base64'));
const sourceUrl='https://mmbiz.qpic.cn/example/image.gif';
const biliUrl='https://i0.hdslb.com/bfs/new_dyn/image.gif';
function animatedGif(delay=2){
  const control=[0x21,0xf9,4,0,delay,0,0,0];
  return new Uint8Array([...gif.slice(0,19),...control,...gif.slice(19,-1),...control,...gif.slice(19,-1),0x3b]);
}
const blob=bytes=>new Blob([bytes],{type:'image/gif'});
const asset=()=>({url:biliUrl,width:1,height:1,size:.1});

function solidPng(width,height){
  const chunk=(type,data)=>{
    const name=Buffer.from(type),size=Buffer.alloc(4),check=Buffer.alloc(4);
    size.writeUInt32BE(data.length);check.writeUInt32BE(crc32(Buffer.concat([name,data])));
    return Buffer.concat([size,name,data,check]);
  };
  const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
  return Buffer.concat([png.slice(0,8),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.alloc((width*3+1)*height))),chunk('IEND',Buffer.alloc(0))]);
}

test('bounded padding geometry works across rejected dimensions without shrinking',()=>{
  for(const height of [80,94,112,180])assert.deepEqual(rasterPaddingSizes(1360,height),[{width:1360,height:340},{width:1360,height:1360}]);
  assert.deepEqual(rasterPaddingSizes(72,1200),[{width:300,height:1200},{width:1200,height:1200}]);
  assert.deepEqual(rasterPaddingSizes(800,800),[]);
  assert.deepEqual(rasterPaddingSizes(1360,8192),[],'respect pixel limit even after a rejection');
});

test('retries only freshly generated PNGs on a size rejection, caches actual uploaded metadata and warns',async()=>{
  const source=solidPng(1360,112),src='data:image/png;base64,'+source.toString('base64');
  const cache={},attempts=[],progress=[];
  const uploads=async file=>{
    const info=await inspectBlob(file);attempts.push([info.width,info.height,info.hash]);
    if(info.height<512)throw Object.assign(new Error('请上传合适尺寸的图片'),{code:4125014});
    return {url:'https://i0.hdslb.com/bfs/new_dyn/generated.png',width:info.width,height:info.height,size:file.size/1024};
  };
  const opts={cache,cacheKey:'test',generatedImages:new Set([src]),fetchImpl:async()=>new Response(source),client:{uploadImage:uploads},
    padGeneratedImageImpl:async(original,size)=>{assert.equal(original.width,1360);assert.equal(original.height,112);return inspectBlob(new Blob([solidPng(size.width,size.height)],{type:'image/png'}));},onProgress:p=>progress.push(p)};
  const result=await migrateImages(`<img src="${src}"><img src="${src}">`,opts);
  assert.deepEqual(attempts.map(a=>a.slice(0,2)),[[1360,112],[1360,340],[1360,1360]]);
  assert.equal(new Set(attempts.map(a=>a[2])).size,3,'each changed PNG uses its actual bytes and hash');
  const values=[...result.images.values()];
  assert.equal(values.length,1);assert.equal(values[0].height,1360);assert.equal(values[0].width,1360);
  assert.deepEqual(values[0].padding,{width:1360,height:1360});
  assert.equal(result.warnings.length,1);
  assert.equal(progress.filter(p=>p.state==='retrying').length,2);
  const reused=await migrateImages(`<img src="${src}">`,{...opts,client:{uploadImage:async()=>assert.fail('reuse padded cache')}});
  assert.equal(reused.warnings.length,1);
  // A source article can independently contain the same PNG bytes. Its upload
  // must not use a cache entry whose dimensions were changed.
  let originalUpload;
  const originalResult=await migrateImages(`<img src="${src}" data-sync-rasterized="fake">`,{...opts,generatedImages:new Set(),client:{uploadImage:async blob=>{
    originalUpload=await inspectBlob(blob);
    return {url:'https://i0.hdslb.com/bfs/new_dyn/original.png',width:originalUpload.width,height:originalUpload.height,size:blob.size/1024};
  }}});
  assert.equal(originalUpload.height,112);assert.equal(originalResult.warnings.length,0);
});

test('never pads original images, covers, animations or non-size upload failures',async()=>{
  const source=solidPng(480,42),src='data:image/png;base64,'+source.toString('base64');
  for(const options of [
    {bytes:source,generatedImages:new Set(),code:4125014},
    {bytes:source,generatedImages:new Set([src]),coverUrl:src,code:4125014},
    {bytes:source,generatedImages:new Set([src]),code:-400},
    {bytes:animatedGif(),generatedImages:new Set([src]),code:4125014}
  ]){
    let uploads=0;
    await assert.rejects(migrateImages(`<img src="${src}" data-sync-rasterized="fake">`,{
      ...options,fetchImpl:async()=>new Response(options.bytes),client:{uploadImage:async()=>{uploads++;throw Object.assign(new Error('rejected'),{code:options.code});}},
      padGeneratedImageImpl:async()=>assert.fail('must not pad')
    }),/rejected/);
    assert.equal(uploads,1);
  }
});

test('reports the last attempted padding size if all bounded retries are rejected',async()=>{
  const source=solidPng(500,50),src='data:image/png;base64,'+source.toString('base64');
  let uploads=0;
  await assert.rejects(migrateImages(`<img src="${src}">`,{generatedImages:new Set([src]),fetchImpl:async()=>new Response(source),
    client:{uploadImage:async()=>{uploads++;throw Object.assign(new Error('尺寸拒绝'),{code:4125014});}},
    padGeneratedImageImpl:async(original,size)=>inspectBlob(new Blob([solidPng(size.width,size.height)],{type:'image/png'}))
  }),error=>{
    assert.equal(error.imageDiagnostic.code,4125014);
    assert.equal(error.imageDiagnostic.width,500);
    assert.deepEqual(error.imageDiagnostic.attemptedSize,{width:512,height:512});
    assert.match(error.message,/已尝试补边至 512×512/);
    return true;
  });
  assert.equal(uploads,3);
});

test('only allows known image hosts, data bitmap images, and the exact WeChat emoji host',()=>{
  for(const url of ['https://mmbiz.qpic.cn/a/0?wx_fmt=gif','http://mmbiz.qpic.cn/a','https://res.wx.qq.com/mpres/emoji.png','data:image/gif;base64,R0lGODlh','https://i0.hdslb.com/bfs/new_dyn/a.png'])assert.equal(allowedImageUrl(url),true,url);
  for(const url of ['https://qpic.cn.evil.test/a','https://res.wx.qq.com.evil.test/a','https://other.wx.qq.com/a','https://u:p@mmbiz.qpic.cn/a','https://mmbiz.qpic.cn:9876/a','https://evil.test/?qpic.cn','javascript:alert(1)','data:image/svg+xml;base64,PHN2Zz4=','file:///secret','blob:https://example.com/a'])assert.equal(allowedImageUrl(url),false,url);
  assert.equal(biliImageUrl('https://i0.hdslb.com/not-bfs/a.png'),false);
  assert.equal(biliImageUrl('https://u:p@i0.hdslb.com/bfs/a.png'),false);
  assert.equal(biliImageUrl('https://i0.hdslb.com/bfs/new_dyn/a.png'),true);
});

test('sniffs bytes rather than MIME or extension and reports real GIF frames and timing',()=>{
  assert.equal(sniffImage(gif).mime,'image/gif');
  assert.equal(sniffImage(gif).frames,1);
  assert.equal(sniffImage(png).mime,'image/png');
  assert.equal(sniffImage(png).width,1);
  const info=sniffImage(animatedGif(5));
  assert.equal(info.frames,2);assert.equal(info.animated,true);
  assert.deepEqual(info.delays,[50,50]);assert.equal(info.durationMs,100);
  assert.throws(()=>sniffImage(new TextEncoder().encode('<html>Access denied</html>')),/错误网页/);
});

test('rejects truncated GIF and PNG before an upload can start',()=>{
  assert.throws(()=>sniffImage(gif.slice(0,-1)),/完整/);
  assert.throws(()=>sniffImage(animatedGif().slice(0,-5)),/完整/);
  assert.throws(()=>sniffImage(png.slice(0,-5)),/完整/);
});

test('normalizes mislabeled GIF MIME without changing any bytes',async()=>{
  const bytes=animatedGif();const info=await inspectBlob(new Blob([bytes],{type:'image/jpeg'}));
  assert.equal(info.mime,'image/gif');assert.equal(info.blob.type,'image/gif');
  assert.deepEqual(new Uint8Array(await info.blob.arrayBuffer()),bytes);
  assert.equal(info.hash.length,64);
});

test('fetches original images without account credentials and rejects external redirect destinations',async()=>{
  const calls=[];
  const info=await downloadImage(sourceUrl,{fetchImpl:async(url,init)=>{calls.push({url,init});return new Response(gif);}});
  assert.equal(info.frames,1);assert.equal(calls[0].init.credentials,'omit');assert.equal(calls[0].init.referrerPolicy,'no-referrer');
  const response=new Response(gif);Object.defineProperty(response,'url',{value:'https://evil.test/image.gif'});
  await assert.rejects(downloadImage(sourceUrl,{fetchImpl:async()=>response}),/跳转/);
  await assert.rejects(downloadImage('https://evil.test/a.png',{fetchImpl:async()=>assert.fail('must not fetch')}),/不可读取/);
});

test('stale local basename cannot silently replace a remote image',async()=>{
  let fetched=false;
  const localFiles=new Map([['image.gif',blob(animatedGif())]]);
  const info=await downloadImage(sourceUrl,{localFiles,fetchImpl:async()=>{fetched=true;return new Response(gif);}});
  assert.equal(fetched,true);assert.equal(info.frames,1);
});

test('explicit saved-page mapping and localasset reference can resolve basename offline',async()=>{
  const localFiles=new Map([['image.gif',blob(animatedGif())]]);
  const fetchImpl=async()=>assert.fail('mapped local images need no network');
  const info=await downloadImage(sourceUrl,{localFiles,savedPaths:new Map([[sourceUrl,'article_files/image.gif']]),fetchImpl});
  assert.equal(info.frames,2);
  assert.equal((await downloadImage('localasset:///article_files/image.gif',{localFiles,fetchImpl})).frames,2);
});

test('GIF label cannot be silently converted to a static bitmap',async()=>{
  await assert.rejects(downloadImage('https://mmbiz.qpic.cn/a/0?wx_fmt=gif',{fetchImpl:async()=>new Response(png)}),/静态图片/);
});

test('verifies animation timing as well as frame count, including cached assets',async()=>{
  const info=sniffImage(animatedGif(3));
  await verifyAnimation(biliUrl,info,{fetchImpl:async()=>new Response(animatedGif(3))});
  await assert.rejects(verifyAnimation(biliUrl,info,{fetchImpl:async()=>new Response(gif)}),/帧数/);
  await assert.rejects(verifyAnimation(biliUrl,info,{fetchImpl:async()=>new Response(animatedGif(9))}),/时序/);
  await assert.rejects(verifyAnimation(biliUrl,info,{fetchImpl:async()=>new Response(animatedGif(3).slice(0,-1))}),/完整/);
  await assert.rejects(verifyAnimation('https://evil.test/a.gif',info,{fetchImpl:async()=>assert.fail('must not fetch')}),/B站图片地址/);
});

test('migration deduplicates body and cover, removes old image attributes, and preserves order',async()=>{
  let uploads=0;const progress=[];const cache={};
  const html=`<p>正文</p><img src="${sourceUrl}" data-src="https://old.test/image.gif" srcset="https://old.test/a.gif 2x"><p>图注</p><img src="${sourceUrl}">`;
  const result=await migrateImages(html,{coverUrl:sourceUrl,cache,cacheKey:'account',fetchImpl:async()=>new Response(gif),client:{uploadImage:async()=>{uploads++;return asset();}},onProgress:value=>progress.push(value)});
  assert.equal(uploads,1);assert.equal(result.coverUrl,biliUrl);assert.equal(result.images.size,1);
  const doc=new DOMParser().parseFromString(result.html,'text/html');
  assert.deepEqual([...doc.querySelectorAll('img')].map(img=>img.src),[biliUrl,biliUrl]);
  assert.equal(doc.querySelectorAll('[data-src],[srcset]').length,0);
  assert.deepEqual([...doc.body.children].map(node=>node.tagName),['P','IMG','P','IMG']);
  assert.equal(progress.at(-1).state,'done');
  assert.equal(Object.keys(cache).length,1);
});

test('a failed image blocks the whole migration instead of deleting it',async()=>{
  let uploads=0;const progress=[];
  await assert.rejects(migrateImages(`<img src="${sourceUrl}"><img src="https://mmbiz.qpic.cn/broken.gif">`,{
    fetchImpl:async url=>new Response(url.includes('broken')?'error page':gif),client:{uploadImage:async()=>{uploads++;return asset();}},onProgress:value=>progress.push(value)
  }),/第 2 张图片处理失败/);
  assert.equal(uploads,1);assert.equal(progress.at(-1).state,'error');
});

test('cached animation gets checked again and changed timing blocks reuse',async()=>{
  const original=await inspectBlob(blob(animatedGif(2)));
  const cache={['account:'+original.hash]:{...asset(),animationVerified:true}};
  await assert.rejects(migrateImages(`<img src="${sourceUrl}">`,{cache,cacheKey:'account',
    fetchImpl:async url=>new Response(url===sourceUrl?animatedGif(2):animatedGif(3)),
    client:{uploadImage:async()=>assert.fail('valid cache should not upload again')}
  }),/时序/);
});

test('upload response outside B站 CDN is never inserted into the document',async()=>{
  await assert.rejects(migrateImages(`<img src="${sourceUrl}">`,{fetchImpl:async()=>new Response(gif),client:{uploadImage:async()=>({...asset(),url:'https://evil.test/hdslb.com/a.gif'})}}),/非站内/);
});

test('upload failure reports measured image properties without exposing URL tokens or changing pixels',async()=>{
  const url='https://mmbiz.qpic.cn/example/photo.png?token=do-not-log#private';
  let sent;
  await assert.rejects(migrateImages(`<img src="${url}">`,{
    fetchImpl:async()=>new Response(png),client:{uploadImage:async file=>{
      sent=new Uint8Array(await file.arrayBuffer());
      throw Object.assign(new Error('请上传合适尺寸的图片'),{code:4125014});
    }}
  }),error=>{
    assert.match(error.message,/1×1，PNG/);
    assert.equal(error.imageDiagnostic.stage,'upload');
    assert.equal(error.imageDiagnostic.code,4125014);
    assert.equal(error.imageDiagnostic.source,'https://mmbiz.qpic.cn/example/photo.png');
    assert.equal(error.imageDiagnostic.bytes,png.length);
    assert.ok(!JSON.stringify(error.imageDiagnostic).includes('do-not-log'));
    return true;
  });
  assert.deepEqual(sent,png,'a server size error must not trigger silent resizing');
});

test('embedded image failure diagnostics omit base64 payloads',async()=>{
  const src='data:image/gif;base64,'+Buffer.from(gif).toString('base64');
  await assert.rejects(migrateImages(`<img src="${src}">`,{
    fetchImpl:async()=>new Response(gif),client:{uploadImage:async()=>{throw new Error('rejected');}}
  }),error=>{
    assert.equal(error.imageDiagnostic.source,'embedded');
    assert.equal(error.imageDiagnostic.mime,'image/gif');
    assert.ok(!JSON.stringify(error.imageDiagnostic).includes('base64'));
    return true;
  });
});
