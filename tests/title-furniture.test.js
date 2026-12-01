import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {cleanArticle} from '../extension/lib/article.js';
import {findRasterTargets} from '../extension/lib/raster.js';
import {classifyImportMessages} from '../extension/lib/import-notices.js';
import {toOpus} from '../extension/lib/opus.js';
globalThis.DOMParser=new JSDOM('').window.DOMParser;
const parse=html=>new DOMParser().parseFromString(html,'text/html');
const picture=(id,extra='')=>`<img src="https://mmbiz.qpic.cn/${id}.png" alt="图片" ${extra}>`;

function outlinedFrame({title,color,size,width,skins=false}){
  const shadow=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([x,y])=>`${color} ${x}px ${y}px 0px`).join(',');
  const text=`<div style="color:white;font-size:${size}px;text-shadow:${shadow}"><p><strong>${title}</strong></p></div>`;
  if(skins){
    const skin='display:inline-block;width:auto;padding:12px 18px;background-size:100% 100%;background-repeat:no-repeat';
    return `<section style="display:flex;justify-content:center"><section style="${skin}" data-lazy-bgimg="https://mmbiz.qpic.cn/accent-${width}.png"><br></section><section style="${skin};margin-left:-10px" data-lazy-bgimg="https://mmbiz.qpic.cn/title-${width}.png">${text}</section></section>`;
  }
  const edge=(side,transform='')=>`<section style="width:${width}px"><div style="line-height:0;${transform}">${picture(side+'-'+width,'data-type="gif"')}</div></section>`;
  return `<section style="display:flex;justify-content:center">${edge('left')}<section style="display:inline-block;background:#f7eee2;margin:0 -6px">${text}</section>${edge('right','transform:rotateZ(27deg)')}</section>`;
}

test('outlined compact heading furniture becomes readable native text across palettes and layouts',()=>{
  for(const [title,color,size,width] of [['材料实验','#854321',24,46],['Another discovery','#cba079',18,34]]){
    for(const skins of [true,false]){
      const row=outlinedFrame({title,color,size,width,skins});
      const source=`<p>前文</p>${row}<p>后续说明</p>${picture('independent')}`;
      const result=cleanArticle(source),doc=parse(result.html);
      assert.equal(result.stats.adaptedOutlinedHeadings,1);
      assert.equal(result.stats.images,1);
      assert.equal(result.stats.removedDecorativeImages,skins?0:2);
      assert.equal(result.stats.removedDecorativeBackgrounds,skins?2:0);
      assert.equal(doc.body.textContent,'前文'+title+'后续说明');
      assert.deepEqual(result.blockingIssues,[]);
      assert.equal(findRasterTargets(doc).length,0);
      assert.equal(cleanArticle(result.html).html,result.html);
      // A readable, author-derived ink must survive the native conversion.
      const heading=doc.querySelector('strong');
      const native=toOpus(heading.outerHTML,{document:doc});
      const word=native.content.paragraphs.flatMap(p=>p.text?.nodes||[]).find(node=>node.word?.words===title)?.word;
      assert.ok(word.style.bold);
      const channels=word.color.slice(1).match(/../g).map(hex=>parseInt(hex,16)/255);
      const luminance=channels.map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
      assert.ok(1.05/(luminance+.05)>=4.5,'adapted ink is readable against white');
      assert.ok(channels[0]>channels[2],'outline hue retained');
      for(const variant of [row.replace('justify-content:center','justify-content:start'),row+'<p style="font-size:12px;color:gray">测量结果图</p>',row.replace(/text-shadow:[^"]+/, 'text-shadow:1px 1px 2px black')]){
        assert.equal(cleanArticle(variant).stats.adaptedOutlinedHeadings,0);
      }
      const meaningful=skins?row.replace('data-lazy-bgimg','aria-label="测量图" data-lazy-bgimg'):row.replace('alt="图片"','alt="数据曲线"');
      assert.equal(cleanArticle(meaningful).stats.adaptedOutlinedHeadings,0);
    }
  }
});

test('offset background icons next to centered headings are removed while unknown artwork remains',()=>{
  for(const [title,size,color] of [['相变实验',26,'#314159'],['New findings',42,'#ab4321']]){
    const icon=`<section style="width:${size}px;height:${size}px;display:inline-block;background-size:contain;background-repeat:no-repeat" data-lazy-bgimg="https://mmbiz.qpic.cn/icon-${size}.png"></section>`;
    const row=`<section style="display:flex;justify-content:center;transform:translate3d(-${size/2}px,0px,0px)"><div><div style="transform:translateX(${size/2}px)">${icon}</div></div><section style="color:${color};font-size:20px"><p><strong>${title}</strong></p></section></section>`;
    const result=cleanArticle(row+'<p>正文</p>'+picture('diagram'));
    assert.equal(result.stats.removedSmallDecorations,1);
    assert.equal(result.stats.images,1);
    assert.equal(parse(result.html).body.textContent,title+'正文');
    assert.equal(findRasterTargets(parse(result.html)).length,0);
    for(const variant of [row.replace('translateX','rotate'),row.replace('justify-content:center','justify-content:start'),row.replace('data-lazy-bgimg','aria-label="实验图" data-lazy-bgimg'),row+'<p style="font-size:12px;color:gray">图示</p>']){
      assert.equal(cleanArticle(variant).stats.backgrounds,1);
    }
  }
});

test('dark syntax themes do not rasterize actual code blocks',()=>{
  for(const [ink,paper,source] of [['#abb2bf','#282c34','a := b'],['#ffffff','#113344','x = y']]){
    const html=cleanArticle(`<pre><code style="color:${ink};background-color:${paper}"><span>${source}</span><br><span>  next line</span></code></pre>`).html;
    const document=parse(html);
    assert.equal(findRasterTargets(document).length,0);
    const native=toOpus(html,{document});
    assert.deepEqual(native.blockingIssues,[]);
    assert.deepEqual(native.content.paragraphs,[{para_type:8,code:{lang:'',content:source+'\n  next line'}}]);
  }
});

test('keeps independent figures and formulas native in pale framed prose with inherited markers',()=>{
  for(const [background,ink,marker,id,formula] of [['#eff2f7','#345','#abdef0','sample-a','x^2'],['#faf3e2','#743','#f3ddb2','sample-b','R=UI']]){
    const src='https://mmbiz.qpic.cn/'+id+'.png';
    const picture=`<p style="text-align:center"><strong style="background-image:linear-gradient(transparent 60%, ${marker} 40%)"><span><img src="${src}"></span></strong></p>`;
    const block=`<section style="background:${background};color:${ink};border:2px solid #567;padding:12px"><p>解释<sup></sup>引用<sup>[1]</sup></p>${picture}<p>关系式 <span data-formula="${formula}"></span></p></section>`;
    const result=cleanArticle(block),doc=parse(result.html);
    assert.deepEqual(result.blockingIssues,[]);
    assert.equal(result.stats.removedAnswerPanelBackgrounds,1);
    assert.equal(result.stats.superscripts,1);
    assert.equal(doc.querySelector('img').src,src);
    assert.equal(doc.querySelector('[data-formula]').getAttribute('data-formula'),formula);
    assert.equal(findRasterTargets(doc).length,0);
    const url='https://i0.hdslb.com/bfs/mock/image.png';doc.querySelector('img').src=url;
    const native=toOpus(doc.body.innerHTML,{document:doc,images:new Map([[url,{width:600,height:300,size:80}]])});
    assert.deepEqual(native.blockingIssues,[]);
    assert.equal(native.stats.images,1);
    assert.equal(native.stats.formulas,2);
    // A diagram with text mixed into its marked wrapper or a much darker
    // framed surface retains the fallback instead of losing meaningful paint.
    assert.equal(cleanArticle(block.replace('<span><img','图中标注<span><img')).stats.removedAnswerPanelBackgrounds,0);
    assert.equal(cleanArticle(block.replace(background,'#333')).stats.removedAnswerPanelBackgrounds,0);
    assert.ok(cleanArticle(picture.replace('<strong','<strong aria-label="色彩图例"')).blockingIssues.length);
  }
});
const poster=(count,title='A different subject',color='#362866')=>`<header style="display:grid;grid-template-columns:100%">${Array.from({length:count},(_,i)=>`<section style="grid-area:1/1"><div style="pointer-events:none;line-height:0">${picture('random-'+i)}</div></section>`).join('')}<section style="grid-area:1/1;font-size:32px;color:${color}"><strong>${title}</strong></section></header>`;
const frame=(width,title,chapter=false)=>`<section style="display:flex;justify-content:center"><div><div style="width:${width}px">${picture('left')}</div></div><div style="font-size:20px">${chapter?'<p><b>CHAPTER 7</b></p>':''}<p><strong>${title}</strong></p></div>${chapter?'':`<div><div style="transform:scaleX(-1);width:${width}px">${picture('right')}</div></div>`}</section>`;

test('title furniture generalizes across text, colors, image addresses, counts and sizes',()=>{
  for(const [count,title,color,width] of [[2,'未见过的标题','#364b51',24],[5,'Another heading','#403473',48],[9,'相变与材料','#914532',63]]){
    const source=poster(count,title,color)+frame(width,title)+frame(width,title,true)+`<p>正文</p><figure>${picture('content','title="数据图"')}<figcaption>实验数据</figcaption></figure>`;
    const result=cleanArticle(source),doc=parse(result.html);
    assert.equal(result.stats.removedDecorativeImages,count+3);
    assert.equal(result.stats.images,1);assert.equal(result.stats.compositeLayouts,0);
    assert.equal(classifyImportMessages(result.warnings).find(item=>item.message.includes('张装饰图片'))?.severity,'info');
    assert.equal(doc.body.textContent,parse(source).body.textContent);
    assert.equal(findRasterTargets(doc).length,0);
    assert.match(doc.querySelector('img').src,/content/);
    assert.equal(cleanArticle(result.html).stats.images,1,'cleanup remains idempotent');
  }
});

test('captioned, semantic and formula images override decorative layout cues',()=>{
  for(const extra of ['title="测量曲线"','aria-label="原理图"','data-caption="说明"','data-latex="x^2"']){
    for(const source of [poster(3),frame(32,'测试'),frame(32,'测试',true)]){
      const result=cleanArticle(source.replace('alt="图片"',`alt="图片" ${extra}`));
      assert.equal(result.stats.removedDecorativeImages,0,extra);
    }
  }
  for(const source of [poster(3),frame(32,'测试')]){
    assert.equal(cleanArticle(source+'<p style="font-size:12px;color:gray">图：测量结果</p>').stats.removedDecorativeImages,0);
  }
});

test('ordinary image collages, body illustrations, pale labels and unmirrored images remain',()=>{
  for(const source of [poster(3).replaceAll('pointer-events:none;',''),'<p>正文开始</p>'+poster(3),poster(3,'白字','#fff'),frame(32,'标题').replace('scaleX(-1)','rotate(10deg)'),frame(180,'标题')]){
    assert.equal(cleanArticle(source).stats.removedDecorativeImages,0);
  }
});

const inlineSlot='display:inline-block;vertical-align:middle';
function inlineFrame({title='实验方法',color='#376284',size=20,width=32,mirror='rotateY(180deg)',side='right'}={}){
  const edge=key=>`<section style="${inlineSlot}"><div style="width:${width}px;${key===side?`transform:${mirror}`:''}">${picture(key+'-'+width)}</div></section>`;
  return `${edge('left')} <!-- spacer --> <section style="${inlineSlot};font-size:${size}px;font-weight:700;color:${color}">${title}</section>${edge('right')}`;
}

test('clears mirrored inline title edges without changing the surrounding article',()=>{
  const first=inlineFrame();
  const second=inlineFrame({title:'Unexpected results',color:'#78355a',size:16,width:23,side:'left',mirror:'scaleX( -1 )'}).replaceAll('alt="图片"','alt="图片" style="width:100%"');
  const before='<p>正文前段</p>';
  const between=`<figure>${picture('measurement','style="width:32px"')}<figcaption>测量示意</figcaption></figure>`;
  const after=`<p>其他实验</p>${picture('animation','data-type="gif" style="width:23px"')}<p>后续正文</p>`;
  const source=`<div>${before}${first}${between}${second}${after}</div>`;
  const result=cleanArticle(source),doc=parse(result.html);
  assert.deepEqual(result.removedDecorativeImages.map(x=>x.imageIndex),[0,1,3,4]);
  assert.deepEqual([...doc.images].map(img=>img.src),['https://mmbiz.qpic.cn/measurement.png','https://mmbiz.qpic.cn/animation.png']);
  assert.deepEqual([...doc.querySelectorAll('section')].map(s=>[s.textContent,s.style.color,s.style.fontWeight]),[
    ['实验方法','rgb(55, 98, 132)','700'],
    ['Unexpected results','rgb(120, 53, 90)','700'],
  ]);
  assert.equal(doc.body.textContent,parse(source).body.textContent);
  assert.equal(doc.querySelector('figcaption').textContent,'测量示意');
  assert.equal(result.stats.gifs,1);
  assert.equal(findRasterTargets(doc).length,0);
});

test('preserves inline images with content cues or without a matching title frame',()=>{
  const source=inlineFrame();
  const variants=[
    source.replace('rotateY(180deg)','rotate(10deg)'),
    source.replace('width:32px','width:40px'),
    source.replace('font-weight:700','font-weight:400'),
    inlineFrame({width:140}),
    source.replace('<!-- spacer -->','<br>'),
    source.replace('<!-- spacer -->','正文'),
    source.replace('alt="图片"','alt="示意图"'),
    source.replace('alt="图片"','alt="" data-latex="q^2"'),
    source.replace('<section style=','<section aria-label="实验条件" style='),
    source+'<p style="color:gray;font-size:12px">图：实验步骤</p>',
    `<figure>${source}<figcaption>研究过程</figcaption></figure>`,
    `<section style="display:grid">${source}</section>`,
  ];
  for(const html of variants){
    const result=cleanArticle(html);
    assert.equal(result.stats.removedDecorativeImages,0,html);
    assert.equal(result.stats.images,2);
  }
});

test('opening banners do not hide animated title furniture; independent GIFs and scientific overlays stay',()=>{
  for(const [title,color,count] of [['探究新的材料','#ff8100',4],['A new discovery','#354f80',7]]){
    const banner=picture('opening','data-type="gif"');
    const animatedPoster=poster(count,title,color).replaceAll('header','section').replaceAll('.png','.gif').replaceAll('alt="图片"','alt="图片" data-type="gif"');
    const body=`<p>正文实验</p>${picture('experiment','data-type="gif" title="实验过程"')}`;
    const source=banner+animatedPoster+body, result=cleanArticle(source),doc=parse(result.html);
    assert.equal(result.stats.removedDecorativeImages,count);
    assert.equal(result.stats.gifs,2);assert.equal(findRasterTargets(doc).length,0);
    assert.deepEqual([...doc.images].map(i=>i.src),['https://mmbiz.qpic.cn/opening.png','https://mmbiz.qpic.cn/experiment.png']);
    assert.equal(doc.body.textContent,parse(source).body.textContent);
    for(const variant of [animatedPoster.replace('alt="图片"','alt="测量示意"'),animatedPoster.replaceAll('pointer-events:none;',''),'<p>实验结果</p>'+animatedPoster]){
      const retained=cleanArticle(banner+variant+body);
      assert.equal(retained.stats.removedDecorativeImages,0);
      assert.equal(retained.stats.gifs,count+2);
      assert.equal(findRasterTargets(parse(retained.html)).length,1,'ambiguous animated overlays still require explicit handling');
    }
  }
});

test('wide opening banners are removed only alongside a recognized title poster',()=>{
  for(const [width,ratio] of [[650,.24],[900,.18],[480,.3]]){
    const banner=picture('banner-'+width,`data-w="${width}" data-ratio="${ratio}" data-type="gif"`);
    const source=banner+poster(3)+`<p>正文</p>${banner}`;
    const result=cleanArticle(source);
    assert.equal(result.stats.removedDecorativeImages,4);
    assert.equal(result.stats.images,1);assert.equal(result.stats.gifs,1,'same wide image in the body remains animated');
    for(const variant of [banner+'<p>正文</p>',banner.replace('alt="图片"','alt="实验数据"')+poster(3),banner+poster(3).replaceAll('pointer-events:none;',''),banner+'<p style="color:gray;font-size:12px">图：实验过程</p>'+poster(3)]){
      assert.equal(cleanArticle(variant).stats.removedDecorativeImages,0);
    }
  }
});

test('stretch-fit bold title backgrounds become native text across copy, color and padding',()=>{
  for(const [title,color,padding] of [['新的科学问题','#6ab3e0',11],['Another title','#335588',23]]){
    const source=`<section style="display:flex"><section style="display:inline-block;width:auto;padding:${padding}px;background-image:url(https://mmbiz.qpic.cn/${padding}.png);background-position:center;background-size:100% 100%;background-repeat:no-repeat"><p style="color:${color}"><strong>${title}</strong></p></section></section>`;
    const result=cleanArticle(source);
    assert.equal(result.stats.backgrounds,0);assert.equal(result.stats.removedDecorativeBackgrounds,1);
    assert.equal(parse(result.html).body.textContent,title);assert.equal(findRasterTargets(parse(result.html)).length,0);
    assert.ok(parse(result.html).querySelector('strong'));
    for(const variant of [source.replace(color,'#fff'),source.replace('<strong>','<span>').replace('</strong>','</span>'),source.replace(title,title+'<img src="https://mmbiz.qpic.cn/content.png">')]){
      assert.equal(cleanArticle(variant).stats.backgrounds,1,'ambiguous or contrast-dependent background stays');
    }
  }
});

test('empty matching ribbon beside a bold heading is decoration, not an uploaded image',()=>{
  for(const [title,color,size] of [['器材与方法','#e7a240',18],['New findings','#5588cc',24]]){
    const source=`<section style="display:flex"><section style="font-size:${size}px;background-color:${color}"><p><strong>${title}</strong></p></section><section data-lazy-bgimg="https://mmbiz.qpic.cn/ribbon-${size}.png" style="width:${size}px;height:${size*1.4}px;margin-top:-10px;background-color:${color}"><br></section></section>`;
    const result=cleanArticle(source);
    assert.equal(result.stats.backgrounds,0);assert.equal(result.stats.removedSmallDecorations,1);
    assert.equal(parse(result.html).body.textContent,title);assert.equal(findRasterTargets(parse(result.html)).length,0);
    for(const variant of [source.replace('<br>','曲线'),source.replace('<br>','<img src="https://mmbiz.qpic.cn/graph.png">'),source.replace('data-lazy-bgimg=','aria-label="测量图" data-lazy-bgimg='),source.replace('display:flex','display:block'),source.replace('<strong>','<span>').replace('</strong>','</span>')]){
      assert.equal(cleanArticle(variant).stats.backgrounds,1,'meaningful or structurally ambiguous backgrounds remain');
    }
  }
});

test('padded full-width prose panels keep text and scripts native; inline highlights and content images stay',()=>{
  const panel=inside=>`<section style="display:flex"><section style="display:inline-block;width:100%;padding:22px;background:rgba(231,245,251,.55)">${inside}</section></section>`;
  const inside='<p><strong>特征温度 T<sub>a</sub></strong></p><p>正文 T<sub>b</sub> 与 <span style="background:#ffee00">强调文字</span></p>';
  const result=cleanArticle(panel(inside));
  assert.equal(result.stats.removedAnswerPanelBackgrounds,1);
  assert.equal(findRasterTargets(parse(result.html)).length,0);
  assert.equal(parse(result.html).querySelectorAll('sub').length,2);
  assert.equal(parse(result.html).querySelector('span').style.backgroundColor,'rgb(255, 238, 0)');
  assert.equal(cleanArticle(panel(inside+picture('chart'))).stats.removedAnswerPanelBackgrounds,0);
});

test('keeps source-backed formulas in decorated text panels native even with labelled SVG previews',()=>{
  for(const [latex,palette] of [['R=UI','#eff2f7'],['a+b','#efe9db']]){
    const preview='<svg role="img" aria-label="公式预览" viewBox="0 0 10 10"><path d="M0 0 L10 10"/></svg>';
    const panel=content=>`<section style="padding:10px;border:2px solid #446;background-color:${palette}"><p>第一段解释</p><p>第二段 ${content}</p></section>`;
    const result=cleanArticle(panel(`<span data-formula="${latex}">${preview}</span>`));
    const doc=parse(result.html);
    assert.equal(result.stats.removedAnswerPanelBackgrounds,1);
    assert.equal(doc.querySelector('[data-formula]').getAttribute('data-formula'),latex);
    assert.equal(findRasterTargets(doc).length,0);
    for(const graphic of [preview,`<span data-formula="">${preview}</span>`]){
      assert.equal(cleanArticle(panel(graphic)).stats.removedAnswerPanelBackgrounds,0,'unbacked graphics keep their panel');
    }
  }
});

test('faint repeating article textures do not capture entire articles or their images/formulas',()=>{
  const texture=(alpha,size=24)=>`<section style="background-image:linear-gradient(90deg,rgba(20,30,40,${alpha}) 0%,transparent 15%),linear-gradient(0deg,rgba(40,20,30,${alpha}) 0%,transparent 20%);background-size:${size}px ${size}px;background-repeat:repeat"><p>第一段</p><p>第二段 <span data-formula="x^2"></span></p><p>${picture('figure')}</p></section>`;
  const cleaned=cleanArticle(texture(.03));
  assert.equal(cleaned.stats.removedDecorativeBackgrounds,1);
  assert.equal(cleaned.stats.images,1);assert.equal(cleaned.stats.formulas,1);
  assert.equal(findRasterTargets(parse(cleaned.html)).length,0);
  const rule=texture(.03).replaceAll('0%,transparent 15%','3%,transparent 3%').replaceAll('0%,transparent 20%','3%,transparent 3%').replace('background-size:24px 24px;background-repeat:repeat','background-size:24px 24px,auto;background-repeat:no-repeat');
  assert.equal(cleanArticle(rule).stats.removedDecorativeBackgrounds,1,'faint thin paper rules are decorative even without repetition');
  for(const source of [texture(.5),texture(.03,240),texture(.03).replace('background-repeat:repeat','background-repeat:no-repeat')]){
    assert.equal(cleanArticle(source).stats.removedDecorativeBackgrounds,0,'nontexture backgrounds remain');
  }
  // The same paper can be split around a short caption or continuation. A
  // leading decorative quote should not fail the article's contrast test.
  for(const [alpha,size,color,mark] of [[.025,18,'#eeddfa','❝'],[.04,36,'#d7e9f4','“']]){
    const paper=contents=>texture(alpha,size).replace(/<p>第一段[\s\S]*<\/section>$/,contents+'</section>');
    const quote=`<blockquote style="font-size:16px"><span style="display:block;font-size:28px;font-weight:bold;color:${color}">${mark}</span><p>这是一段有实际内容的独立引用文字。</p></blockquote>`;
    const short=paper(`<span><img src="https://mmbiz.qpic.cn/other-chart.png" style="display:block"><span style="color:#888;font-size:13px">测量结果图</span></span>`);
    const long=paper(`<p>前文</p>${quote}<p>后文</p><p><span data-formula="y^2"></span></p>`);
    const continuation=paper('<p>图后解释</p>');
    const result=cleanArticle(short+long+continuation),doc=parse(result.html);
    assert.equal(result.stats.removedDecorativeBackgrounds,3);
    assert.equal(result.stats.removedQuoteOrnaments,1);
    assert.equal(result.stats.images,1);assert.equal(result.stats.formulas,1);
    assert.equal(findRasterTargets(doc).length,0);
    assert.ok(doc.body.textContent.includes('这是一段有实际内容的独立引用文字。'));
    assert.equal(cleanArticle(short).stats.removedDecorativeBackgrounds,0,'unshared short background stays');
    assert.equal(cleanArticle(long+short.replace('<section style=','<section role="img" style=')).stats.removedDecorativeBackgrounds,1,'semantic graphic stays');
    const genuine=quote.replace(mark,mark+'内容');
    assert.equal(cleanArticle(genuine).stats.removedQuoteOrnaments,0);
  }
});

test('simple headered tables become editable labelled fields while complex or semantic grids stay intact',()=>{
  for(const [headers,values,color,latex] of [[['材料','关系式'],['合金','解释'],'#7654ab','a^2'],[['Sample','Value'],['Reference','Units'],'#235c8e','v=at']]){
    const table=`<table><thead><tr>${headers.map(name=>`<th><section>${name}</section></th>`).join('')}</tr></thead><tbody><tr><td><strong style="color:${color}">${values[0]}</strong></td><td><section data-formula="${latex}"><svg viewBox="0 0 10 10"><path d="M1 1 L9 9"/></svg></section><section>${values[1]}</section></td></tr><tr><td>Second row</td><td>Other value</td></tr></tbody></table>`;
    const result=cleanArticle('<p>Before</p>'+table+'<p>After</p>'),doc=parse(result.html);
    assert.equal(result.stats.flattenedTables,1);assert.equal(doc.querySelector('table'),null);
    assert.equal(findRasterTargets(doc).length,0);assert.equal(doc.querySelector('[data-formula]').getAttribute('data-formula'),latex);
    const native=toOpus(result.html,{document:doc});assert.deepEqual(native.blockingIssues,[]);
    const text=native.content.paragraphs.filter(p=>p.text).map(p=>p.text.nodes.map(n=>n.word?.words||n.formula?.latex_content||'').join(''));
    assert.equal(text[0],'Before');assert.equal(text.at(-1),'After');
    assert.ok(text.includes(`${headers[0]}：${values[0]}`));assert.ok(text.includes(`${headers[0]}：Second row`));
    assert.ok(text.some(s=>s.includes(headers[1]+'：')&&s.includes(latex)&&s.includes(values[1])));
    assert.ok(text.includes(`${headers[1]}：Other value`));
    assert.ok(native.content.paragraphs.flatMap(p=>p.text?.nodes||[]).some(n=>n.word?.words===values[0]&&n.word.color===color&&n.word.style.bold));
    assert.equal(native.stats.formulas,1);assert.equal(cleanArticle(result.html).html,result.html);
    for(const variant of [table.replace('<td>Second row','<td colspan="2">Second row'),table.replace('<td>Other value','<td style="background-color:#aabbcc">Other value'),table.replace('Other value','<img src="https://mmbiz.qpic.cn/value.png">'),table.replace('<table>','<table role="img">')]){
      assert.equal(cleanArticle(variant).stats.flattenedTables,0,'not a simple unambiguous table');
    }
  }
});

test('live reservation widgets are promotional, ordinary videos remain blocked with their location',()=>{
  const notice='<mp-common-videosnap data-type="live" data-noticeid="finderlivenotice-new-event"><template>预约按钮</template></mp-common-videosnap>';
  const result=cleanArticle('<p>正文</p>'+notice+'<p>后文</p>');
  assert.equal(result.stats.removedLiveNotices,1);assert.deepEqual(result.blockingIssues,[]);
  assert.equal(parse(result.html).body.textContent,'正文后文');
  for(const video of ['<mp-common-videosnap data-type="video"></mp-common-videosnap>','<mp-common-videosnap data-type="live"></mp-common-videosnap>']){
    assert.equal(cleanArticle(video).stats.removedLiveNotices,0);
    assert.ok(cleanArticle(video).blockingIssues.length);
  }
});
