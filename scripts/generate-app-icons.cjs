const sharp = require('sharp');
const fs = require('fs');
const svg = fs.readFileSync('public/logo-mark.svg','utf8');
(async()=>{
 for(const size of [192,512]) {
  await sharp(Buffer.from(svg)).resize(size,size).png().toFile(`public/app-icon-${size}.png`);
  const inner=await sharp(Buffer.from(svg)).resize(Math.round(size*.72)).png().toBuffer();
  const dim=Math.round(size*.72), pad=Math.floor((size-dim)/2);
  await sharp({create:{width:size,height:size,channels:4,background:'#111111'}}).composite([{input:inner,left:pad,top:pad}]).png().toFile(`public/app-maskable-${size}.png`);
 }
})().catch(e=>{console.error(e);process.exit(1)});
