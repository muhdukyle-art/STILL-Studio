/* Original compact GIF89a encoder, fixed 3:3:2 RGB palette.
   Clear codes keep LZW code width at nine bits; no external library needed. */
'use strict';

function encodeStillGif(frames, delay = 75) {
    if (!frames.length) throw new Error('No frames');
    const {width,height}=frames[0];
    if(width<1||height<1||width>65535||height>65535)throw new Error('Invalid GIF size');
    const bytes=[];
    const put=(...v)=>bytes.push(...v);
    const word=v=>put(v&255,(v>>8)&255);
    const string=text=>{for(const c of text)put(c.charCodeAt(0));};
    string('GIF89a');word(width);word(height);
    put(0xf7,0,0);
    for(let i=0;i<256;i++)put(Math.round(((i>>5)&7)*255/7),Math.round(((i>>2)&7)*255/7),Math.round((i&3)*255/3));
    put(0x21,0xff,11);string('NETSCAPE2.0');put(3,1,0,0,0);
    for(const frame of frames){
        if(frame.width!==width||frame.height!==height||frame.pixels.length!==width*height*4)throw new Error('Inconsistent frame size');
        put(0x21,0xf9,4,4);word(Math.max(1,Math.min(65535,delay)));put(0,0);
        put(0x2c);word(0);word(0);word(width);word(height);put(0,8);
        const compressed=[];let bits=0,buffer=0;
        function code(value){
            buffer|=value<<bits;bits+=9;
            while(bits>=8){compressed.push(buffer&255);buffer>>>=8;bits-=8;}
        }
        let count=0;code(256);
        for(let i=0;i<frame.pixels.length;i+=4){
            if(count===200){code(256);count=0;}
            code((frame.pixels[i]&224)|((frame.pixels[i+1]&224)>>3)|(frame.pixels[i+2]>>6));count++;
        }
        code(257);if(bits)compressed.push(buffer&255);
        for(let i=0;i<compressed.length;i+=255){const chunk=compressed.slice(i,i+255);put(chunk.length,...chunk);}
        put(0);
    }
    put(0x3b);
    return new Blob([Uint8Array.from(bytes)],{type:'image/gif'});
}
