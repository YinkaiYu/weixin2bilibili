/** Byte-preserving image handling: never draw GIFs onto canvas. */
import {inspectGif,normalizeBiliImageUrl} from './bilibili.js';
import {resolveLocalFile} from './local-files.js';
import {wechatEmote} from './emotes.js';
import {decorativeDividerAnchors} from './article.js';
import {isDecorativeDivider} from './dividers.js';
const IMAGE_HOSTS = ['qpic.cn','qlogo.cn','hdslb.com','biliimg.com'];
const MAX_PADDING_PIXELS=12_000_000;
export function allowedImageUrl(value) {
  if (/^data:image\/(png|jpeg|gif|webp);base64,/i.test(value)) return true;
  try { const u=new URL(value); return ['https:','http:'].includes(u.protocol) && !u.username && !u.password && !u.port && (u.hostname==='res.wx.qq.com'||IMAGE_HOSTS.some(h=>u.hostname===h||u.hostname.endsWith('.'+h))); } catch {return false;}
}
export function biliImageUrl(value) {
  try {const u=new URL(value);normalizeBiliImageUrl(value);return u.protocol==='https:'&&!u.port;}catch{return false;}
}
function ascii(b,start,n){return String.fromCharCode(...b.slice(start,start+n));}
function u16(b,p){return b[p]|b[p+1]<<8;}
function u32(b,p){return (b[p]|b[p+1]<<8|b[p+2]<<16|b[p+3]<<24)>>>0;}
export function sniffImage(bytes) {
  const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(ascii(b,0,3)==='GIF'){
    const animation=inspectGif(b);
    return {mime:'image/gif',extension:'gif',width:u16(b,6),height:u16(b,8),...animation,animated:animation.frames>1};
  }
  if(b[0]===137&&ascii(b,1,3)==='PNG'){
    if(b.length<33||![137,80,78,71,13,10,26,10].every((n,i)=>b[i]===n)||ascii(b,12,4)!=='IHDR')throw new Error('PNG 数据不完整');
    let frames=1,complete=false;for(let p=8;p+12<=b.length;){const len=new DataView(b.buffer,b.byteOffset+p,4).getUint32(0);if(p+len+12>b.length)throw new Error('PNG 数据不完整');const type=ascii(b,p+4,4);if(type==='acTL'&&len>=8)frames=new DataView(b.buffer,b.byteOffset+p+8,4).getUint32(0);if(type==='IEND'){complete=true;break;}p+=len+12;}
    if(!complete)throw new Error('PNG 数据不完整');
    return {mime:'image/png',extension:'png',width:new DataView(b.buffer,b.byteOffset+16,8).getUint32(0),height:new DataView(b.buffer,b.byteOffset+16,8).getUint32(4),frames,animated:frames>1};
  }
  if(b[0]===255&&b[1]===216&&b[2]===255)return {mime:'image/jpeg',extension:'jpg',frames:1,animated:false};
  if(ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP'){
    if(b.length<20||u32(b,4)+8>b.length)throw new Error('WebP 数据不完整');
    let frames=0,width,height,animationFlag=false;for(let p=12;p+8<=b.length;){const type=ascii(b,p,4),n=u32(b,p+4);if(p+8+n>b.length)throw new Error('WebP 数据不完整');if(type==='VP8X'&&n>=10){animationFlag=!!(b[p+8]&2);width=1+(b[p+12]|b[p+13]<<8|b[p+14]<<16);height=1+(b[p+15]|b[p+16]<<8|b[p+17]<<16);}if(type==='ANMF')frames++;p+=8+n+(n%2);}
    if(animationFlag&&!frames)throw new Error('WebP 动画缺少画面数据');
    return {mime:'image/webp',extension:'webp',width,height,frames:frames||1,animated:frames>1};
  }
  throw new Error('不是可识别的 PNG/JPEG/GIF/WebP 图片，可能返回了错误网页；未上传。');
}
export async function inspectBlob(blob){
  const bytes=new Uint8Array(await blob.arrayBuffer());const info=sniffImage(bytes);
  const normalized=new Blob([bytes],{type:info.mime});
  if(!info.width||!info.height){const bitmap=await createImageBitmap(normalized);info.width=bitmap.width;info.height=bitmap.height;bitmap.close();}
  if(!info.width||!info.height)throw new Error('图片尺寸无效');
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const hash=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  return {...info,blob:normalized,bytes,size:bytes.length,hash};
}

// The server's exact size limit is undocumented. These are conservative,
// bounded alternatives available only after the user chooses padding.
export function imagePaddingSizes(source){
  if(source.animated||!['image/png','image/jpeg','image/webp'].includes(source.mime))return [];
  const {width,height}=source,sizes=[];
  for(const [ratio,minimum] of [[4,256],[1,512]]){
    const w=Math.max(width,minimum,Math.ceil(height/ratio));
    const h=Math.max(height,minimum,Math.ceil(width/ratio));
    if(w*h>MAX_PADDING_PIXELS||w===width&&h===height||sizes.some(size=>size.width===w&&size.height===h))continue;
    sizes.push({width:w,height:h});
  }
  return sizes;
}

export async function padImage(source,{width,height},owner=globalThis.document){
  if(!imagePaddingSizes(source).some(size=>size.width===width&&size.height===height))throw new Error('无法为这张图片安全补边。');
  const bitmap=await createImageBitmap(source.blob);
  try{
    const canvas=owner.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d');
    if(!ctx||bitmap.width!==source.width||bitmap.height!==source.height)throw new Error('图片解码尺寸异常。');
    ctx.drawImage(bitmap,Math.floor((width-bitmap.width)/2),Math.floor((height-bitmap.height)/2));
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw new Error('图片补边失败。');
    return inspectBlob(blob);
  }finally{bitmap.close();}
}

export async function downloadImage(url,{fetchImpl=fetch,localFiles=new Map(),savedPaths=new Map()}={}){
  const localPath=savedPaths.get(url)||url;
  const hasLocalMapping=savedPaths.has(url)||url.startsWith('localasset:///');
  const local=localFiles.get(url)||(hasLocalMapping&&resolveLocalFile(localPath,localFiles));
  if(local)return inspectBlob(local);
  if(!allowedImageUrl(url))throw new Error(`图片地址不可读取，请选择保存网页的资源文件夹或重新插入原图：${url.slice(0,160)}`);
  const normalized=url.startsWith('http://')?'https://'+url.slice(7):url;
  const response=await fetchImpl(normalized,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(45000)});
  if(!response.ok)throw new Error(`下载图片失败（${response.status}）：${url.slice(0,120)}`);
  if(response.url&&!response.url.startsWith('data:')&&!allowedImageUrl(response.url))throw new Error('图片跳转到未支持的域名');
  const blob=await response.blob();
  if(blob.size>50*1024*1024)throw new Error('单张图片超过工具当前 50MB 处理上限，请调整原图。');
  const info=await inspectBlob(blob);
  if(/[?&]wx_fmt=gif\b/i.test(url)&&info.mime!=='image/gif'&&!info.animated)throw new Error('原地址标记为动图，但下载结果为静态图片；已停止。');
  return info;
}
export async function verifyAnimation(uploadedUrl,source,{fetchImpl=fetch}={}){
  if(!source.animated)return;
  if(!biliImageUrl(uploadedUrl))throw new Error('动图校验地址不是 B站图片地址，已停止。');
  let response;
  try{
    response=await fetchImpl(uploadedUrl,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(45000)});
    if(!response.ok)throw Object.assign(new Error(`HTTP ${response.status}`),{httpStatus:response.status});
  }catch(cause){
    const message=cause.httpStatus?`B站动图地址读取失败（HTTP ${cause.httpStatus}），无法核验动画。`:`B站动图读取失败，无法核验动画：${cause.message}`;
    throw Object.assign(new Error(message,{cause}),{httpStatus:cause.httpStatus});
  }
  const actual=sniffImage(new Uint8Array(await response.arrayBuffer()));
  if(!actual.animated||actual.mime!==source.mime||actual.frames!==source.frames)throw new Error(`动图上传后格式或帧数发生变化（${source.frames} → ${actual.frames}），暂不保存草稿。`);
  if(source.mime==='image/gif'&&JSON.stringify(actual.delays)!==JSON.stringify(source.delays))throw new Error('动图上传后播放时序发生变化，暂不保存草稿。');
}
export async function migrateImages(html,{coverUrl='',client,cache={},cacheKey='',localFiles=new Map(),savedPaths=new Map(),generatedImages=new Map(),dividerSources=new Set(),fetchImpl=fetch,readDividerPixelsImpl,padImageImpl=padImage,onImageSizeRejected,onProgress=()=>{},onCache=()=>{}}){
  const doc=new DOMParser().parseFromString(html,'text/html');
  const mediaNodes=[...doc.querySelectorAll('img')].filter(node=>!wechatEmote(node));
  const sources=[...new Set(mediaNodes.map(n=>n.getAttribute('src')).concat(coverUrl||[]))];
  const replacements=new Map(),images=new Map(),notices=[];
  const dividerAnchors=dividerSources.size?decorativeDividerAnchors(doc.body):new Map();
  let removedDividers=0;
  for(let index=0;index<sources.length;index++){
    const src=sources[index];if(!src)throw new Error('正文包含缺少地址的图片');
    onProgress({index,total:sources.length,source:src,state:'loading'});
    const capture=src!==coverUrl?generatedImages.get(src):undefined;
    const occurrences=mediaNodes.filter(node=>node.getAttribute('src')===src);
    let original,stage='download',attemptedSize;
    try{
      original=await downloadImage(src,{fetchImpl,localFiles,savedPaths});
      if(src!==coverUrl&&dividerSources.has(src)&&occurrences.length&&occurrences.every(node=>dividerAnchors.has(node))&&
        await isDecorativeDivider(original,readDividerPixelsImpl)){
        for(const node of occurrences)dividerAnchors.get(node).remove();
        removedDividers+=occurrences.length;
        onProgress({index,total:sources.length,source:src,state:'done',decorative:true});
        continue;
      }
      // The previous version stored generated, potentially padded uploads
      // under a separate key. Only byte-preserving cache entries are reused.
      let key=cacheKey+':'+original.hash,uploaded=cache[key],sent=original;
      if(uploaded&&(!biliImageUrl(uploaded.url)||uploaded.padding))uploaded=null;
      let replacedExpiredAnimation=false;
      if(uploaded&&original.animated){
        stage='verify';
        try{await verifyAnimation(uploaded.url,original,{fetchImpl});}
        catch(error){
          // The source has already been downloaded intact. A missing cached
          // CDN object is not a source failure; upload those same bytes once.
          if(![404,410].includes(error.httpStatus))throw error;
          delete cache[key];await onCache(cache);uploaded=null;
          replacedExpiredAnimation=true;
          onProgress({index,total:sources.length,source:src,state:'reuploading'});
        }
      }
      if(!uploaded){
        stage='upload';
        const upload=asset=>client.uploadImage(asset.blob,{filename:asset.hash.slice(0,16)+'.'+asset.extension});
        try{uploaded=await upload(original);}
        catch(error){
          if(Number(error.code)!==4125014||typeof onImageSizeRejected!=='function')throw error;
          const sizes=imagePaddingSizes(original);
          const canSkip=src!==coverUrl&&!occurrences.some(node=>node.closest('[data-formula],[data-latex]'));
          let decision;
          try{decision=await onImageSizeRejected({index:index+1,total:sources.length,blob:original.blob,width:original.width,height:original.height,
            mime:original.mime,bytes:original.size,occurrences:occurrences.length,cover:src===coverUrl,capture,canPad:sizes.length>0,canSkip,animated:original.animated});
          }catch{throw error;}
          if(decision==='skip'&&canSkip){
            for(const node of occurrences){
              // A caption stored on the image is still authored text.
              const caption=node.getAttribute('data-caption');
              if(caption&&!node.closest('figure')?.querySelector('figcaption'))node.replaceWith(doc.createTextNode(caption));
              else node.remove();
            }
            notices.push({severity:'warning',message:`已按你的选择删除第 ${index+1} 张图片（${occurrences.length} 处），其余内容继续导入。`});
            onProgress({index,total:sources.length,source:src,state:'done'});
            continue;
          }
          if(decision!=='pad'||!sizes.length)throw error;
          let lastError=error;
          for(const size of sizes){
            attemptedSize=size;
            onProgress({index,total:sources.length,state:'retrying'});
            const candidate=await padImageImpl(original,size);
            if(candidate.mime!=='image/png'||candidate.animated||candidate.width!==size.width||candidate.height!==size.height)throw new Error('图片补边结果无效。');
            // Store by the actual padded bytes. A future import of the same
            // original still gets its own explicit decision after rejection.
            const candidateKey=cacheKey+':'+candidate.hash;
            const cached=cache[candidateKey];
            try{
              uploaded=cached&&!cached.padding&&biliImageUrl(cached.url)?cached:await upload(candidate);
              sent=candidate;key=candidateKey;break;
            }catch(next){lastError=next;if(Number(next.code)!==4125014)throw next;}
          }
          if(!uploaded)throw lastError;
          notices.push({severity:'warning',message:`已按你的选择保留第 ${index+1} 张图片并补充透明边距（${original.width}×${original.height} → ${sent.width}×${sent.height}）。`});
        }
        if(!biliImageUrl(uploaded.url))throw new Error('B站返回了非站内图片地址，已停止。');
        stage='verify';
        if(!uploaded.animationVerified)await verifyAnimation(uploaded.url,original,{fetchImpl});
        uploaded={...uploaded,width:uploaded.width||sent.width,height:uploaded.height||sent.height,size:uploaded.size??sent.size/1024,bytes:sent.size,mime:sent.mime,frames:sent.frames,animated:sent.animated};
        cache[key]=uploaded;await onCache(cache);
        if(replacedExpiredAnimation)notices.push({severity:'info',message:`第 ${index+1} 张动图的 B站缓存地址已失效，已使用原始动图重新转存并核验。`});
      }
      replacements.set(src,uploaded.url);images.set(uploaded.url,uploaded);
      onProgress({index,total:sources.length,source:src,state:'done',animated:original.animated,frames:original.frames});
    }catch(error){
      const details=original?`（${original.width}×${original.height}，${original.extension.toUpperCase()}，${original.size} 字节）`:'';
      const origin=capture?`（第 ${capture.index} 处局部转图：${capture.reason}）`:'';
      const hint=capture&&Number(error.code)===4125014?'。请核对该局部是否可以保留为原生内容。':'';
      const retry=attemptedSize?`（已尝试补边至 ${attemptedSize.width}×${attemptedSize.height}）`:'';
      const failure=new Error(`第 ${index+1} 张图片处理失败${details}${origin}${retry}：${error.message}${hint}`,{cause:error});
      let source='unknown';
      try{const url=new URL(src);source=url.protocol==='data:'?'embedded':url.origin+url.pathname;}catch{/* No unparsed source is logged. */}
      // Local diagnostics only: never include query tokens, fragments, image bytes,
      // authentication state or the full source article in console output.
      failure.imageDiagnostic={index:index+1,total:sources.length,stage,source,code:error.code,httpStatus:error.httpStatus,...(capture?{raster:{index:capture.index,reason:capture.reason}}:{}),...(attemptedSize?{attemptedSize}:{}),
        ...(original?{mime:original.mime,width:original.width,height:original.height,bytes:original.size,sha256:original.hash,frames:original.frames}:{})};
      onProgress({index,total:sources.length,source:src,state:'error',message:failure.message});
      throw failure;
    }
  }
  for(const node of mediaNodes){
    if(!doc.body.contains(node))continue;
    const src=node.getAttribute('src');node.setAttribute('src',replacements.get(src));
    for(const attr of [...node.attributes])if(/^(?:data-src|srcset|data-back|data-original|data-url|data-srcset)$/i.test(attr.name))node.removeAttribute(attr.name);
  }
  if(removedDividers)notices.push({severity:'info',message:`已略去 ${removedDividers} 张透明花边分隔装饰，保留正文配图。`});
  return {html:doc.body.innerHTML,coverUrl:coverUrl?replacements.get(coverUrl):'',images,cache,notices};
}
