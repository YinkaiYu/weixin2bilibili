import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { parseArticle } from '../extension/lib/article.js';
import { findRasterTargets } from '../extension/lib/raster.js';
import {wechatEmote} from '../extension/lib/emotes.js';
import { toOpus } from '../extension/lib/opus.js';

const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '测试文章');
const document = new JSDOM('').window.document;
const cases = [
  { name: '一团抓不住的火会有质量吗？可以放到电子秤上称吗？_ No.540.html', tail: '投票', raster: 0, images: 8, formulas: 20, captions: 0 },
  { name: '美瞳爱好者集合，新眼珠享新人生.html', raster: 0, images: 21, formulas: 0, captions: 4 },
  { name: '细思极恐！为什么我们在三维空间里永远走不出镜像？.html', raster: 0, images: 3, formulas: 82, captions: 0 },
  { name: '今年诺奖奖金又上涨了一百万？！发了125年，诺贝尔的钱为什么越花越多？.html', raster: 0, images: 13, formulas: 0, captions: 7 },
  { name: '遍地开花的拼豆店，卖的竟是“诺奖物理”？（内附物理所拼豆图纸）.html', raster: 0, images: 26, formulas: 18, captions: 12 },
  { name: '不抽血不拍片，闻一闻就能接收身体警报？？？.html', tail: 'fu福li利shi时jian间', raster: 0, images: 3, formulas: 0, captions: 1 },
  { name: '为什么只睡20分钟，下午就能精神满满？_ No. 537.html', tail: '投票', ordinaryUrls: 5, raster: 3, images: 10, formulas: 19, captions: 3 },
  { name: '为什么你的车行驶再快，也甩不掉车里那只蚊子？_ No. 539.html', tail: '投票', raster: 0, images: 7, formulas: 21, captions: 5 },
  { name: '你知道你的手机有多清晰吗？居然用一束光就能测量手机的清晰度？ _ 正经玩.html', tail: '上期回顾', raster: 0, images: 15, emotes: ['[doge]'], formulas: 11, captions: 4 },
  { name: '摸了半天找不到头，胶带却记得你撕到哪儿？.html', raster: 0, images: 12, formulas: 4, captions: 9 },
  { name: '要宣布翻篇了？那我磁化损失呢，厉娜.html', raster: 0, images: 21, formulas: 0, captions: 19 },
];
const compact=text=>text.replace(/[\s\u200B-\u200D\uFEFF]/g,'');
// Independently reviewed content figures; all other pre-tail assets are title furniture.
const contentFigureIndices=[14,16,19,23,26,27,30,31,32,35,37,40,43,44,46,49,50,53,57,60,63];
function assertText(actual,expected,message){
  let index=0;while(index<actual.length&&index<expected.length&&actual[index]===expected[index])index++;
  assert.ok(actual===expected,`${message}; first difference ${index}, lengths ${actual.length}/${expected.length}; actual ${JSON.stringify(actual.slice(Math.max(0,index-20),index+60))}; expected ${JSON.stringify(expected.slice(Math.max(0,index-20),index+60))}`);
}
const formulaSources=body=>[...(body.matches?.('[data-formula],[data-latex]')?[body]:[]),...body.querySelectorAll('[data-formula],[data-latex]')].filter(node=>!node.parentElement.closest('[data-formula],[data-latex]')).map(node=>node.getAttribute('data-formula')||node.getAttribute('data-latex'));
const scriptSources=body=>[...body.querySelectorAll('sup,sub')].filter(node=>compact(node.textContent)||node.querySelector('img,svg,math,[data-formula],[data-latex]')).map(node=>({tag:node.localName,text:node.textContent}));
const latexKey=latex=>compact(latex).replace(/^\[|\]$/g,'');

const newerScienceSample=path.join(directory,'这东西怎么还搞区别对待？偏偏只对你闪闪发亮！ _ 正经玩.html');
test('latest saved science article restores its standalone credit as the last native paragraph', {skip:!fs.existsSync(newerScienceSample)},()=>{
  const parser=new document.defaultView.DOMParser();
  const source=fs.readFileSync(newerScienceSample,'utf8');
  const raw=parser.parseFromString(source,'text/html');
  const credit=[...raw.querySelectorAll('#js_content p')].find(p=>p.textContent.trim()==='编辑：晨曙＆Spin');
  assert.ok(credit,'source contains article editor credit');
  const parsed=parser.parseFromString(parseArticle(source,{document}).html,'text/html');
  assert.doesNotMatch(parsed.body.textContent,/上期回顾|往期回顾|近期热门文章Top10/);
  assert.equal(parsed.body.lastElementChild.textContent,credit.textContent);
  const native=toOpus(parsed.body.lastElementChild.outerHTML,{document});
  assert.deepEqual(native.blockingIssues,[]);
  assert.equal(native.content.paragraphs[0].text.nodes[0].word.words,credit.textContent);
});

function sourceBaseline(html,sample){
  const raw=new document.defaultView.DOMParser().parseFromString(html,'text/html'),body=raw.querySelector('#js_content');
  const tail=sample.tail||'近期热门文章Top10';
  const marker=[...body.querySelectorAll('*')].find(node=>compact(node.textContent)===tail);
  assert.ok(marker,`independently reviewed tail: ${tail}`);
  const range=raw.createRange();range.selectNodeContents(body);range.setEndBefore(marker);
  const retained=raw.createElement('main');retained.append(range.cloneContents());
  if(sample.tail==='上期回顾'){
    const credit=[...body.querySelectorAll('p')].find(p=>compact(p.textContent)===(sample.credit||'编辑：晨曙＆Spin'));
    assert.ok(credit,'independently reviewed standalone source credit');
    retained.append(credit.cloneNode(true));
  }
  for(const node of [...retained.querySelectorAll('*')])if(node.hidden||node.style.display==='none'||compact(node.textContent)==='左右滑动查看更多')node.remove();
  for(const paragraph of retained.querySelectorAll('p'))if(compact(paragraph.textContent).startsWith('认真阅读下面的文章'))paragraph.remove();
  // The five unlinked DOI URLs are excluded by the user's ordinary-link rule;
  // their surrounding author/title/reference text is still in the baseline.
  if(sample.ordinaryUrls){
    const walker=raw.createTreeWalker(retained,4),urls=[];
    while(walker.nextNode())walker.currentNode.textContent=walker.currentNode.textContent.replace(/https?:\/\/[^\s]+/g,url=>{urls.push(url);return '';});
    assert.equal(urls.length,sample.ordinaryUrls);
  }
  if(sample.name.includes('厉娜')) for(const [index,image] of [...retained.querySelectorAll('img')].entries()) if(!contentFigureIndices.includes(index))image.remove();
  // Reviewed header assets 0–12: opening promotion, paper, clip, waves, leaves and flowers.
  if(sample.name.includes('美瞳')) for(const [index,image] of [...retained.querySelectorAll('img')].entries()) if(index<=12)image.remove();
  const withoutFormulaPreviews=retained.cloneNode(true);
  for(const preview of withoutFormulaPreviews.querySelectorAll('[data-formula],[data-latex]'))preview.remove();
  return {body:retained,text:compact(retained.textContent),textWithoutFormulaPreviews:compact(withoutFormulaPreviews.textContent),images:[...retained.querySelectorAll('img')].map(image=>image.getAttribute('data-src')||image.getAttribute('src')||'').filter(Boolean),formulas:formulaSources(retained),scripts:scriptSources(retained)};
}

function scriptText(latex){
  // In these fixtures a native script formula contains ordinary source text
  // plus its script. Explicit authored LaTeX is checked separately by identity.
  return latex.replace(/\\color\{[^{}]*\}/g,'').replace(/\\(?:text|mathrm|mathbf|boldsymbol|mathit|mathsf|mathtt)\b/g,'').replace(/[{}_^]/g,'').replace(/\\([%&#$])/g,'$1');
}

const starSample='耗资100亿美元的韦伯望远镜，同款绝美星芒竟然用几根废铜丝就能复刻？ _ 正经玩.html';
test('nested editor credit in saved science article reaches the final editable paragraph',{skip:!fs.existsSync(path.join(directory,starSample))},()=>{
  const source=fs.readFileSync(path.join(directory,starSample),'utf8');
  const baseline=sourceBaseline(source,{name:starSample,tail:'上期回顾',credit:'编辑：LogicMoriaty&Wonder'});
  const parsed=parseArticle(source,{document});
  const doc=new document.defaultView.DOMParser().parseFromString(parsed.html,'text/html');
  assertText(compact(doc.body.textContent),baseline.text,'all pre-recap text plus the reviewed credit remains');
  assert.deepEqual([...doc.images].map(img=>img.src),baseline.images);
  assert.deepEqual(formulaSources(doc.body),baseline.formulas);
  assert.equal(findRasterTargets(doc).length,0);
  const images=new Map();
  for(const [index,img] of [...doc.images].entries()){
    img.src='https://i0.hdslb.com/bfs/mock/'+index+'.png';images.set(img.src,{width:680,height:320,size:80});
  }
  const native=toOpus(doc.body.innerHTML,{document,images});
  assert.deepEqual(native.blockingIssues,[]);
  assert.equal(native.content.paragraphs.at(-1).text.nodes.map(node=>node.word?.words||'').join('').trim(),'编辑：LogicMoriaty & Wonder');
});

const codeSample=path.join(directory,'AI给出了黎曼猜想的证明，人类凭什么相信它？.html');
test('saved formal mathematics article keeps its code and figures native',{skip:!fs.existsSync(codeSample)},()=>{
  const source=fs.readFileSync(codeSample,'utf8');
  const parser=new document.defaultView.DOMParser();
  const raw=parser.parseFromString(source,'text/html');
  const code=raw.querySelector('#js_content pre code').cloneNode(true);
  for(const br of code.querySelectorAll('br'))br.replaceWith(raw.createTextNode('\n'));
  const parsed=parseArticle(source,{document});
  const doc=parser.parseFromString(parsed.html,'text/html');
  assert.equal(parsed.stats.removedSmallDecorations,6);
  assert.equal(parsed.stats.gifs,1);
  assert.equal(parsed.stats.formulas,5);
  assert.deepEqual(parsed.blockingIssues,[]);
  assert.equal(findRasterTargets(doc).length,0);
  const images=new Map();
  for(const [index,img] of [...doc.images].entries()){
    img.src='https://i0.hdslb.com/bfs/mock/'+index+'.png';
    images.set(img.src,{width:600,height:500,size:80});
  }
  const native=toOpus(doc.body.innerHTML,{document,images});
  assert.deepEqual(native.blockingIssues,[]);
  assert.equal(native.stats.images,20);
  // The trailing blank editor line is removed by ordinary empty-line cleanup.
  assert.deepEqual(native.content.paragraphs.filter(p=>p.code).map(p=>p.code.content),[code.textContent.replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\n$/,'')]);
});

// Structural integration only: local HTML -> actual raster target selection ->
// mocked completed raster blocks/uploads -> actual native converter. No network,
// page script execution, canvas output, or real Bilibili writes take place here.
for (const sample of cases) {
  const filename = path.join(directory, sample.name);
  test(`native structural integration with mock raster/upload: ${sample.name}`, { skip: !fs.existsSync(filename) && '用户本地样稿未附带。' }, () => {
    const raw=fs.readFileSync(filename,'utf8'),baseline=sourceBaseline(raw,sample);
    const source = parseArticle(raw, { document });
    const doc = new document.defaultView.DOMParser().parseFromString(source.html, 'text/html');
    assert.deepEqual([...doc.images].map(image=>image.getAttribute('src')),baseline.images,'all source image identities and occurrences survive cleanup');
    assertText(compact(doc.body.textContent),baseline.text,'cleanup is compared with the original DOM, not with its own output');
    assert.deepEqual(formulaSources(doc.body),baseline.formulas);
    assert.deepEqual(scriptSources(doc.body),baseline.scripts);
    const expectedEmoteSources=sample.emotes?baseline.images.filter(url=>url.endsWith('#imgIndex=23')):[];
    assert.equal(expectedEmoteSources.length,sample.emotes?.length||0);
    const targets = findRasterTargets(doc);
    assert.equal(targets.length, sample.raster);
    if (sample.name.includes('胶带')) {
      const card = [...doc.querySelectorAll('section')].find(el => el.textContent.replace(/\s+/g, '') === 'ΔF=Fpeak−Fbaseline');
      assert.ok(card, '公式文字所在段落必须保留');
      assert.equal(card.style.backgroundColor, '', '符合结构与对比度条件的公式卡片底色可省');
      assert.equal(card.style.borderTopWidth, '', '公式卡片装饰边框可省');
      assert.equal(card.style.color, 'rgb(130, 66, 46)', '公式文字颜色不能丢');
      assert.deepEqual([...card.querySelectorAll('sub')].map(el => el.textContent), ['peak','baseline']);
      assert.equal([...doc.querySelectorAll('sub')].filter(el => !card.contains(el)).length, 2, '正文两个下标保留原生');
    }
    if (sample.name.includes('厉娜')) {
      const retained = [...doc.images].map(img => Number(new URL(img.src).hash.match(/imgIndex=(\d+)/)?.[1]));
      assert.deepEqual(retained,contentFigureIndices,'all independently reviewed content figures remain');
      for (const title of ['都重新见面了怎么还没和好？','从《后会友期》看物理','外场变了，过去还算数']) assert.ok(doc.body.textContent.includes(title), '海报文字保留');
      assert.ok(doc.body.textContent.includes('τ ≈ τ₀ · exp(ΔE / kBT)'), 'Unicode 正文公式不因装饰清理被删');
    }
    const captures=[];
    for (const [index, target] of targets.entries()) {
      // The real renderer checks decoded frames; this assertion also protects the
      // one known animation in the user's sample from being selected for flattening.
      assert.equal(target.querySelectorAll('img[data-type="gif"],img[src*="wx_fmt=gif"]').length, 0);
      const capture={url:`https://i0.hdslb.com/bfs/mock/raster-${index}.png`,text:target.textContent,images:[...(target.tagName==='IMG'?[target]:[]),...target.querySelectorAll('img')].map(image=>image.getAttribute('src')),formulas:formulaSources(target),scripts:scriptSources(target)};
      captures.push(capture);
      const p = doc.createElement('p');
      const img = doc.createElement('img');
      img.src = capture.url;
      img.setAttribute('data-sync-rasterized', 'mock-only');
      img.setAttribute('data-mock-original-text', target.textContent);
      p.append(img);
      target.replaceWith(p);
    }
    assert.equal(doc.querySelectorAll('[data-sync-background-url]').length, 0);
    const imageMap = new Map();
    const uploaded=new Map();
    for (const [index, img] of [...doc.images].filter(image=>!wechatEmote(image)).entries()) {
      const animated = img.getAttribute('data-type') === 'gif' || img.src.includes('wx_fmt=gif');
      const url = `https://i0.hdslb.com/bfs/mock/image-${index}.${animated ? 'gif' : 'png'}`;
      const capture=captures.find(item=>item.url===img.src);
      uploaded.set(url,capture||{images:[img.getAttribute('src')],text:'',formulas:[],scripts:[]});
      img.src = url;
      imageMap.set(url, { width: 680, height: 320, size: 80, animated, frames: animated ? 2 : 1 });
    }
    const result = toOpus(doc.body.innerHTML, { document, images: imageMap });
    assert.deepEqual(result.blockingIssues, []);
    assert.equal(result.stats.images,baseline.images.length-expectedEmoteSources.length-captures.reduce((sum,item)=>sum+item.images.length,0)+targets.length);
    assert.equal(result.stats.images, sample.images);
    assert.equal(result.stats.formulas, sample.formulas);
    assert.deepEqual(result.content.paragraphs.flatMap(p=>p.text?.nodes||[]).filter(n=>n.node_type===2).map(n=>n.emote.raw_text),sample.emotes||[]);
    const pictures = result.content.paragraphs.flatMap(p => p.pic?.pics || []);
    assert.deepEqual(pictures.flatMap(picture=>{assert.ok(uploaded.has(picture.url));return uploaded.get(picture.url).images;}),baseline.images.filter(url=>!expectedEmoteSources.includes(url)),'expanding each mock raster recovers the original image order and identities');
    assert.equal(pictures.filter(p => p.comment).length, sample.captions);
    const withoutCaptions = new document.defaultView.DOMParser().parseFromString(doc.body.innerHTML, 'text/html');
    const captionScripts = [];
    for (const [index, picture] of pictures.entries()) {
      if (!picture.comment) continue;
      const caption = [...withoutCaptions.images].filter(image=>!wechatEmote(image))[index].closest('figure')?.querySelector('figcaption');
      assert.ok(caption, '每条原生图片注释必须来自同一张源图片的 figcaption');
      assert.equal(picture.comment, caption.textContent.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim());
      assert.ok(picture.comment.length <= 100, '图注不能超过原生编辑器限制');
      for (const script of scriptSources(caption)) {
        assert.equal(script.tag, 'sup');
        assert.match(script.text, /^\[\d/);
        assert.ok(picture.comment.includes(script.text), 'reference stays in the image comment');
        captionScripts.push(script);
      }
      caption.remove();
    }
    // Native captions have one representation, not a duplicate text paragraph.
    // Removing exactly those source captions must leave identical body nodes,
    // including formulas, colors and emphasis outside the consumed captions.
    const bare = toOpus(withoutCaptions.body.innerHTML, { document, images: imageMap });
    assert.deepEqual(result.content.paragraphs.filter(p => p.text), bare.content.paragraphs.filter(p => p.text));
    const formulaNodes = result.content.paragraphs.flatMap(p => p.text?.nodes || []).filter(n => n.node_type === 5);
    const remainingFormulas=[...baseline.formulas];
    for(const latex of captures.flatMap(capture=>capture.formulas)){
      const index=remainingFormulas.indexOf(latex);assert.ok(index>=0,'a raster formula must have an original source occurrence');remainingFormulas.splice(index,1);
    }
    const explicitFormulaNodes=new Set();
    for(const latex of [...remainingFormulas].sort((a,b)=>b.length-a.length)){
      const node=formulaNodes.find(node=>!explicitFormulaNodes.has(node)&&latexKey(node.formula.latex_content).includes(latexKey(latex)));
      assert.ok(node,`原生公式的每次出现必须保留：${latex}`);explicitFormulaNodes.add(node);
    }
    const nonFormulaScripts=[...captionScripts,...captures.flatMap(capture=>capture.scripts)];
    assert.equal(formulaNodes.length,remainingFormulas.length+baseline.scripts.length-nonFormulaScripts.length,'every script remains native, inside a mock raster or as an image-comment reference');
    for(const [tag,stat] of [['sup','superscripts'],['sub','subscripts']])assert.equal(result.stats[stat],baseline.scripts.filter(script=>script.tag===tag).length-nonFormulaScripts.filter(script=>script.tag===tag).length,`source ${tag} occurrences remain native outside raster and image-comment references`);
    assert.ok(formulaNodes.every(n => !n.formula.latex_content.includes('\\color{rgba(')));
    const nativeWords=result.content.paragraphs.flatMap(p=>p.text?.nodes||[]).filter(n=>n.node_type===1).map(n=>n.word);
    const nativeText=nativeWords.map(word=>word.words).join('');
    const representedText=result.content.paragraphs.map(paragraph=>paragraph.pic?.pics.map(picture=>uploaded.get(picture.url).text+(picture.comment||'')).join('')||(paragraph.text?.nodes||[]).map(node=>node.word?.words||node.link?.show_text||(node.formula?(explicitFormulaNodes.has(node)?'':scriptText(node.formula.latex_content)):'')).join('')).join('');
    assertText(compact(representedText),baseline.textWithoutFormulaPreviews,'native words, captions, script text and recorded raster text jointly preserve the independent source text; authored LaTeX is checked separately');
    if (sample.name.includes('正经玩')) {
      const last=result.content.paragraphs.at(-1);
      assert.equal(last.text.nodes[0].word.words,'编辑：晨曙＆Spin');
      assert.equal(last.format.align,2);
      assert.equal(last.text.nodes[0].word.color,'#888888');
      assert.equal(last.text.nodes[0].word.style.bold,true);
      assert.equal(pictures.filter(p => p.url.endsWith('.gif')).length, 1);
      assert.ok(result.content.paragraphs.some(p=>p.text?.nodes.some(n=>n.word?.words==='实验器材')),'title remains native text');
      assert.deepEqual(pictures.map((p, index) => p.comment ? index : -1).filter(index => index >= 0), [0, 3, 12, 13]);
      assert.deepEqual(pictures.filter(p => p.comment).map(p => p.comment), ['↑试图用肉眼看清手机屏幕像素的小编', '书籍是人类进步的阶梯（物理意义）', '半导体晶圆', '真实的X射线衍射点阵']);
    }
    if (sample.name.includes('No. 537')) {
      // Q3's block equation and following explanation are separate captures;
      // its surrounding answer text and image must not be swallowed with them.
      assert.deepEqual(captures.flatMap(capture=>capture.images),[],'all seven original images stay outside local formula rendering');
      assert.deepEqual(captures.flatMap(capture=>capture.formulas),baseline.formulas,'all seven original formula sources remain in order, including the capture root itself');
      const standaloneEquation=captures.find(capture=>capture.formulas.length===1&&capture.formulas[0]===baseline.formulas[1]);
      assert.ok(standaloneEquation);assert.equal(standaloneEquation.text,'');
      assert.ok(captures.some(capture=>capture.formulas.length===5&&capture.text.startsWith('其中')),'the explanation is captured separately from its standalone equation');
      assert.ok(captures.every(capture=>capture.scripts.length===0),'citation superscripts do not trigger rasterization');
      assert.equal(pictures.filter(picture=>uploaded.get(picture.url).images.length===1).length,baseline.images.length);
      const sourceCaptions=[...doc.querySelectorAll('figcaption')];
      assert.equal(sourceCaptions.length,3);
      assert.ok(sourceCaptions.every(caption=>caption.style.backgroundColor==='rgb(239, 239, 246)'),'the source captions inherit the image-card background');
      assert.deepEqual(pictures.flatMap((picture,index)=>picture.comment?[index]:[]),[2,3,9]);
      for(let q=1;q<=12;q++) assert.match(nativeText,new RegExp(`Q\\s*${q}(?!\\d)`),`Q${q}必须保留为原生文字`);
      const textOf=paragraph=>(paragraph.text?.nodes||[]).map(node=>node.word?.words||'').join('').trim();
      const navigationIndex=result.content.paragraphs.findIndex(p=>textOf(p)==='问答导航');
      assert.ok(navigationIndex>=0);
      const navigation=result.content.paragraphs.slice(navigationIndex,navigationIndex+13);
      assert.equal(navigation.length,13);
      assert.ok(navigation.every(p=>p.para_type===1),'目录应保留13行普通可编辑文字，不能变成代码块');
      for(let q=1;q<=12;q++)assert.match(textOf(navigation[q]),new RegExp(`^Q${q}\\s+\\S`));
      assert.equal(result.content.paragraphs.filter(p=>p.code).length,0);
      assert.ok(!nativeText.includes('火箭发射时'),'投票后的上期文章尾部不能导入');
      assert.ok(!nativeText.includes('上期也精彩'));
    }
    if (sample.name.includes('No. 539')) {
      assert.deepEqual(pictures.map(picture=>picture.comment||''),[
        '', '', '图1 平行光穿过水滴', '图2 不同颜色的彩虹角度', '图3：彩虹形成原因', '图4 移动视角', '凝结尾迹的形成与扩散[1]',
      ]);
      assert.deepEqual(captionScripts,[{tag:'sup',text:'[1]'}]);
    }
    if (sample.name.includes('美瞳')) {
      assert.deepEqual(pictures.flatMap((picture,index)=>picture.comment?[[index,picture.comment]]:[]),[
        [7,'HEMA水凝胶材料'], [13,'用于隐形眼镜制造的模具'], [14,'用于隐形眼镜脱模的模具'], [19,'加工流程示意图'],
      ]);
    }
    if (sample.name.includes('不抽血')) {
      assert.ok(!nativeText.includes('福利时间'),'福利活动尾部不能导入');
      const originalUrl='https://knowablemagazine.org/content/article/health-disease/2026/disease-sniffing-tests-get-closer-to-reality';
      assert.deepEqual(result.requestedSourceLinks,[originalUrl]);
      const fallback=toOpus(doc.body.innerHTML,{document,images:imageMap,sourceLinkValidation:{rejected:[originalUrl]}});
      assert.deepEqual(fallback.blockingIssues,[]);assert.deepEqual(fallback.sourceLinks,[]);
      const fallbackText=fallback.content.paragraphs.flatMap(p=>p.text?.nodes||[]).map(node=>node.word?.words||node.link?.show_text||'').join('');
      assert.ok(fallbackText.includes('Sniffing out the link between odor and disease'));
      assert.equal(fallbackText.split(originalUrl).length-1,1,'B站拒绝的真实出处仍保留完整可复制URL且不重复');
      assert.deepEqual(fallback.content.paragraphs.flatMap(p=>p.pic?.pics||[]),pictures,'链接回退不能改变任何正文图和图注');
    }
    if (sample.name.includes('厉娜')) {
      assert.equal(captures.length,0,'title furniture must not require a raster');
      assert.equal(pictures.length,21,'all content images remain independent');
      for (const title of ['还买鸭舌呢，外场早变了','“画地为牢”，这个牢为什么出不去','弹幕都在劝，怎么又说回去了','油烟扇走了，旧事还在后台','所以，下一次开口能做什么']) {
        const word=nativeWords.find(word=>word.words===title);
        assert.ok(word, '标题内容保留可编辑文字');
        assert.equal(word.color,'#ae430e');assert.equal(word.style.bold,true);assert.equal(word.bg_style,undefined,'不得再用半高底纹承载白字');
      }
      assert.ok(result.notices.some(item=>item.severity==='info'&&item.message.includes('背景色加粗文字')));
    }
  });
}
