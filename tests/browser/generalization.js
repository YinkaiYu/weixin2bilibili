import {cleanArticle} from '/lib/article.js';
import {prepareForNative} from '/lib/raster.js';
import {toOpus} from '/lib/opus.js';
import {inspectBlob,migrateImages} from '/lib/media.js';

const assert=(condition,message)=>{if(!condition)throw new Error(message);};
const parse=html=>new DOMParser().parseFromString(html,'text/html');
function solidImage(color){const canvas=document.createElement('canvas');canvas.width=240;canvas.height=120;const context=canvas.getContext('2d');context.fillStyle=color;context.fillRect(0,0,240,120);return canvas.toDataURL();}
async function pixels(url){const image=new Image();image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const context=canvas.getContext('2d');context.drawImage(image,0,0);return (x,y)=>[...context.getImageData(x,y,1,1).data].slice(0,3);}

document.querySelector('#run').onclick=async()=>{
  const status=document.querySelector('#status'), examples=document.querySelector('#examples');
  status.textContent='正在运行';status.dataset.done='false';examples.replaceChildren();
  const results=[];
  try{
    const emoteSource=cleanArticle('<p>文字前<img src="https://res.wx.qq.com/t/wx_fed/we-emoji/res/assets/newemoji/Yellowdog.png" style="display:inline-block;width:1em">文字后</p>');
    const preparedEmote=await prepareForNative(emoteSource.html,{downloadImageImpl:()=>{throw new Error('原生表情不应下载');}});
    const nativeEmote=toOpus(preparedEmote.html,{document});
    assert(preparedEmote.rasterized===0&&!nativeEmote.blockingIssues.length,'原生表情无需截图或图片上传');
    assert(JSON.stringify(nativeEmote.content.paragraphs[0].text.nodes.map(n=>n.emote?.raw_text||n.word?.words))===JSON.stringify(['文字前','[doge]','文字后']),'表情与前后文字保持同一段落顺序');
    results.push('通过：微信狗头转为原生表情，整段文字保持可编辑');
    for(const [title,color,size] of [['量子材料的新线索','#173f8a',23],['另一篇文章的标题','#24633a',28],['A new topic','#7a2855',19]]){
      const cleaned=cleanArticle(`<h2 style="color:white;background:${color};font-size:${size}px">${title}</h2><p>正文继续保留。</p>`);
      const prepared=await prepareForNative(cleaned.html);
      assert(prepared.rasterized===0,`${title}: 应保持原生文字`);
      const native=toOpus(prepared.html,{document});
      assert(!native.blockingIssues.length,native.blockingIssues.join(';'));
      const word=native.content.paragraphs.flatMap(p=>p.text?.nodes||[]).find(n=>n.word?.words===title)?.word;
      assert(word?.color===color&&word.style.bold&&!word.bg_style,`${title}: 应使用底色作为加粗字色`);
      results.push(`通过：不同文案、配色与字号 ${title}`);
    }
    const blue=solidImage('#1144cc'), red=solidImage('#dd2244');
    const label=cleanArticle(`<section style="display:flex"><section style="display:inline-block;width:auto;padding:13px 25px;background:url(${blue}) center/100% 100% no-repeat"><p style="color:#6ab3e0"><strong>未见过的带背景标题</strong></p></section></section><section style="display:flex"><section style="display:inline-block;width:100%;padding:20px;background:rgba(231,245,251,.55)"><p><strong>特征温度 T<sub>a</sub></strong></p><p>正文及 T<sub>b</sub></p></section></section>`);
    const labelPrepared=await prepareForNative(label.html);
    assert(label.stats.removedDecorativeBackgrounds===1&&label.stats.removedAnswerPanelBackgrounds===1,'清理标题贴图与纯文字面板底色');
    assert(labelPrepared.rasterized===0,'标题和纯文字面板不应转图');
    const labelNative=toOpus(labelPrepared.html,{document});
    assert(!labelNative.blockingIssues.length,labelNative.blockingIssues.join(';'));
    assert(labelNative.content.paragraphs.some(p=>p.text?.nodes?.some(n=>n.word?.words==='未见过的带背景标题')),'标题保留原生文字');
    results.push('通过：带背景标题与文字面板保持原生');
    const ribbon=cleanArticle(`<section style="display:flex"><section style="font-size:20px;background-color:#e7a240"><p><strong>新的器材标题</strong></p></section><section data-lazy-bgimg="${blue}" style="width:22px;height:28px;margin-top:-10px;background-color:#e7a240"><br></section></section>`);
    const ribbonPrepared=await prepareForNative(ribbon.html);
    assert(ribbon.stats.removedSmallDecorations===1&&ribbonPrepared.rasterized===0,'标题小饰片不应变成扁长图片');
    assert(toOpus(ribbonPrepared.html,{document}).content.paragraphs.some(p=>p.text?.nodes.some(n=>n.word?.words==='新的器材标题')),'标题保留为原生文字');
    results.push('通过：标题旁饰片清理，标题不转图');
    for(const background of [
      'linear-gradient(90deg,rgba(20,30,40,.03) 0%,transparent 12%) left top/24px 24px repeat,linear-gradient(360deg,rgba(20,30,40,.04) 0%,transparent 12%) left top/24px 24px repeat',
      'linear-gradient(90deg,rgba(20,30,40,.05) 3%,transparent 3%) center/20px 20px no-repeat,linear-gradient(360deg,rgba(20,30,40,.05) 3%,transparent 3%) transparent'
    ]){
      const paper=cleanArticle(`<section style="background:${background}"><p>正文第一段</p><p>第二段 <span data-formula="x^2"></span></p><p><img src="${blue}"></p></section>`);
      const preparedPaper=await prepareForNative(paper.html);
      assert(paper.stats.removedDecorativeBackgrounds===1&&preparedPaper.rasterized===0,'纸纹不能使整篇正文转图');
      assert(parse(preparedPaper.html).images.length===1&&parse(preparedPaper.html).querySelector('[data-formula="x^2"]'),'内容图片和公式完整保留');
      const section=inside=>`<section style="background:${background}">${inside}</section>`;
      const split=cleanArticle(section(`<span><img src="${blue}" style="display:block"><span style="font-size:13px;color:#888">测量图片的说明</span></span>`)+
        section('<p>正文第一段</p><blockquote><span style="display:block;font-size:28px;font-weight:bold;color:#eeddfa">❝</span><p>这是一段有实际内容的独立引用文字。</p></blockquote><p>正文最后一段</p>')+section('<p>后续解释</p>'));
      assert(split.stats.removedDecorativeBackgrounds===3&&split.stats.removedQuoteOrnaments===1,'重复纸纹和独立引用装饰不应使短段或图片截图');
      assert(parse(split.html).images.length===1&&(await prepareForNative(split.html)).rasterized===0,'短图片段保持原生');
      const navigation='<pre><code>问答导航<br>Q1 第一条新问题<br>Q2 第二条新问题</code></pre>';
      const directory=cleanArticle(`<section style="background:${background}">${navigation}</section>`);
      const preparedDirectory=await prepareForNative(directory.html);
      assert(directory.stats.removedDecorativeBackgrounds===1&&preparedDirectory.rasterized===0,'导航纸纹不应触发转图');
      const paragraphs=toOpus(preparedDirectory.html,{document}).content.paragraphs;
      assert(paragraphs.length===3&&paragraphs.every(p=>p.para_type===1),'问答导航应保留三行原生文字');
      const code=cleanArticle(`<section style="background:${background}">${navigation.replace('问答导航','示例代码')}</section>`);
      assert(code.stats.removedDecorativeBackgrounds===0,'普通代码块的背景继续保留');
    }
    const table=cleanArticle('<table><thead><tr><th>样本</th><th>结果</th></tr></thead><tbody><tr><td><b style="color:#7450ac">A</b></td><td><section data-formula="x^2"><svg viewBox="0 0 10 10"><path d="M1 1 L9 9"/></svg></section><section>单位说明</section></td></tr><tr><td>B</td><td>另一组结果</td></tr></tbody></table>');
    const nativeTable=toOpus(table.html,{document});
    assert(table.stats.flattenedTables===1&&(await prepareForNative(table.html)).rasterized===0&&!nativeTable.blockingIssues.length&&nativeTable.stats.formulas===1,'简单表保留可编辑的数据和公式');
    results.push('通过：多层纸纹与默认背景尺寸保持正文原生');
    const gif='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    const animatedHeader=cleanArticle(`<p><img src="${gif}" data-type="gif" data-w="700" data-ratio="0.2"></p><section style="display:grid"><section style="grid-area:1/1"><div style="pointer-events:none;line-height:0"><img src="${gif}" data-type="gif"></div></section><section style="grid-area:1/1;font-size:32px;color:#354f80"><strong>新的展示标题</strong></section></section><p>实验正文</p><p><img src="${gif}" data-type="gif" alt="实验过程"></p>`);
    const animatedPrepared=await prepareForNative(animatedHeader.html);
    assert(animatedHeader.stats.removedDecorativeImages===2&&animatedPrepared.rasterized===0,'横幅与标题动效清理后不再触发静态截图');
    assert(parse(animatedPrepared.html).images[0]?.src===gif&&animatedHeader.stats.gifs===1,'正文 GIF 地址保持原样');
    results.push('通过：清理开头横幅与动效装饰，保留正文 GIF');
    const furniture=cleanArticle(`<header style="display:grid;grid-template-columns:100%"><section style="grid-area:1/1"><div style="pointer-events:none;line-height:0"><img src="${blue}" alt="图片"></div></section><section style="grid-area:1/1;color:#914532;font-size:35px"><strong>新的主题标题</strong></section></header><section style="display:flex"><div><div style="width:40px"><img src="${red}" alt="图片"></div></div><div style="font-size:20px"><strong>新的小标题</strong></div><div><div style="transform:scaleX(-1);width:40px"><img src="${red}" alt="图片"></div></div></section><p>正文配图保留</p><figure><img src="${blue}" alt="数据图"><figcaption>实验数据</figcaption></figure>`);
    assert(furniture.stats.removedDecorativeImages===3,'只清理标题的非交互拼贴和镜像边饰');
    const furnitureNative=await prepareForNative(furniture.html);
    assert(furnitureNative.rasterized===0,'标题装饰清理后不应转图');
    assert(parse(furnitureNative.html).images.length===1,'正文配图不能被删');
    assert(parse(furnitureNative.html).body.textContent==='新的主题标题新的小标题正文配图保留实验数据','标题、正文与图注必须完整');
    results.push('通过：标题装饰清理、文字可编辑与正文配图保留');
    const inlineBox='display:inline-block;vertical-align:middle';
    const inlineFurniture=cleanArticle(`<div><p>前文</p><section style="${inlineBox}"><img src="${red}" style="width:28px"></section><section style="${inlineBox};font-size:20px;color:#376284"><strong>新的小节</strong></section><section style="${inlineBox};transform:rotateY(180deg)"><img src="${blue}" style="width:28px"></section><p>后文</p></div>`);
    assert(inlineFurniture.stats.removedDecorativeImages===2,'混排小标题的镜像装饰应移除');
    const inlinePrepared=await prepareForNative(inlineFurniture.html);
    assert(inlinePrepared.rasterized===0,'混排小标题不应转图');
    const inlineWords=toOpus(inlinePrepared.html,{document}).content.paragraphs.flatMap(p=>p.text?.nodes.map(n=>n.word?.words)||[]);
    assert(JSON.stringify(inlineWords)===JSON.stringify(['前文','新的小节','后文']),'标题与前后段落保持原生顺序');
    results.push('通过：混排标题边饰清理，保留前后段落');
    const outlinedInk='rgb(203, 160, 121)';
    const shadows=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([x,y])=>`${outlinedInk} ${x}px ${y}px 0px`).join(',');
    const titleSkin='display:inline-block;width:auto;padding:10px 15px;background-size:100% 100%;background-repeat:no-repeat';
    const outlined=cleanArticle(`<section style="display:flex;justify-content:center"><section style="${titleSkin}" data-lazy-bgimg="${blue}"><br></section><section style="${titleSkin};margin-left:-8px" data-lazy-bgimg="${red}"><p style="color:white;text-shadow:${shadows}"><strong>新的研究标题</strong></p></section></section><p>正文</p>`);
    const outlinedPrepared=await prepareForNative(outlined.html);
    assert(outlined.stats.adaptedOutlinedHeadings===1&&outlinedPrepared.rasterized===0&&!outlinedPrepared.blockingIssues.length,'描边标题应保留原生文字');
    assert(toOpus(outlinedPrepared.html,{document}).content.paragraphs.some(p=>p.text?.nodes.some(n=>n.word?.words==='新的研究标题'&&n.word.style.bold)),'描边标题应有可编辑原生节点');
    results.push('通过：描边标题与重叠贴图按原生文字适配');
    const overlay=`<section style="display:grid;grid-template-columns:100%;grid-template-rows:100%;width:240px;height:120px"><div style="grid-column-start:1;grid-row-start:1"><img src="${blue}" style="display:block;width:240px;height:120px"></div><div style="grid-column-start:1;grid-row-start:1;width:60px;height:60px;margin:20px 0 0 30px"><img src="${red}" style="display:block;width:60px;height:60px"></div><div style="grid-column-start:1;grid-row-start:1;align-self:end;color:white;font-weight:bold">保留全部叠层内容</div></section>`;
    const cleaned=cleanArticle(overlay);
    assert(parse(cleaned.html).images.length===2,'未经确认的图片必须保留');
    const prepared=await prepareForNative(cleaned.html);
    assert(!prepared.blockingIssues.length,prepared.blockingIssues.join(';'));
    assert(prepared.rasterized===1,'叠层组合应作为一个局部转换');
    const output=parse(prepared.html), pixel=await pixels(output.images[0].src);
    assert(JSON.stringify(pixel(10,10))==='[17,68,204]','底层蓝色图片像素必须保留');
    assert(JSON.stringify(pixel(70,50))==='[221,34,68]','上层红色图片的位置与遮挡必须保留');
    const preview=document.createElement('div');preview.className='example';preview.innerHTML=prepared.html;examples.append(preview);
    results.push('通过：未知图片保留、叠层位置和上下层像素');
    const rotated=cleanArticle(`<section style="display:grid;grid-template-columns:100%;grid-template-rows:100%;width:240px;aspect-ratio:2 / 1;overflow:hidden"><div style="grid-column-start:1;grid-row-start:1"><img src="${blue}" style="display:block;width:240px;height:120px"></div><div style="grid-column-start:1;grid-row-start:1;width:60px;height:60px;margin:20px 0 0 30px;transform:rotateZ(45deg);transform-origin:50% 50%;opacity:.5;z-index:2"><img src="${red}" style="display:block;width:60px;height:60px"></div></section>`);
    const rotation=await prepareForNative(rotated.html);
    assert(!rotation.blockingIssues.length,rotation.blockingIssues.join(';'));
    assert(rotation.rasterized===1,'旋转组合应作为一个局部');
    const rotatedPixel=await pixels(parse(rotation.html).images[0].src);
    assert(JSON.stringify(rotatedPixel(120,100))==='[119,51,136]','旋转中心应保留半透明颜色混合');
    assert(JSON.stringify(rotatedPixel(68,48))==='[17,68,204]','旋转后角部应露出底层，不能重复放大旋转');
    const rotatedPreview=document.createElement('div');rotatedPreview.className='example';rotatedPreview.innerHTML=rotation.html;examples.append(rotatedPreview);
    results.push('通过：组合比例、裁切、旋转和半透明像素');
    const inline=cleanArticle('<p>前文 <span style="color:white;background:#005577">普通行内重点</span> 后文</p><p>独立正文</p>');
    const fallback=await prepareForNative(inline.html);
    assert(!fallback.blockingIssues.length,fallback.blockingIssues.join(';'));
    assert(fallback.rasterized===1,'不属于标题的浅字底色应局部保真转换');
    assert(fallback.html.includes('独立正文'),'其他正文必须保持文字');
    const fallbackPreview=document.createElement('div');fallbackPreview.className='example';fallbackPreview.innerHTML=fallback.html;examples.append(fallbackPreview);
    results.push('通过：行内重点完整底色保留，其他正文保持可编辑');
    // A failed generated PNG remains a visible conversion problem.
    const screenshot=parse(fallback.html).images[0].src;
    const original=await inspectBlob(await (await fetch(screenshot)).blob());
    assert(fallback.generatedImages.has(screenshot),'only locally rendered PNGs carry trusted provenance');
    const attempts=[];
    let rejected;
    try{await migrateImages(cleanArticle(fallback.html).html,{
      generatedImages:fallback.generatedImages,client:{uploadImage:async blob=>{
        const info=await inspectBlob(blob);attempts.push(info);
        throw Object.assign(new Error('模拟 B站尺寸错误'),{code:4125014});
      }}
    });}catch(error){rejected=error;}
    assert(attempts.length===1&&attempts[0].hash===original.hash,'upload preserves original screenshot bytes');
    assert(rejected?.imageDiagnostic?.code===4125014&&rejected.imageDiagnostic.raster.index===1,'size rejection identifies the raster location');
    assert(fallback.warnings.some(text=>text.includes('第 1 处局部转图')&&text.includes(`${original.width}×${original.height}`)),'accepted screenshots also have visible size and reason warnings');
    results.push('通过：局部转图逐项提示，尺寸拒绝保留错误并定位截图');
    let confirmed=false;const approved=[];
    const kept=await migrateImages(cleanArticle(fallback.html).html,{
      generatedImages:fallback.generatedImages,
      onImageSizeRejected:async info=>{assert(info.canPad&&info.blob.size===original.size,'review uses original locally decoded image');confirmed=true;return 'pad';},
      client:{uploadImage:async blob=>{
        const info=await inspectBlob(blob);approved.push(info);
        if(!confirmed)throw Object.assign(new Error('模拟 B站尺寸错误'),{code:4125014});
        return {url:'https://i0.hdslb.com/bfs/mock/approved.png',width:info.width,height:info.height,size:info.size/1024};
      }}
    });
    assert(confirmed&&approved.length===2&&approved[0].hash===original.hash,'only user confirmation permits padding');
    const padded=approved[1];
    assert(padded.width===original.width&&padded.height>original.height&&kept.notices.some(n=>n.message.includes('按你的选择')),'explicit padding reports actual size');
    async function bitmapPixels(info){
      const bitmap=await createImageBitmap(info.blob);
      const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
      const context=canvas.getContext('2d');context.drawImage(bitmap,0,0);bitmap.close();return context;
    }
    const before=await bitmapPixels(original),after=await bitmapPixels(padded);
    const originalPixels=before.getImageData(0,0,original.width,original.height).data;
    const paddedPixels=after.getImageData(0,Math.floor((padded.height-original.height)/2),original.width,original.height).data;
    assert(originalPixels.every((byte,index)=>byte===paddedPixels[index]),'user-selected padding preserves original pixels');
    assert(after.getImageData(0,0,1,1).data[3]===0,'new margin is transparent');
    results.push('通过：用户确认后补边保留原画面');
    const marker=cleanArticle('<p><span style="background:linear-gradient(transparent 60%,var(--accent,#f4d58b) 40%)">未见过的高亮文字</span></p>');
    assert(marker.stats.adaptedGradientMarkers===1,'渐变变量fallback应解析为高亮色');
    const markerNative=toOpus(marker.html,{document});
    assert(!markerNative.blockingIssues.length,markerNative.blockingIssues.join(';'));
    const marked=markerNative.content.paragraphs.flatMap(p=>p.text?.nodes||[]).find(n=>n.word?.words==='未见过的高亮文字')?.word;
    assert(marked?.bg_style?.color?.color==='#f4d58b','原生高亮色应保留');
    results.push('通过：带变量fallback的渐变高亮保持原生文字');
    const formula=cleanArticle('<section style="background:#eef2ff"><p>E=mc<sup>2</sup></p><p>其他段落保持文字</p></section>');
    const rendered=await prepareForNative(formula.html);
    assert(!rendered.blockingIssues.length,rendered.blockingIssues.join(';'));
    assert(rendered.rasterized===1&&rendered.html.includes('其他段落保持文字'),'带底色公式只转换自身段落');
    const formulaPreview=document.createElement('div');formulaPreview.className='example';formulaPreview.innerHTML=rendered.html;examples.append(formulaPreview);
    results.push('通过：带底色公式局部保留，其他段落仍可编辑');
    status.textContent=results.join('\n');status.dataset.done='true';
  }catch(error){status.textContent=results.concat(`失败：${error.message}`).join('\n');}
};
