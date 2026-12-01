// Tiny Robot Coffee Buddy — original, deterministic illustration.
// Run with node main.ts. No dependencies beyond the Node standard library.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');

const W = 1024, H = 1024, S = 2, RW = W * S, RH = H * S;
const pixels = new Uint8Array(RW * RH * 3);
const ink = '#344e4b';
function rgb(hex) { return hex.match(/[a-f\d]{2}/gi).map(v => parseInt(v, 16)); }
function mix(a, b, t) { return a.map((v, i) => v + (b[i] - v) * t); }
function gradient(top, bottom, y0, y1) {
  const a = rgb(top), b = rgb(bottom);
  return (x, y) => mix(a, b, Math.max(0, Math.min(1, (y - y0) / (y1 - y0))));
}
function blend(x, y, color, alpha = 1) {
  if (x < 0 || y < 0 || x >= RW || y >= RH) return;
  const i = (y * RW + x) * 3;
  pixels[i] = Math.round(pixels[i] * (1-alpha) + color[0] * alpha);
  pixels[i+1] = Math.round(pixels[i+1] * (1-alpha) + color[1] * alpha);
  pixels[i+2] = Math.round(pixels[i+2] * (1-alpha) + color[2] * alpha);
}
function softSpot(cx,cy,r,color,opacity) {
  const col=rgb(color);
  for(let py=Math.max(0,Math.floor((cy-r)*S));py<Math.min(RH,Math.ceil((cy+r)*S));py++) {
    for(let px=Math.max(0,Math.floor((cx-r)*S));px<Math.min(RW,Math.ceil((cx+r)*S));px++) {
      const d=Math.hypot((px+.5)/S-cx,(py+.5)/S-cy)/r;
      const t=Math.max(0,Math.min(1,(1-d)*7));
      if(t>0)blend(px,py,col,opacity*t*t*(3-2*t));
    }
  }
}
let rotation = 0, pivot = [512, 430];
function transform(x, y) {
  const c = Math.cos(rotation), s = Math.sin(rotation);
  return [pivot[0] + (x-pivot[0])*c - (y-pivot[1])*s,
    pivot[1] + (x-pivot[0])*s + (y-pivot[1])*c];
}
function polygon(points, fill, alpha = 1) {
  const pts = points.map(p => transform(...p));
  const color = typeof fill === 'string' ? rgb(fill) : fill;
  const minY = Math.max(0, Math.floor(Math.min(...pts.map(p=>p[1]))*S));
  const maxY = Math.min(RH-1, Math.ceil(Math.max(...pts.map(p=>p[1]))*S));
  for (let py = minY; py <= maxY; py++) {
    const y = (py+.5)/S, hits = [];
    for (let j=0, k=pts.length-1; j<pts.length; k=j++) {
      const a=pts[k], b=pts[j];
      if ((a[1]>y)!==(b[1]>y)) hits.push(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]));
    }
    hits.sort((a,b)=>a-b);
    for (let j=0; j+1<hits.length; j+=2) {
      const x0=Math.max(0,Math.ceil(hits[j]*S-.5));
      const x1=Math.min(RW-1,Math.floor(hits[j+1]*S-.5));
      for(let px=x0;px<=x1;px++) blend(px,py,typeof color==='function'?color((px+.5)/S,y):color,alpha);
    }
  }
}
function ellipse(cx,cy,rx,ry,fill,alpha=1) {
  const center=transform(cx,cy), c=Math.cos(rotation), s=Math.sin(rotation);
  const ex=Math.abs(rx*c)+Math.abs(ry*s), ey=Math.abs(rx*s)+Math.abs(ry*c);
  const color=typeof fill==='string'?rgb(fill):fill;
  for(let py=Math.max(0,Math.floor((center[1]-ey)*S));py<Math.min(RH,Math.ceil((center[1]+ey)*S));py++) {
    for(let px=Math.max(0,Math.floor((center[0]-ex)*S));px<Math.min(RW,Math.ceil((center[0]+ex)*S));px++) {
      const dx=(px+.5)/S-center[0],dy=(py+.5)/S-center[1];
      const u=dx*c+dy*s,v=-dx*s+dy*c;
      if(u*u/(rx*rx)+v*v/(ry*ry)<=1) blend(px,py,typeof color==='function'?color((px+.5)/S,(py+.5)/S):color,alpha);
    }
  }
}
function stroke(points, color, width, alpha=1) {
  const fill=rgb(color), r=width/2;
  const pts=points.map(p=>transform(...p));
  // A single coverage decision per pixel avoids overlaps on translucent strokes.
  const minX=Math.max(0,Math.floor((Math.min(...pts.map(p=>p[0]))-r)*S));
  const maxX=Math.min(RW-1,Math.ceil((Math.max(...pts.map(p=>p[0]))+r)*S));
  const minY=Math.max(0,Math.floor((Math.min(...pts.map(p=>p[1]))-r)*S));
  const maxY=Math.min(RH-1,Math.ceil((Math.max(...pts.map(p=>p[1]))+r)*S));
  // Rasterize each short segment locally, then blend its union once.
  // This preserves translucent joins without searching every segment per pixel.
  const span=maxX-minX+1,coverage=new Uint8Array(span*(maxY-minY+1));
  for(let i=1;i<pts.length;i++) {
    const [ax,ay]=pts[i-1],[bx,by]=pts[i],dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy;
    const x0=Math.max(minX,Math.floor((Math.min(ax,bx)-r)*S));
    const x1=Math.min(maxX,Math.ceil((Math.max(ax,bx)+r)*S));
    const y0=Math.max(minY,Math.floor((Math.min(ay,by)-r)*S));
    const y1=Math.min(maxY,Math.ceil((Math.max(ay,by)+r)*S));
    for(let py=y0;py<=y1;py++)for(let px=x0;px<=x1;px++) {
      const index=(py-minY)*span+px-minX;if(coverage[index])continue;
      const x=(px+.5)/S,y=(py+.5)/S;
      const t=len?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/len)):0;
      if((x-ax-t*dx)**2+(y-ay-t*dy)**2<=r*r)coverage[index]=1;
    }
  }
  for(let py=minY;py<=maxY;py++)for(let px=minX;px<=maxX;px++) {
    if(coverage[(py-minY)*span+px-minX])blend(px,py,fill,alpha);
  }
}
// Flatten our small SVG-like path vocabulary into precisely placed polygons.
function points(d) {
  const ts=d.match(/[MLQCZ]|-?\d*\.?\d+/g); let i=0,p=[0,0],start=[0,0],out=[];
  while(i<ts.length) {
    const cmd=ts[i++];
    const num=()=>Number(ts[i++]);
    if(cmd==='M'||cmd==='L') { p=[num(),num()];out.push(p);if(cmd==='M')start=p; }
    else if(cmd==='Q') {
      const a=p,b=[num(),num()],c=[num(),num()];
      for(let k=1;k<=24;k++) { const t=k/24,u=1-t;out.push([u*u*a[0]+2*u*t*b[0]+t*t*c[0],u*u*a[1]+2*u*t*b[1]+t*t*c[1]]); }p=c;
    } else if(cmd==='C') {
      const a=p,b=[num(),num()],c=[num(),num()],e=[num(),num()];
      for(let k=1;k<=32;k++) { const t=k/32,u=1-t;out.push([u*u*u*a[0]+3*u*u*t*b[0]+3*u*t*t*c[0]+t*t*t*e[0],u*u*u*a[1]+3*u*u*t*b[1]+3*u*t*t*c[1]+t*t*t*e[1]]); }p=e;
    } else if(cmd==='Z') {out.push(start);p=start;}
    else throw Error(`Unknown path command: ${cmd}`);
  }
  return out;
}
function shape(d,fill,outline=ink,width=8,alpha=1) {
  const ps=points(d);if(fill)polygon(ps,fill,alpha);if(outline)stroke(ps,outline,width,alpha);
}
function line(d,color,width,alpha=1) { stroke(points(d),color,width,alpha); }
function oval(cx,cy,rx,ry,fill,outline=ink,width=8) {
  ellipse(cx,cy,rx+width/2,ry+width/2,outline);ellipse(cx,cy,rx-width/2,ry-width/2,fill);
}

// Warm paper, a diffuse pool of light, and a handful of quiet bokeh dots.
for(let py=0;py<RH;py++) for(let px=0;px<RW;px++) {
  const x=(px+.5)/S,y=(py+.5)/S;
  let col=mix([252,242,219],[238,199,172],y/H);
  const halo=Math.exp(-(((x-492)/440)**2+((y-423)/460)**2)*2);
  col=mix(col,[255,253,230],halo*.72);
  const i=(py*RW+px)*3;pixels[i]=Math.round(col[0]);pixels[i+1]=Math.round(col[1]);pixels[i+2]=Math.round(col[2]);
}
for(const [x,y,r,a] of [[171,248,27,.40],[847,340,39,.29],[154,609,17,.30],[826,703,22,.37],[725,146,13,.45],[243,824,10,.35],[885,520,10,.26]]) softSpot(x,y,r,'#fffbe8',a);
// Soft contact shadow, built as nested translucent ellipses.
for(let r=54;r>0;r--) ellipse(512,888,166+r*1.5,12+r*.35,'#9b7863',.008);

// Feet and chubby torso.
shape('M 367 812 Q 356 831 360 858 Q 365 879 415 876 Q 456 875 464 851 L 459 807 Z',gradient('#cae4cf','#83b3a3',810,875));
shape('M 558 810 L 558 848 Q 562 874 614 875 Q 666 878 669 851 Q 670 832 651 812 Z',gradient('#cae4cf','#83b3a3',810,875));
line('M 375 860 Q 414 870 446 855','#edf3d9',5);
line('M 576 856 Q 611 868 651 857','#edf3d9',5);
shape('M 369 570 Q 328 615 331 730 Q 329 809 373 839 Q 413 859 510 858 Q 609 858 651 832 Q 687 805 685 722 Q 686 617 649 574 Z',gradient('#d9edcf','#94c2ad',575,849));
shape('M 636 599 Q 663 650 659 742 Q 659 806 622 825 Q 583 842 514 840 Q 611 855 650 831 Q 685 799 682 721 Q 680 634 650 594 Z','#6eaa98',null,0,.32);
line('M 361 661 Q 349 720 359 759','#f5f8df',9,.8);

// Stubby arms, tucked inward in a protective, affectionate hug.
shape('M 353 633 Q 318 625 303 659 Q 288 704 327 752 L 385 743 Q 359 705 376 668 Z',gradient('#daebce','#9fc5af',630,752));
shape('M 663 630 Q 698 627 713 662 Q 731 709 689 753 L 634 744 Q 658 700 642 667 Z',gradient('#daebce','#9fc5af',630,752));

// Little copper antenna, with a warm illuminated tip.
rotation=-.065;
shape('M 496 245 L 493 180 Q 494 172 503 172 Q 511 173 512 181 L 515 246 Z','#a9bda3',ink,7);
for(let r=44;r>20;r--)ellipse(501,160,r,r,'#ffc674',.013);
oval(501,159,22,22,gradient('#fff1b1','#e5a75a',137,181),ink,7);
ellipse(495,152,7,7,'#fffbe5');

// The rounded head, large enough to read as an app or game icon.
shape('M 362 237 Q 292 237 275 292 Q 257 344 266 461 Q 269 550 321 578 Q 353 598 510 600 Q 657 602 702 571 Q 755 538 758 450 Q 763 342 746 292 Q 727 238 664 237 Z',gradient('#e6f2d7','#9ecbb6',238,595),ink,10);
shape('M 724 278 Q 744 330 738 451 Q 739 534 692 559 Q 649 585 516 580 Q 639 603 701 573 Q 755 542 757 450 Q 763 332 742 289 Z','#7db6a5',null,0,.38);
line('M 298 315 Q 306 270 358 264 L 454 264','#fffde5',11,.9);
line('M 287 350 L 286 373','#fffde5',9,.75);
// Small temple caps and recessed screen bezel.
shape('M 265 368 Q 244 364 242 389 L 244 438 Q 248 457 268 452 Z','#9bbba8',ink,7);
shape('M 757 369 Q 775 369 776 391 L 774 437 Q 770 452 756 450 Z','#91b6a3',ink,7);
shape('M 359 290 Q 310 290 299 337 Q 289 377 295 456 Q 298 516 332 536 Q 366 556 512 557 Q 651 559 687 537 Q 724 516 728 456 Q 733 378 722 337 Q 711 290 665 290 Z',gradient('#6e9e8a','#b6dbc0',290,558),'#83b39d',5);
shape('M 359 307 Q 321 307 314 344 Q 305 388 310 453 Q 312 504 344 521 Q 372 538 511 540 Q 647 540 675 523 Q 708 506 710 453 Q 715 385 706 344 Q 699 309 665 307 Z',gradient('#263f40','#3e5e57',308,540),ink,7);
// Reflected window across the upper glass, softly clipped by an authored path.
shape('M 357 318 Q 329 318 325 347 L 322 370 Q 464 340 701 371 L 696 343 Q 692 319 662 319 Z','#a6d2b4',null,0,.09);

// Wide, shiny, gently upward-looking eyes.
ellipse(409,419,43,54,'#162c30');
ellipse(613,419,43,54,'#162c30');
ellipse(408,438,32,30,'#203b3d');
ellipse(612,438,32,30,'#203b3d');
line('M 385 447 Q 403 464 424 450','#508378',4,.65);
line('M 589 447 Q 607 464 628 450','#508378',4,.65);
ellipse(396,400,15,19,'#fff9df');
ellipse(600,400,15,19,'#fff9df');
ellipse(423,437,7,8,'#b8e7d3');
ellipse(627,437,7,8,'#b8e7d3');
line('M 382 352 Q 399 343 417 350','#b4d7bd',6,.8);
line('M 600 350 Q 618 343 635 352','#b4d7bd',6,.8);
ellipse(355,472,28,16,'#d8897d',.85);
ellipse(668,472,28,16,'#d8897d',.85);
line('M 344 469 L 342 475','#f5b6a0',3);
line('M 355 468 L 353 475','#f5b6a0',3);
line('M 660 468 L 658 475','#f5b6a0',3);
line('M 671 469 L 669 475','#f5b6a0',3);
shape('M 486 479 Q 512 492 539 479 Q 534 512 512 513 Q 490 512 486 479 Z','#172f32',null);
shape('M 497 504 Q 511 493 526 504 Q 511 516 497 504 Z','#e7a291',null);
rotation=0;

// One charming extra: a hand-knitted coral scarf, with visible ribbing.
shape('M 357 593 Q 367 612 410 619 L 403 750 Q 402 765 380 768 L 353 760 Q 344 755 347 739 Z',gradient('#e99778','#cc6e58',592,766),ink,7);
for(let y=650;y<=740;y+=13) line(`M 354 ${y} Q 373 ${y+9} 400 ${y+4}`,'#f8bd92',3,.65);
for(let x=354;x<=393;x+=10)line(`M ${x} 758 L ${x-2} 779`,'#bc6857',5);
shape('M 345 582 Q 510 624 677 578 L 680 606 Q 669 637 516 641 Q 374 638 346 610 Z',gradient('#edab88','#d77c63',584,642),ink,7);
for(let x=371;x<=650;x+=17) {
  const y=614-((x-510)/145)**2*17;
  line(`M ${x} ${y-6} L ${x+1} ${y+13}`,'#f7c19b',3,.73);
}

shape('M 352 598 Q 367 589 386 601 Q 399 615 388 633 Q 373 643 357 629 Q 347 618 352 598 Z',gradient('#efb18b','#d17b61',597,636),ink,6);
line('M 363 602 Q 360 616 375 628','#f9cba3',4,.8);

// Steam: airy off-white curls lift from the drink, leaving the face readable.
line('M 463 677 C 435 653 449 639 463 625 C 480 607 461 596 461 579','#fff9df',11,.62);
line('M 529 667 C 554 642 544 627 531 614 C 519 601 531 583 541 574','#fff9df',10,.67);

// Mug handle behind the cup, with an open center.
shape('M 602 686 C 694 660 707 732 665 766 Q 643 784 608 776 L 611 750 Q 648 758 660 733 Q 672 701 606 712 Z',gradient('#f9dfac','#d9a570',680,778),ink,8);
line('M 638 689 C 686 683 694 729 666 753','#fff1cd',5,.8);
// A generous ceramic mug; the hands meet its two sides.
shape('M 397 679 Q 509 658 622 679 L 614 778 Q 610 813 581 825 Q 519 847 446 824 Q 416 814 411 781 Z',gradient('#ffe7b9','#e7b578',679,836),ink,9);
shape('M 587 699 L 607 697 L 601 776 Q 597 809 571 819 Q 535 833 488 827 Q 566 830 579 791 Z','#cc8c57',null,0,.28);
line('M 426 717 L 434 775 Q 436 791 445 798','#fff8db',9,.85);
oval(509,680,112,28,gradient('#fff0cb','#efc78e',652,708),ink,8);
ellipse(509,679,94,18,gradient('#603e2d','#98613d',662,697));
line('M 433 675 Q 508 651 586 675','#c58c58',3,.8);
line('M 456 681 C 474 668 548 666 561 678 C 569 687 497 692 483 681 C 475 675 526 673 533 680','#edc490',3.4,.9);
ellipse(573,681,3,2,'#edc490',.8);
// A simple heart on the cup, part of its ceramic decoration.
shape('M 511 758 C 475 729 474 707 493 706 Q 508 705 512 720 Q 520 702 535 708 C 555 718 538 744 511 758 Z','#c87558',null);
line('M 490 717 Q 486 725 497 736','#e7a17a',4);

// Both small hands visibly curl around the warm mug.
shape('M 392 698 Q 374 682 357 693 Q 341 705 346 727 Q 346 750 367 761 Q 382 769 399 758 Q 411 750 407 737 L 394 727 Q 414 729 415 716 Q 416 706 392 698 Z',gradient('#e4efd3','#a7ccb3',690,766),ink,8);
shape('M 629 698 Q 650 682 665 697 Q 678 709 672 733 Q 669 755 649 762 Q 634 769 621 757 Q 611 748 617 736 L 630 726 Q 609 730 607 717 Q 607 706 629 698 Z',gradient('#e4efd3','#a7ccb3',690,766),ink,8);
line('M 354 708 Q 360 698 370 700','#fff8df',5);
line('M 647 700 Q 656 698 661 706','#fff8df',5);
line('M 365 738 Q 378 747 392 742','#80aa98',4,.7);
line('M 631 742 Q 645 748 657 737','#80aa98',4,.7);

// Downsample the 2048-square working canvas with a 2x2 box filter.
const image=Buffer.alloc(W*H*3);
for(let y=0;y<H;y++)for(let x=0;x<W;x++)for(let c=0;c<3;c++) {
  const i=((y*2)*RW+x*2)*3+c;
  image[(y*W+x)*3+c]=Math.round((pixels[i]+pixels[i+3]+pixels[i+RW*3]+pixels[i+RW*3+3])/4);
}
// Hand-authored PNG encoder, using RGB8 and Paeth filtering for small gradients.
const crcTable=new Uint32Array(256);
for(let n=0;n<256;n++) { let c=n;for(let j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;crcTable[n]=c>>>0; }
function crc32(buf) {let c=0xffffffff;for(const b of buf)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function chunk(type,data) {
  const name=Buffer.from(type),size=Buffer.alloc(4),crc=Buffer.alloc(4);
  size.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([name,data])));
  return Buffer.concat([size,name,data,crc]);
}
function paeth(a,b,c) {const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
const stride=W*3,raw=Buffer.alloc((stride+1)*H);
for(let y=0;y<H;y++) {
  const row=y*(stride+1);raw[row]=4;
  for(let x=0;x<stride;x++) {
    const i=y*stride+x,a=x>=3?image[i-3]:0,b=y?image[i-stride]:0,c=y&&x>=3?image[i-stride-3]:0;
    raw[row+1+x]=(image[i]-paeth(a,b,c)+256)&255;
  }
}
const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(W,0);ihdr.writeUInt32BE(H,4);ihdr[8]=8;ihdr[9]=2;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
assert(W<=1024&&H<=1024,'Image exceeds dimension limit');
assert(png.length<=1048576,'Image exceeds byte limit');
const outputDir=process.env.MAKEFUN_OUTPUT_DIR||'/output';
fs.mkdirSync(outputDir,{recursive:true});
const target=path.join(outputDir,'entry.png');fs.writeFileSync(target,png);
console.log(`entry.png: ${png.length} bytes; ${W}x${H} pixels; ${target}`);
