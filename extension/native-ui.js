/* Content script: a small import entry inside the native Bilibili editor. */
(() => {
  'use strict';
  const HOST_ID = 'wechat-bilibili-native-import';
  const CONTROLLER_KEY = '__wechatBilibiliNativeUiController';
  if (window.top !== window) return;
  function isEditorUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname === 'member.bilibili.com' && !url.port && !url.username && !url.password && /^(?:\/york\/read-editor|\/platform\/upload\/text\/(?:new-edit|edit))\/?$/.test(url.pathname);
    } catch { return false; }
  }
  if (globalThis[CONTROLLER_KEY]) { globalThis[CONTROLLER_KEY].refresh(); return; }

  function mountUi() {

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
  // Closed shadow prevents the page from obtaining our controls and dispatching
  // synthetic import clicks. Controller access stays in the extension world.
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `
    <style>
      :host{all:initial;color-scheme:light;font-family:Arial,"Microsoft YaHei",sans-serif;color:#18191c;font-size:14px;line-height:1.5}
      *{box-sizing:border-box}button,input,summary,label{font:inherit}button,label,summary{-webkit-tap-highlight-color:transparent}
      button{cursor:pointer;border:0}button:disabled{cursor:default;opacity:.5}button:focus-visible,input:focus-visible,summary:focus-visible,label:focus-visible{outline:3px solid #80d7f4;outline-offset:3px}
      [hidden]{display:none!important}
      .launch{pointer-events:auto;position:fixed;right:28px;bottom:88px;height:42px;padding:0 20px;border:1px solid #b6e8f8;border-radius:22px;background:#fff;color:#007dab;font-weight:600;box-shadow:0 3px 15px #142b3b15;transition:background .15s}
      .launch:hover{background:#f2fbff}
      .overlay{pointer-events:auto;position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#0006}
      .dialog{position:relative;width:440px;max-width:100%;max-height:calc(100vh - 48px);overflow:auto;border:1px solid #e4e7ed;border-radius:16px;background:#fff;padding:28px;box-shadow:0 16px 64px #0003;text-align:left}
      .title{margin:0 32px 24px 0;font-size:20px;line-height:1.4;font-weight:600}
      .close{position:absolute;right:16px;top:14px;width:32px;height:32px;border-radius:8px;background:transparent;color:#9499a0;font-size:25px;line-height:1}
      .close:hover{background:#f1f2f3;color:#18191c}
      .url{display:block;width:100%;height:44px;padding:0 12px;background:#fff;border:1px solid #d7dce2;border-radius:8px;color:#18191c;font-size:14px}
      .url::placeholder{color:#9499a0}.url:focus{border-color:#00a1d6;outline:none;box-shadow:0 0 0 3px #00a1d61a}
      .primary{display:block;width:100%;margin-top:14px;min-height:42px;border-radius:8px;background:#00a1d6;color:white;font-weight:600}
      .primary:hover:not(:disabled){background:#008fbe}
      details{margin-top:18px}summary{width:max-content;cursor:pointer;color:#61666d;font-size:13px;user-select:none}summary:hover{color:#007dab}
      .local{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px}
      .file-label{display:inline-block;cursor:pointer;color:#007dab;background:#f1f9fc;border:1px solid #d9eef6;border-radius:6px;padding:5px 10px;font-size:13px}
      .file-label[aria-disabled="true"]{opacity:.5;cursor:default}
      .download-cover{display:block;margin-top:14px;padding:5px 10px;border:1px solid #d9eef6;border-radius:6px;background:#f1f9fc;color:#007dab;font-size:13px}.download-cover.error{border-color:#e5b8b7;color:#c43c39}
      .filename{display:block;flex:1;min-width:110px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#61666d;font-size:12px}
      .status{margin:16px 0 0;overflow-wrap:anywhere;color:#61666d;font-size:13px;white-space:pre-line}.status.error{color:#c43c39}.status.warning{color:#996815}.status.success{color:#16845c}
      .image-review{margin-top:14px;padding:12px;border:1px solid #e4e7ed;border-radius:8px}
      .image-preview{display:flex;align-items:center;justify-content:center;min-height:68px;background:#f1f2f3;border-radius:6px;overflow:hidden}
      .image-original{display:block;min-width:0;max-width:100%}
      .image-preview img,.image-preview canvas{display:block;max-width:100%;max-height:240px;object-fit:contain;background:repeating-conic-gradient(#e3e5e7 0% 25%,#fff 0% 50%) 0 0/16px 16px}
      .image-title,.image-context{margin:0 0 10px;color:#61666d;overflow-wrap:anywhere}
      .image-context{margin:10px 0 0}
      .image-actions{display:flex;gap:8px;margin-top:12px}
      .image-actions button{flex:1;min-height:42px;padding:6px 10px;border-radius:8px;font-weight:600}
      .image-pad{background:#00a1d6;color:#fff}.image-skip{background:#fff;border:1px solid #d7dce2;color:#18191c}
      .image-stop{display:block;margin:10px auto 0;padding:4px 10px;background:transparent;color:#61666d}
      .open,.recover,.new-draft{display:block;width:100%;margin-top:12px;min-height:40px;border:1px solid #00a1d6;border-radius:8px;color:#007dab;background:white;font-weight:600}
      .notices{margin-top:12px}.notice-group h3{margin:12px 0 6px;font-size:13px;font-weight:600}.notice-group[data-severity="error"] h3{color:#c43c39}.notice-group[data-severity="warning"] h3{color:#996815}.notice-group ul{margin:0;padding-left:18px;color:#61666d;font-size:13px;overflow-wrap:anywhere}.notice-group li+li{margin-top:6px}
      @media(max-width:520px){.launch{right:16px;bottom:84px}.overlay{padding:16px}.dialog{padding:24px;max-height:calc(100vh - 32px)}}
    </style>
    <button class="launch" type="button">导入公众号</button>
    <div class="overlay" hidden>
      <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="wechat-import-title">
        <h2 class="title" id="wechat-import-title">导入公众号</h2>
        <button class="close" type="button" aria-label="关闭">×</button>
        <form novalidate>
          <input class="url" type="url" aria-label="公众号文章链接" placeholder="粘贴公众号文章链接" autocomplete="off" spellcheck="false">
          <button class="primary" type="submit">导入为新草稿</button>
          <details class="more">
            <summary>更多</summary>
            <div class="local">
              <label class="file-label" tabindex="0" role="button" for="wechat-html-file">导入本地网页</label>
              <input id="wechat-html-file" class="html-file" type="file" accept=".html,.htm,text/html" tabindex="-1" hidden>
              <span class="filename html-name"></span>
            </div>
            <div class="local">
              <label class="file-label" tabindex="0" role="button" for="wechat-resource-folder">资源文件夹</label>
              <input id="wechat-resource-folder" class="resource-files" type="file" webkitdirectory multiple tabindex="-1" hidden>
              <span class="filename resource-name"></span>
            </div>
            <button class="download-cover" type="button" hidden>下载封面图</button>
          </details>
        </form>
        <p class="status" role="status" aria-live="polite" hidden></p>
        <section class="image-review" aria-label="图片处理选择" hidden>
          <p class="image-title"></p>
          <div class="image-preview">
            <a class="image-original" target="_blank" rel="noopener" tabindex="0" aria-label="查看原图"><img alt="待处理图片"></a>
            <canvas class="image-canvas" hidden aria-label="待处理图片预览"></canvas>
          </div>
          <p class="image-context" hidden></p>
          <div class="image-actions">
            <button class="image-pad" type="button">保留并补边</button>
            <button class="image-skip" type="button">删除并继续</button>
          </div>
          <button class="image-stop" type="button">停止导入</button>
        </section>
        <button class="open" type="button" hidden>打开草稿</button>
        <button class="recover" type="button" hidden>已确认没有草稿，重新导入</button>
        <button class="new-draft" type="button" hidden>另建新草稿</button>
        <details class="notices" hidden>
          <summary>详情</summary>
          <section class="notice-group" data-severity="error" hidden><h3>错误</h3><ul></ul></section>
          <section class="notice-group" data-severity="warning" hidden><h3>警告</h3><ul></ul></section>
          <section class="notice-group" data-severity="info" hidden><h3>信息</h3><ul></ul></section>
        </details>
      </section>
    </div>`;
  document.documentElement.append(host);
  const $ = selector => shadow.querySelector(selector);
  const launch = $('.launch'), overlay = $('.overlay'), form = $('form'), source = $('.url');
  const submit = $('.primary'), fileInput = $('.html-file'), resources = $('.resource-files');
  const status = $('.status'), openButton = $('.open'), recoverButton = $('.recover'), newDraftButton = $('.new-draft'), notices = $('.notices');
  const downloadButton=$('.download-cover');
  const imageReview=$('.image-review'),imageOriginal=$('.image-original'),imagePreview=imageOriginal.querySelector('img');
  const imageCanvas=$('.image-canvas'),imagePad=$('.image-pad'),imageSkip=$('.image-skip'),imageStop=$('.image-stop');
  let busy = false, completed = false, saveUncertain = false, recoveredUnverified = false, draftUrl = '', priorFocus = null, controllerPromise;
  let currentNotices=[];
  let cover=null,coverDownloading=false,coverRevision=0,coverFailureMessage='';
  let pendingImageReview=null;

  function finishImageReview(decision){
    const pending=pendingImageReview;
    if(!pending)return;
    pendingImageReview=null;
    imagePreview.onerror=null;imagePreview.removeAttribute('src');imageOriginal.removeAttribute('href');
    imageCanvas.width=0;imageCanvas.height=0;imageCanvas.hidden=true;
    URL.revokeObjectURL(pending.url);
    imageReview.hidden=true;
    pending.resolve(decision);
  }

  function reviewImage(info){
    if(!isEditorUrl(location.href)||pendingImageReview)return Promise.resolve('stop');
    let url;
    try{url=URL.createObjectURL(info.blob);}catch{return Promise.resolve('stop');}
    return new Promise(resolve=>{
      const pending={resolve,url};
      pendingImageReview=pending;
      $('.image-title').textContent=`第 ${info.index} 张图片 · ${info.width}×${info.height} · ${info.mime.replace('image/','').toUpperCase()}`;
      const detail=[];
      if(info.cover)detail.push('自定义封面');
      if(info.capture)detail.push(`第 ${info.capture.index} 处局部转图（${info.capture.reason}），删除会同时移除图中的内容`);
      if(info.occurrences>1)detail.push(`本文中出现 ${info.occurrences} 次`);
      if(info.animated)detail.push('动图需保留动画，不能静态补边');
      else if(!info.canPad)detail.push('当前尺寸无法安全补边');
      $('.image-context').textContent=detail.join(' · ');$('.image-context').hidden=!detail.length;
      imagePad.disabled=!info.canPad;imageSkip.hidden=!info.canSkip;
      imageOriginal.hidden=false;imageCanvas.hidden=true;
      imageOriginal.href=url;imagePreview.src=url;
      imagePreview.onerror=async()=>{
        // A page CSP can forbid a blob-backed IMG. A canvas preview uses the
        // same locally downloaded bytes without any network request.
        try{
          const bitmap=await createImageBitmap(info.blob);
          try{
            if(pendingImageReview!==pending)return;
            const scale=Math.min(1,1000/bitmap.width,600/bitmap.height);
            imageCanvas.width=Math.max(1,Math.round(bitmap.width*scale));imageCanvas.height=Math.max(1,Math.round(bitmap.height*scale));
            const context=imageCanvas.getContext('2d');if(!context)throw new Error('预览失败');
            context.drawImage(bitmap,0,0,imageCanvas.width,imageCanvas.height);
            imageOriginal.hidden=true;imageCanvas.hidden=false;
          }finally{bitmap.close();}
        }catch{if(pendingImageReview===pending)finishImageReview('stop');}
      };
      imageReview.hidden=false;
      showStatus('B站不接受这张图片的尺寸，请选择处理方式。','warning');
      if(overlay.hidden)open();
      (info.canPad?imagePad:info.canSkip?imageSkip:imageStop).focus();
    });
  }

  function showStatus(message, kind = '') {
    status.textContent = String(message || '');
    status.className = `status${kind ? ` ${kind}` : ''}`;
    status.setAttribute('role',kind==='error'?'alert':'status');
    status.setAttribute('aria-live',kind==='error'?'assertive':'polite');
    status.hidden = !message;
  }

  function setBusy(value) {
    busy = value;
    source.disabled = value;
    fileInput.disabled = value;
    resources.disabled = value;
    submit.disabled = value || completed || saveUncertain;
    recoverButton.disabled = value;
    newDraftButton.disabled = value;
    downloadButton.disabled = value || coverDownloading;
    for (const label of shadow.querySelectorAll('.file-label')) {
      label.setAttribute('aria-disabled', String(value));
      label.tabIndex = value ? -1 : 0;
    }
    form.setAttribute('aria-busy', String(value));
    for(const group of shadow.querySelectorAll('.more .local'))group.hidden=completed;
    $('.more').hidden=completed&&!safeCover(cover);
  }

  function open(sourceUrl) {
    if (!isEditorUrl(location.href)) return;
    if (!busy && sourceUrl) {
      source.value = String(sourceUrl);
      fileInput.value = '';
      resources.value = '';
      $('.html-name').textContent = '';
      $('.resource-name').textContent = '';
      resetResult();
    }
    if (overlay.hidden) priorFocus = document.activeElement;
    overlay.hidden = false;
    if (!busy) source.focus();
    else $('.close').focus();
  }

  function close() {
    finishImageReview('stop');
    overlay.hidden = true;
    coverRevision++;coverDownloading=false;
    downloadButton.disabled=busy;
    downloadButton.textContent=coverFailureMessage?'下载失败，重试':'下载封面图';
    if (priorFocus?.isConnected && typeof priorFocus.focus === 'function') priorFocus.focus();
  }

  function resetResult() {
    if (busy) return;
    completed = false;
    saveUncertain = false;
    recoveredUnverified = false;
    draftUrl = '';
    openButton.hidden = true;
    recoverButton.hidden = true;
    newDraftButton.hidden = true;
    clearCover();
    showNotices([]);
    notices.open = false;
    showStatus('');
    setBusy(false);
  }

  function isWechatUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname === 'mp.weixin.qq.com' && /^\/s(?:\/|$)/.test(url.pathname);
    } catch { return false; }
  }

  function safeDraftUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname === 'member.bilibili.com' && /^\/(?:york\/read-editor|platform\/upload\/text)(?:\/|$)/.test(url.pathname);
    } catch { return false; }
  }

  function safeCover(value) {
    try {
      const url=new URL(value?.url);
      return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&url.pathname.startsWith('/bfs/')&&['hdslb.com','biliimg.com'].some(domain=>url.hostname===domain||url.hostname.endsWith(`.${domain}`))&&typeof value.filename==='string';
    }catch{return false;}
  }

  function clearCover() {
    cover=null;coverRevision++;coverDownloading=false;coverFailureMessage='';
    downloadButton.hidden=true;downloadButton.disabled=false;downloadButton.textContent='下载封面图';downloadButton.classList.remove('error');
  }

  function showNotices(result,extra=[]) {
    const ranks={info:0,warning:1,error:2},messages=new Map();
    const legacy=(name,severity)=>(Array.isArray(result?.[name])?result[name]:[]).map(message=>({severity,message}));
    const items=Array.isArray(result)?result:Array.isArray(result?.notices)?result.notices:[...legacy('errors','error'),...legacy('warnings','warning'),...legacy('info','info')];
    for(const item of [...items,...extra]) {
      const message=typeof item==='string'?item:typeof item?.message==='string'?item.message:'';
      if(!message.trim())continue;
      const severity=Object.hasOwn(ranks,item?.severity)?item.severity:'warning';
      if(!messages.has(message)||ranks[severity]>ranks[messages.get(message).severity])messages.set(message,{severity,message});
    }
    currentNotices=[...messages.values()];
    const counts={error:0,warning:0,info:0};
    for(const group of notices.querySelectorAll('.notice-group')) {
      const severity=group.dataset.severity,list=group.querySelector('ul');list.replaceChildren();
      for(const item of currentNotices.filter(item=>item.severity===severity)) {
        const li=document.createElement('li');li.textContent=item.message;list.append(li);counts[severity]++;
      }
      group.hidden=!counts[severity];
    }
    notices.hidden=!currentNotices.length;
    notices.querySelector('summary').textContent=currentNotices.length?`详情（${currentNotices.length}）`:'详情';
    return counts;
  }

  function recordFailure(error) {
    showNotices(currentNotices,[...(Array.isArray(error?.notices)?error.notices:[]),{severity:'error',message:error?.message||'导入失败，请重试。'}]);
  }

  async function openDraft() {
    if (!safeDraftUrl(draftUrl)) throw new Error('草稿地址无效，请在 B 站草稿箱查看。');
    const response = await chrome.runtime.sendMessage({ type: 'OPEN_SAVED_DRAFT', draftUrl });
    if (response?.error || response?.ok === false) throw new Error(typeof response.error === 'string' ? response.error : response.error?.message || response.message || '无法打开草稿。');
  }

  async function importArticle(event) {
    event.preventDefault();
    if (!isEditorUrl(location.href) || busy || completed || saveUncertain) return;
    const sourceUrl = source.value.trim();
    const htmlFile = fileInput.files?.[0];
    if (!htmlFile && !isWechatUrl(sourceUrl)) {
      showStatus('请输入有效的微信公众号文章链接。', 'error');
      source.focus();
      return;
    }
    if (sourceUrl && !isWechatUrl(sourceUrl)) {
      showStatus('公众号文章链接不正确。', 'error');
      source.focus();
      return;
    }
    if (htmlFile && !/\.html?$/i.test(htmlFile.name) && htmlFile.type !== 'text/html') {
      showStatus('请选择保存的 HTML 网页。', 'error');
      return;
    }
    resetResult();
    setBusy(true);
    showStatus('正在读取文章…');
    try {
      const html = htmlFile ? await htmlFile.text() : undefined;
      const localFiles = Array.from(resources.files || []);
      if (!controllerPromise) controllerPromise = import(chrome.runtime.getURL('lib/native-controller.js')).catch(error => { controllerPromise = undefined; throw error; });
      const controller = await controllerPromise;
      let reviewedImages=0;
      const result = await controller.runImport({ sourceUrl, html, localFiles, onImageSizeRejected:async info=>{
        const decision=await reviewImage(info);
        if(decision==='pad'||decision==='skip')reviewedImages++;
        return decision;
      } }, message => showStatus(message));
      if (!safeDraftUrl(result?.draftUrl)) throw new Error('草稿已处理，但没有返回有效的草稿地址，请检查 B 站草稿箱。');
      completed = true;
      draftUrl = result.draftUrl;
      openButton.hidden = false;
      recoveredUnverified = result.recovered === true && result.verified === false;
      newDraftButton.hidden = !recoveredUnverified;
      if(safeCover(result.cover)){cover=result.cover;downloadButton.hidden=false;}
      $('.more').open=false;
      const verified=result.verified===true;
      const unchecked=recoveredUnverified?'已有草稿已保留，但核验未通过':result.verified===false?'草稿已保存，但核验未通过':'草稿已保存，核验结果未确认';
      let counts=showNotices(result);
      if(!verified&&!counts.error)counts=showNotices(currentNotices,[{severity:'error',message:unchecked}]);
      const reviewRaster=verified&&!counts.error&&Number.isInteger(result.rasterized)&&result.rasterized>0;
      const reviewImages=verified&&!counts.error&&reviewedImages>0;
      const reviewStatus=reviewRaster?`草稿已保存，请核对 ${result.rasterized} 处局部转图`:reviewImages?'草稿已保存，请核对图片处理结果':'草稿已保存，请核对警告';
      if(reviewRaster||reviewImages)notices.open=true;
      showStatus(!verified?unchecked:counts.error?'草稿已保存，但有错误待处理':reviewRaster||reviewImages||counts.warning?reviewStatus:'草稿已保存',!verified||counts.error?'error':reviewRaster||reviewImages||counts.warning?'warning':'success');
      if (verified && !counts.error && !reviewRaster && !reviewImages) {
        try { await openDraft(); }
        catch (error) { recordFailure(error);showStatus(`草稿已保存。${error.message || '请点击打开草稿。'}`, 'error'); }
      }
    } catch (error) {
      // A controller may report a confirmed save followed by a verification
      // error. Expose that draft and do not create another on an accidental retry.
      if(error?.imageDiagnostic)console.warn('[IOP Import] image failure',JSON.stringify(error.imageDiagnostic));
      if (safeDraftUrl(error?.draftUrl)) {
        draftUrl = error.draftUrl;
        completed = true;
        openButton.hidden = false;
      } else if (error?.saveUncertain === true) {
        saveUncertain = true;
        recoverButton.hidden = false;
      }
      recordFailure(error);
      const message=error?.message || '导入失败，请重试。';
      showStatus(safeDraftUrl(error?.draftUrl)&&!message.includes('草稿')?`草稿已保存，但处理未完成。${message}`:message, 'error');
    } finally { finishImageReview('stop');setBusy(false); }
  }

  launch.addEventListener('click', () => open());
  $('.close').addEventListener('click', close);
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  form.addEventListener('submit', importArticle);
  imagePad.addEventListener('click',()=>finishImageReview('pad'));
  imageSkip.addEventListener('click',()=>finishImageReview('skip'));
  imageStop.addEventListener('click',()=>finishImageReview('stop'));
  source.addEventListener('input', () => {
    if (busy) return;
    fileInput.value = '';
    resources.value = '';
    $('.html-name').textContent = '';
    $('.resource-name').textContent = '';
    resetResult();
  });
  fileInput.addEventListener('change', () => {
    if (busy) return;
    source.value = '';
    resources.value = '';
    $('.resource-name').textContent = '';
    $('.html-name').textContent = fileInput.files?.[0]?.name || '';
    resetResult();
  });
  resources.addEventListener('change', () => {
    if (busy) return;
    const files = Array.from(resources.files || []);
    $('.resource-name').textContent = files[0]?.webkitRelativePath?.split('/')[0] || (files.length ? `${files.length} 个文件` : '');
    resetResult();
  });
  for (const label of shadow.querySelectorAll('.file-label')) {
    label.addEventListener('click', event => { if (busy) event.preventDefault(); });
    label.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (!busy) shadow.getElementById(label.htmlFor).click();
      }
    });
  }
  openButton.addEventListener('click', () => openDraft().catch(error => {recordFailure(error);showStatus(error.message, 'error');}));
  downloadButton.addEventListener('click',async()=>{
    if(!isEditorUrl(location.href)||busy||coverDownloading||!safeCover(cover))return;
    const revision=coverRevision,selected=cover;
    if(coverFailureMessage)showNotices(currentNotices.filter(item=>item.message!==coverFailureMessage));
    coverFailureMessage='';coverDownloading=true;downloadButton.disabled=true;downloadButton.classList.remove('error');downloadButton.textContent='正在下载…';
    try{
      const response=await chrome.runtime.sendMessage({type:'DOWNLOAD_COVER',url:selected.url,filename:selected.filename});
      if(revision!==coverRevision)return;
      if(response?.cancelled||response?.error?.code==='CANCELLED')return;
      if(response?.ok!==true)throw new Error(typeof response?.error==='string'?response.error:response?.error?.message||'无法下载封面图，请重试。');
    }catch(error){
      if(revision!==coverRevision)return;
      coverFailureMessage=`封面图下载失败：${error?.message||'请重试。'}`;
      showNotices(currentNotices,[{severity:'error',message:coverFailureMessage}]);
      downloadButton.classList.add('error');
    }finally{
      if(revision===coverRevision){coverDownloading=false;downloadButton.disabled=busy;downloadButton.textContent=coverFailureMessage?'下载失败，重试':'下载封面图';}
    }
  });
  async function restartImport(reason) {
    if (!isEditorUrl(location.href) || busy || (reason === 'uncertain' ? !saveUncertain : !recoveredUnverified)) return;
    setBusy(true);
    showStatus('正在准备重新导入…');
    try {
      const htmlFile = fileInput.files?.[0];
      const html = htmlFile ? await htmlFile.text() : undefined;
      const controller = await controllerPromise;
      if (typeof controller?.resetPendingImport !== 'function') throw new Error('恢复组件未加载，请重新打开插件。');
      // A new job requires an explicit recovery/new-draft click. Neither action
      // changes or deletes a draft already saved on B站.
      await controller.resetPendingImport({ sourceUrl: source.value.trim(), html });
      setBusy(false);
      resetResult();
      await importArticle({ preventDefault() {} });
    } catch (error) {
      recordFailure(error);
      showStatus(error?.message || '重新导入失败，请重试。', 'error');
    } finally { setBusy(false); }
  }
  recoverButton.addEventListener('click', () => restartImport('uncertain'));
  newDraftButton.addEventListener('click', () => restartImport('new'));
  shadow.addEventListener('keydown', event => {
    if (overlay.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    if (event.key !== 'Tab') return;
    const focusable = Array.from($('.dialog').querySelectorAll('button:not([disabled]),input:not([disabled]),summary,[tabindex="0"]')).filter(el => {
      const details = el.closest('details');
      return !el.closest('[hidden]') && el.getAttribute('aria-disabled') !== 'true' && (!details || details.open || el.tagName === 'SUMMARY');
    });
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && shadow.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && shadow.activeElement === last) { event.preventDefault(); first?.focus(); }
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender?.id !== chrome.runtime.id || message?.type !== 'SHOW_IMPORT' || !isEditorUrl(location.href)) return;
    open(isWechatUrl(message.sourceUrl) ? message.sourceUrl : undefined);
    sendResponse?.({ ok: true });
  });
  function readHash() {
    const [name, query = ''] = location.hash.split('?');
    if (name !== '#wechat-import') return;
    const value = new URLSearchParams(query).get('source');
    open(isWechatUrl(value) ? value : undefined);
  }
  return {
    readHash,
    setRouteActive(active) {
      host.style.display = active ? 'block' : 'none';
      if (!active) {finishImageReview('stop');overlay.hidden = true;}
    },
  };
  }

  let ui = null, lastUrl = '';
  function refreshRoute() {
    const url = location.href;
    if (!isEditorUrl(url)) { ui?.setRouteActive(false); lastUrl = url; return; }
    if (!ui) ui = mountUi();
    ui.setRouteActive(true);
    if (url !== lastUrl) ui.readHash();
    lastUrl = url;
  }
  globalThis[CONTROLLER_KEY] = { refresh: refreshRoute };
  // B站's outer creator UI changes routes without reloading the document. Observe
  // its DOM render, and handle back/forward navigation, without patching page code.
  const observer = new MutationObserver(() => {
    if (globalThis.location?.href && globalThis.location.href !== lastUrl) refreshRoute();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  window.addEventListener('popstate', refreshRoute);
  window.addEventListener('hashchange', refreshRoute);
  refreshRoute();
})();
