import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {crc32,deflateSync} from 'node:zlib';
import {allowedImageUrl,biliImageUrl,sniffImage,inspectBlob,downloadImage,verifyAnimation,migrateImages} from '../extension/lib/media.js';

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

test('reports a generated screenshot size failure once using original bytes and identifies the layout',async()=>{
  for(const height of [80,112,180]){
    const source=solidPng(1360,height),src='data:image/png;base64,'+source.toString('base64');
    const capture={index:2,reason:'背景排版'};
    const original=await inspectBlob(new Blob([source]));
    const cache={['account:generated:'+original.hash]:{...asset(),padding:{width:1360,height:340}}};
    const progress=[];
    let uploads=0;
    await assert.rejects(migrateImages(`<img src="${src}">`,{cache,cacheKey:'account',generatedImages:new Map([[src,capture]]),fetchImpl:async()=>new Response(source),
      client:{uploadImage:async file=>{
        uploads++;
        assert.deepEqual(Buffer.from(await file.arrayBuffer()),source);
        throw Object.assign(new Error('请上传合适尺寸的图片'),{code:4125014});
      }},onProgress:p=>progress.push(p)
    }),error=>{
      assert.equal(error.imageDiagnostic.code,4125014);
      assert.deepEqual(error.imageDiagnostic.raster,capture);
      assert.equal(error.imageDiagnostic.height,height);
      assert.match(error.message,/第 2 处局部转图：背景排版/);
      assert.match(error.message,/原生内容/);
      return true;
    });
    assert.equal(uploads,1,'a rejected screenshot and legacy padded cache cannot hide a conversion defect');
    assert.equal(progress.at(-1).state,'error');
  }
});

test('only renderer provenance identifies a screenshot; HTML markers and cover images remain ordinary media',async()=>{
  const source=solidPng(480,42),src='data:image/png;base64,'+source.toString('base64');
  for(const options of [{generatedImages:new Map()},{generatedImages:new Map([[src,{index:1,reason:'背景排版'}]]),coverUrl:src}]){
    await assert.rejects(migrateImages(`<img src="${src}" data-sync-rasterized="fake">`,{
      ...options,fetchImpl:async()=>new Response(source),client:{uploadImage:async()=>{throw Object.assign(new Error('rejected'),{code:4125014});}}
    }),error=>{assert.equal(error.imageDiagnostic.raster,undefined);assert.doesNotMatch(error.message,/局部转图/);return true;});
  }
});

test('a size rejection awaits the user and pads only after explicit retention, without caching that choice',async()=>{
  const source=solidPng(1080,80),src='data:image/png;base64,'+source.toString('base64'),cache={};
  const attempts=[],reviews=[],original=await inspectBlob(new Blob([source]));
  let release;
  const decision=new Promise(resolve=>{release=resolve;});
  const options={cache,cacheKey:'account',fetchImpl:async()=>new Response(source),
    onImageSizeRejected:async info=>{reviews.push(info);return decision;},
    padImageImpl:async(asset,size)=>{assert.equal(asset.hash,original.hash);return inspectBlob(new Blob([solidPng(size.width,size.height)]));},
    client:{uploadImage:async file=>{
      const info=await inspectBlob(file);attempts.push([info.width,info.height]);
      if(info.height<300)throw Object.assign(new Error('尺寸拒绝'),{code:4125014});
      return {url:'https://i0.hdslb.com/bfs/new_dyn/approved.png',width:info.width,height:info.height,size:file.size/1024};
    }}
  };
  const running=migrateImages(`<p>前文</p><img src="${src}"><p>后文</p>`,options);
  while(!reviews.length)await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(attempts,[[1080,80]]);
  assert.equal(reviews[0].canPad,true);assert.equal(reviews[0].canSkip,true);
  assert.deepEqual(Buffer.from(await reviews[0].blob.arrayBuffer()),source);
  release('pad');
  const result=await running;
  assert.deepEqual(attempts,[[1080,80],[1080,270],[1080,1080]]);
  assert.equal(result.images.get('https://i0.hdslb.com/bfs/new_dyn/approved.png').height,1080);
  assert.equal(result.notices[0].severity,'warning');assert.match(result.notices[0].message,/按你的选择/);
  assert.equal(cache['account:'+original.hash],undefined);
  await assert.rejects(migrateImages(`<img src="${src}">`,{...options,onImageSizeRejected:undefined}),/尺寸拒绝/);
  assert.deepEqual(attempts.at(-1),[1080,80]);
});

test('explicitly skipping a rejected image leaves all surrounding text and the next image in order',async()=>{
  const source=solidPng(1080,80),src='data:image/png;base64,'+source.toString('base64'),other='https://mmbiz.qpic.cn/example/content.png';
  const uploadSizes=[];
  const result=await migrateImages(`<p>前文</p><p><img src="${src}" data-caption="保留的说明"></p><p>中间正文</p><img src="${other}"><p>后文</p>`,{
    fetchImpl:async url=>new Response(url===src?source:png),
    onImageSizeRejected:async info=>{assert.equal(info.index,1);return 'skip';},
    client:{uploadImage:async file=>{
      const info=await inspectBlob(file);uploadSizes.push(info.width);
      if(info.width===1080)throw Object.assign(new Error('尺寸拒绝'),{code:4125014});
      return {...asset(),url:'https://i0.hdslb.com/bfs/new_dyn/second.png'};
    }}
  });
  const doc=new DOMParser().parseFromString(result.html,'text/html');
  assert.deepEqual(uploadSizes,[1080,1]);
  assert.deepEqual([...doc.images].map(img=>img.src),['https://i0.hdslb.com/bfs/new_dyn/second.png']);
  assert.equal(doc.body.textContent,'前文保留的说明中间正文后文');
  assert.match(result.notices[0].message,/删除第 1 张图片/);
});

test('animations cannot be statically padded, and a user who stops leaves the original rejection intact',async()=>{
  const src='data:image/gif;base64,'+Buffer.from(animatedGif()).toString('base64');
  let uploads=0;
  await assert.rejects(migrateImages(`<img src="${src}">`,{
    fetchImpl:async()=>new Response(animatedGif()),
    onImageSizeRejected:async info=>{assert.equal(info.canPad,false);assert.equal(info.animated,true);return 'pad';},
    padImageImpl:()=>assert.fail('never pad an animation'),
    client:{uploadImage:async()=>{uploads++;throw Object.assign(new Error('尺寸拒绝'),{code:4125014});}}
  }),/尺寸拒绝/);
  assert.equal(uploads,1);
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

test('cached animation is verified; missing CDN objects are replaced once without altering the original',async()=>{
  const bytes=animatedGif(2),original=await inspectBlob(blob(bytes)),key='account:'+original.hash;
  const html=`<img src="${sourceUrl}">`,newUrl='https://i0.hdslb.com/bfs/new_dyn/renewed.gif';
  const makeCache=()=>({[key]:{...asset(),animationVerified:true},unrelated:{url:'keep'}});
  for(const [status,bridgeError]of [[404,true],[410,false]]){
    const cache=makeCache(),snapshots=[],requests=[];let uploads=0;
    const result=await migrateImages(html,{cache,cacheKey:'account',onCache:value=>snapshots.push(structuredClone(value)),
      fetchImpl:async(url,options)=>{
        requests.push(url);
        if(url===biliUrl){
          assert.equal(options.cache,'no-store');
          if(bridgeError)throw Object.assign(new Error('图片下载失败（404）。'),{httpStatus:404});
          return new Response('gone',{status});
        }
        return new Response(bytes);
      },client:{uploadImage:async file=>{uploads++;assert.deepEqual(new Uint8Array(await file.arrayBuffer()),bytes);return {...asset(),url:newUrl};}}
    });
    assert.equal(uploads,1);assert.deepEqual(requests,[sourceUrl,biliUrl,newUrl]);
    assert.equal(snapshots[0][key],undefined,'remove the stale cache before re-upload');
    assert.equal(snapshots.at(-1)[key].url,newUrl);assert.deepEqual(cache.unrelated,{url:'keep'});
    assert.equal(new DOMParser().parseFromString(result.html,'text/html').images[0].src,newUrl);
    assert.match(result.notices[0].message,/重新转存并核验/);
  }
  for(const [status,expected]of [[200,/时序/],[403,/HTTP 403/]]){
    const cache=makeCache();
    await assert.rejects(migrateImages(html,{cache,cacheKey:'account',
      fetchImpl:async url=>url===sourceUrl?new Response(bytes):new Response(animatedGif(3),{status}),
      client:{uploadImage:async()=>assert.fail('non-missing asset errors must not trigger re-upload')}
    }),expected);
  }
  const cache=makeCache();let uploads=0;
  await assert.rejects(migrateImages(html,{cache,cacheKey:'account',
    fetchImpl:async url=>url===sourceUrl?new Response(bytes):new Response('gone',{status:404}),
    client:{uploadImage:async()=>{uploads++;return {...asset(),url:newUrl};}}
  }),error=>error.imageDiagnostic.stage==='verify'&&error.imageDiagnostic.httpStatus===404);
  assert.equal(uploads,1,'persistent CDN failure cannot cause endless uploads');assert.equal(cache[key],undefined);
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
