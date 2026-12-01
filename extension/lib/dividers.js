/** Conservative recognition of transparent, repeating ornamental borders. */

function connectedRegions(width,height,mask,rgba,diagonal) {
  const labels=new Uint32Array(mask.length),queue=new Uint32Array(mask.length),regions=[];
  for(let start=0;start<mask.length;start++){
    if(!mask[start]||labels[start])continue;
    if(regions.length>=64)return null;
    const id=regions.length+1;
    let size=1,minX=width,maxX=0,minY=height,maxY=0,red=0,green=0,blue=0;
    queue[0]=start;labels[start]=id;
    for(let cursor=0;cursor<size;cursor++){
      const index=queue[cursor],x=index%width,y=Math.floor(index/width);
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      if(rgba){red+=rgba[index*4];green+=rgba[index*4+1];blue+=rgba[index*4+2];}
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        if((!dx&&!dy)||(!diagonal&&dx&&dy)||x+dx<0||x+dx>=width||y+dy<0||y+dy>=height)continue;
        const neighbor=(y+dy)*width+x+dx;
        if(mask[neighbor]&&!labels[neighbor]){labels[neighbor]=id;queue[size++]=neighbor;}
      }
    }
    regions.push({id,size,minX,maxX,minY,maxY,width:maxX-minX+1,height:maxY-minY+1,color:[red/size,green/size,blue/size]});
  }
  return {labels,regions};
}

function colorDistance(a,b) {
  return Math.hypot(...a.map((value,index)=>value-b[index]));
}

function repeatsAcrossWidth(regions,height,compareColor=false) {
  return regions.some((first,index)=>regions.slice(index+1).some(second=>
    Math.abs(first.minX-second.minX)>=height&&
    Math.min(first.width,second.width)*2>=Math.max(first.width,second.width)&&
    Math.min(first.height,second.height)*2>=Math.max(first.height,second.height)&&
    (!compareColor||colorDistance(first.color,second.color)<50)));
}

export function isDecorativeDividerPixels(width,height,rgba) {
  if(width<256||height<12||width/height<10||width*height>1_000_000||rgba.length!==width*height*4)return false;
  const mask=new Uint8Array(width*height);
  let ink=0;
  for(let i=0;i<mask.length;i++)if(rgba[i*4+3]>24){mask[i]=1;ink++;}
  // Restrict automatic removal to sparse transparent ornaments. Opaque
  // banners, gradients, color scales and dense data figures remain intact.
  if(ink/mask.length<.015||ink/mask.length>.18)return false;
  const foreground=connectedRegions(width,height,mask,rgba,true);
  if(!foreground)return false;
  const line=foreground.regions.find(region=>region.minX<=width*.02&&region.maxX>=width*.98&&
    region.size>=ink*.5&&region.height<=height*.85&&region.size/(region.width*region.height)<=.35);
  if(!line)return false;
  // A sparse edge-to-edge curve alone could just be a scientific sparkline.
  // Require repeating closed loops and repeated, compact, contrasting accents.
  const accents=foreground.regions.filter(region=>region.id!==line.id&&region.width<=height&&region.height<=height&&
    region.size>=Math.max(4,height*height*.005)&&region.size/(region.width*region.height)>=.5&&colorDistance(region.color,line.color)>50);
  if(!repeatsAcrossWidth(accents,height,true))return false;
  const gaps=mask.map((_,index)=>foreground.labels[index]===line.id?0:1);
  const background=connectedRegions(width,height,gaps,null,false);
  if(!background)return false;
  const loops=background.regions.filter(region=>region.minX>0&&region.minY>0&&region.maxX<width-1&&region.maxY<height-1&&
    region.height<=height*.7&&region.width<=height*1.5&&region.size>=height*height*.015);
  return repeatsAcrossWidth(loops,height);
}

export async function readDividerPixels(source,owner=globalThis.document) {
  const bitmap=await createImageBitmap(source.blob);
  try{
    if(bitmap.width!==source.width||bitmap.height!==source.height)return null;
    const canvas=owner.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
    const context=canvas.getContext('2d');if(!context)return null;
    context.drawImage(bitmap,0,0);
    return context.getImageData(0,0,canvas.width,canvas.height).data;
  }finally{bitmap.close();}
}

export async function isDecorativeDivider(source,readPixels=readDividerPixels) {
  if(!['image/png','image/webp'].includes(source.mime)||source.animated||source.frames!==1||
    source.width<256||source.height<12||source.width/source.height<10||source.width*source.height>1_000_000)return false;
  try{
    const pixels=await readPixels(source);
    return pixels?isDecorativeDividerPixels(source.width,source.height,pixels):false;
  }catch{
    // If the image cannot be decoded for analysis, retain it and let the
    // ordinary upload path report any actual image error.
    return false;
  }
}
