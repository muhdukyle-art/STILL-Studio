/* STILL — local-only photo studio.
   The same canvas drawing code powers the preview and PNG export. */
'use strict';

const $ = id => document.getElementById(id);
const video = $('video');
const backdrop = $('videoBackdrop');
const canvas = $('printCanvas');
const layouts = [
    { id: 'strip3', label: '3-cut strip', count: 3, cols: 1 },
    { id: 'strip4', label: '4-cut strip', count: 4, cols: 1 },
    { id: 'strip6', label: '6-cut strip', count: 6, cols: 1 },
    { id: 'grid4', label: '2 × 2 grid', count: 4, cols: 2 },
    { id: 'grid6', label: '6-cut grid', count: 6, cols: 2 },
    { id: 'polaroid', label: 'Polaroid', count: 1, cols: 1 }
];
const colours = [
    ['#fffdf4', '#243128', 'Ivory'],
    ['#252724', '#ffffff', 'Charcoal'],
    ['#e5b6b0', '#543631', 'Rose'],
    ['#bac9b4', '#2e4330', 'Sage'],
    ['#c8bde0', '#3e3157', 'Lilac']
];
const filters = {
    none: '', bw: 'grayscale(1) contrast(1.12)',
    vintage: 'sepia(.38) saturate(.82) contrast(.95)',
    pop: 'contrast(1.12) saturate(1.35)',
    soft: 'brightness(1.12) saturate(.75)'
};
const fonts = {
    serif: 'italic 50px Georgia, serif', sans: 'bold 44px Arial, sans-serif',
    mono: '42px "Courier New", monospace', hand: 'italic 49px cursive'
};
let layout = layouts[1];
let orientation = 'landscape';
let photos = Array(layout.count).fill(null);
let stream = null, connecting = false, capturing = false, importing = false, exporting = false;
let cameraRequest = 0, run = 0, selectedStep = 0, replaceIndex = null;
let frame = colours[0][0], ink = colours[0][1];
let overlay = null, overlayData = null, overlayRequest = 0;
let stickers = [], selectedSticker = -1, draggingSticker = null;
let dragPhoto = null, audio = null;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const filled = () => photos.filter(Boolean).length;
const busy = () => capturing || importing || exporting;
const hint = message => { $('hint').textContent = message; };

function setStep(step) {
    selectedStep = step;
    $('welcome').hidden = step !== 0;
    $('layoutPanel').hidden = step !== 1;
    $('studioPanel').hidden = step < 2;
    $('cameraPanel').hidden = step > 2;
    $('designPanel').hidden = step === 4;
    $('studioPanel').classList.toggle('editing', step > 2);
    document.querySelectorAll('.steps button').forEach(button => {
        const value = Number(button.dataset.step);
        button.classList.toggle('active', value === step);
        button.disabled = busy() || (value > 2 && !filled());
        button.setAttribute('aria-current', value === step ? 'step' : 'false');
    });
    if (step !== 2 && (stream || connecting || capturing)) stopCamera();
    if (step >= 2) render();
}

document.querySelectorAll('.steps button').forEach(button => {
    button.onclick = () => { if (!busy()) setStep(Number(button.dataset.step)); };
});
$('enter').onclick = () => setStep(1);
$('layoutNext').onclick = () => setStep(2);
$('decorate').onclick = () => setStep(3);
$('newSession').onclick = () => {
    if (filled() && !confirm('Start a new session and clear your current photos?')) return;
    stopCamera();
    photos = Array(layout.count).fill(null);
    stickers = []; selectedSticker = -1; overlay = null; overlayData = null; overlayRequest++;
    clearRecovery();
    $('customFrame').value = ''; $('removeFrame').hidden = true;
    $('stickerEditor').hidden = true;
    setStep(0);
    updateControls();
};

layouts.forEach(item => {
    const button = document.createElement('button');
    button.className = 'layout-card';
    button.dataset.layout = item.id;
    const miniature = document.createElement('div');
    miniature.className = 'mini-layout';
    const miniatureArea = document.createElement('div');
    miniatureArea.className = 'mini-layout-area';
    const name = document.createElement('span');
    name.className = 'layout-name';
    name.textContent = item.label;
    for (let i = 0; i < item.count; i++) miniature.append(document.createElement('span'));
    miniatureArea.append(miniature);
    button.append(miniatureArea, name);
    button.onclick = () => {
        if (busy()) return;
        if (photos.slice(item.count).some(Boolean) && !confirm('This smaller layout will remove photos outside it. Continue?')) return;
        layout = item;
        photos = Array.from({ length: layout.count }, (_, i) => photos[i] || null);
        updateLayoutOptions(); render();
    };
    $('layoutOptions').append(button);
});

function updateLayoutOptions() {
    document.querySelectorAll('.layout-card').forEach(button => {
        const active = button.dataset.layout === layout.id;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active);
        const item = layouts.find(option => option.id === button.dataset.layout);
        const miniature = button.querySelector('.mini-layout');
        // Scale the complete print, including footer, not each photo independently.
        const {width, height, rows, pad, gap} = geometry(item);
        const scale = Math.min(96 / width, 132 / height);
        miniature.style.width = (width * scale) + 'px';
        miniature.style.height = (height * scale) + 'px';
        miniature.style.gridTemplateColumns = 'repeat(' + item.cols + ', minmax(0,1fr))';
        miniature.style.gridTemplateRows = 'repeat(' + rows + ', minmax(0,1fr))';
        miniature.style.gap = (gap * scale) + 'px';
        miniature.style.padding = (pad * scale) + 'px';
        miniature.style.paddingBottom = ((pad + 125) * scale) + 'px';
    });
}
colours.forEach(([background, foreground, name], index) => {
    const button = document.createElement('button');
    button.className = 'swatch' + (index === 0 ? ' active' : '');
    button.style.setProperty('--c', background);
    button.title = name;
    button.setAttribute('aria-label', name + ' frame');
    button.setAttribute('aria-pressed', index === 0);
    button.onclick = () => {
        frame = background; ink = foreground;
        document.querySelectorAll('.swatch').forEach(b => {
            b.classList.toggle('active', b === button);
            b.setAttribute('aria-pressed', b === button);
        });
        renderPrint();
    };
    $('swatches').append(button);
});

function updateControls() {
    $('counter').textContent = filled() + ' / ' + layout.count + ' photos';
    $('start').disabled = !stream || connecting || busy();
    $('stopCamera').disabled = !stream && !connecting;
    $('camera').disabled = connecting || busy();
    $('clear').disabled = busy() || !filled();
    $('upload').disabled = busy();
    $('newSession').disabled = busy();
    $('facing').disabled = busy() || connecting;
    $('orientation').disabled = busy() || connecting;
    $('framing').disabled = busy() || connecting;
    $('layoutOrientation').disabled = busy() || connecting;
    $('timer').disabled = capturing;
    $('decorate').disabled = busy() || !filled();
    $('save').disabled = busy() || !filled();
    $('gif').disabled = busy() || filled() < 2;
    $('printStatus').textContent = filled() === layout.count ? 'Complete' : 'Live preview';
    document.querySelectorAll('.steps button').forEach(button => {
        button.disabled = busy() || (Number(button.dataset.step) > 2 && !filled());
    });
    if (!exporting) $('downloadHint').textContent = filled() ? 'Your print is ready to download.' : 'Capture or add photos to create your print.';
}

function render() {
    updateControls(); renderPhotos(); renderPrint();
}

function cssFilter() {
    return [filters[$('filter').value], 'brightness(' + $('brightness').value / 100 + ')', 'contrast(' + $('contrast').value / 100 + ')'].filter(Boolean).join(' ');
}

function framingMode() {
    const choice = $('framing').value;
    return choice === 'fit' ? 'fit' : 'fill';
}
function applyVideoStyle() {
    const mirrored = $('mirror').checked;
    const fit = framingMode() === 'fit';
    video.style.filter = cssFilter();
    video.style.transform = mirrored ? 'scaleX(-1)' : 'none';
    video.style.objectFit = fit ? 'contain' : 'cover';
    backdrop.style.transform = mirrored ? 'scale(-1.08,1.08)' : 'scale(1.08)';
    backdrop.style.display = fit && stream && !connecting ? 'block' : 'none';
    const source = video.videoWidth && video.videoHeight ? ' Camera feed: ' + video.videoWidth + ' × ' + video.videoHeight + '.' : '';
    $('framingHint').textContent = (fit ? 'Fit keeps the full camera view, with soft background padding if needed.' : 'Fill fills the frame, cropping edges if the camera ratio is different.') + (orientation === 'portrait' ? ' Print: classic 4:3 photos.' : '') + source;
}
video.addEventListener('resize', applyVideoStyle);
$('framing').onchange = () => { applyVideoStyle(); render(); };

function stopCamera(message = 'Camera stopped. Your captured photos are kept.') {
    cameraRequest++; connecting = false; run++; capturing = false;
    const previous = stream; stream = null;
    previous?.getTracks().forEach(track => track.stop());
    video.pause(); video.srcObject = null; video.style.display = 'none';
    backdrop.pause(); backdrop.srcObject = null; backdrop.style.display = 'none';
    $('placeholder').style.display = 'block';
    $('countdown').textContent = ''; $('flash').style.opacity = 0;
    $('camera').textContent = 'Enable camera';
    hint(message); render();
}
$('stopCamera').onclick = () => stopCamera();

async function enableCamera() {
    if (stream || connecting || busy()) return Boolean(stream);
    const request = ++cameraRequest;
    connecting = true; $('camera').textContent = 'Connecting…'; updateControls();
    let acquired;
    try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera requires HTTPS or localhost.');
        acquired = await navigator.mediaDevices.getUserMedia({
            // Let the browser negotiate its native field of view; output orientation is independent.
            video: { facingMode: { ideal: $('facing').value } },
            audio: false
        });
        if (request !== cameraRequest) { acquired.getTracks().forEach(t => t.stop()); return false; }
        stream = acquired; video.srcObject = acquired; await video.play();
        if (request !== cameraRequest) return false;
        connecting = false; video.style.display = 'block'; $('placeholder').style.display = 'none';
        backdrop.srcObject = acquired; backdrop.play().catch(() => {});
        acquired.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
            if (stream === acquired) stopCamera('Camera disconnected.');
        }));
        applyVideoStyle(); hint('Camera ready. Start whenever you like.'); render();
        return true;
    } catch (error) {
        if (request !== cameraRequest) return false;
        stopCamera(error.message || 'Could not access the camera.');
        $('camera').textContent = 'Try again'; return false;
    }
}
$('camera').onclick = enableCamera;
$('facing').onchange = async () => {
    $('mirror').checked = $('facing').value === 'user'; applyVideoStyle();
    if (stream) { stopCamera('Switching camera…'); await enableCamera(); }
};
$('mirror').onchange = applyVideoStyle;
$('fullscreen').onclick = async () => {
    try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else if ($('view').requestFullscreen) await $('view').requestFullscreen();
        else if (video.webkitEnterFullscreen && stream) video.webkitEnterFullscreen();
        else hint('Fullscreen is not available in this browser.');
    } catch { hint('Fullscreen is not available in this browser.'); }
};
window.addEventListener('pagehide', () => stopCamera('Camera stopped.'));

function crop(ctx, image, x, y, w, h, mirror = false) {
    const iw = image.videoWidth || image.naturalWidth || image.width;
    const ih = image.videoHeight || image.naturalHeight || image.height;
    if (!iw || !ih) throw new Error('Image is not ready');
    const scale = Math.max(w / iw, h / ih), sw = w / scale, sh = h / scale;
    ctx.save();
    if (mirror) { ctx.translate(x + w, y); ctx.scale(-1, 1); x = 0; y = 0; }
    ctx.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
    ctx.restore();
}

function fittedRect(iw, ih, x, y, w, h) {
    const scale = Math.min(w / iw, h / ih);
    return { x: x + (w-iw*scale)/2, y: y + (h-ih*scale)/2, w: iw*scale, h: ih*scale };
}

function drawFramedPhoto(ctx, image, x, y, w, h) {
    if (framingMode() === 'fill') { crop(ctx, image, x, y, w, h); return; }

    // Soft background fills unused space, while the foreground remains uncropped.
    const small = document.createElement('canvas');
    small.width = 24; small.height = Math.max(1, Math.round(24*h/w));
    crop(small.getContext('2d'),image,0,0,small.width,small.height);
    ctx.save();
    ctx.beginPath(); ctx.rect(x,y,w,h); ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small,x,y,w,h);
    ctx.save();
    ctx.filter = 'none';
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(x,y,w,h);
    ctx.restore();
    const rect = fittedRect(image.naturalWidth || image.width, image.naturalHeight || image.height,x,y,w,h);
    ctx.drawImage(image,rect.x,rect.y,rect.w,rect.h);
    ctx.restore();
}

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image); image.onerror = reject; image.src = src;
    });
}

function getOrientation() {
    return orientation === 'portrait'
        ? { width: 1280, height: 960, ratio: '4/3', aspect: 4/3 }
        : { width: 1280, height: 720, ratio: '16/9', aspect: 16/9 };
}

function getPrintAspect() {
    // Camera and print always share the same aspect ratio.
    return getOrientation().aspect;
}

function setOrientation(value) {
    if (busy() || connecting) return;
    orientation = value === 'portrait' ? 'portrait' : 'landscape';
    const {ratio, aspect} = getOrientation();
    $('orientation').value = orientation;
    $('layoutOrientation').value = orientation;
    document.documentElement.dataset.orientation = orientation === 'landscape' ? 'landscape' : 'portrait';
    document.documentElement.style.setProperty('--photo-ratio', ratio);
    document.documentElement.style.setProperty('--photo-aspect', String(aspect));
    document.documentElement.style.setProperty('--print-ratio', ratio);
    updateLayoutOptions();
    applyVideoStyle();
    render();
}

$('orientation').onchange = event => setOrientation(event.target.value);
$('layoutOrientation').onchange = event => setOrientation(event.target.value);

async function makePhoto(source, mirror = false) {
    // Preserve the full camera/upload image so switching orientation is reversible.
    // The selected ratio is applied when displaying and exporting each photo.
    const iw = source.videoWidth || source.naturalWidth || source.width;
    const ih = source.videoHeight || source.naturalHeight || source.height;
    if (!iw || !ih) throw new Error('Image is not ready');
    const scale = Math.min(1, 1600 / Math.max(iw, ih));
    const surface = document.createElement('canvas');
    surface.width = Math.max(1, Math.round(iw * scale));
    surface.height = Math.max(1, Math.round(ih * scale));
    crop(surface.getContext('2d'), source, 0, 0, surface.width, surface.height, mirror);
    const src = surface.toDataURL('image/jpeg', .93);
    return { src, image: await loadImage(src) };
}

function initSound() {
    if (!$('sound').checked) return;
    try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        audio ||= new Audio();
        audio.resume().catch(() => {});
    } catch {}
}
function beep(shutter = false) {
    if (!$('sound').checked || !audio || audio.state !== 'running') return;
    try {
        const oscillator = audio.createOscillator(), gain = audio.createGain();
        oscillator.type = shutter ? 'triangle' : 'sine';
        oscillator.frequency.setValueAtTime(shutter ? 900 : 650, audio.currentTime);
        oscillator.frequency.exponentialRampToValueAtTime(shutter ? 180 : 520, audio.currentTime + .075);
        gain.gain.setValueAtTime(.045, audio.currentTime);
        gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .1);
        oscillator.connect(gain); gain.connect(audio.destination);
        oscillator.start(); oscillator.stop(audio.currentTime + .12);
    } catch {}
}

async function captureSession(indices) {
    if (!stream || busy()) return;
    initSound();
    const request = ++run; capturing = true; render();
    try {
        for (const index of indices) {
            for (let n = Number($('timer').value); n > 0; n--) {
                if (request !== run) return;
                $('countdown').textContent = n; beep();
                hint('Get ready for photo ' + (index + 1) + ' of ' + layout.count);
                await sleep(1000);
            }
            if (request !== run) return;
            $('countdown').textContent = ''; $('flash').style.opacity = 1; beep(true);
            const photo = await makePhoto(video, $('mirror').checked);
            if (request !== run) return;
            photos[index] = photo; render();
            await sleep(160);
            if (request !== run) return;
            $('flash').style.opacity = 0;
            await sleep(450);
            if (request !== run) return;
        }
        hint('All done! Retake individual photos or decorate your print.');
    } catch (error) {
        hint('Capture failed. Make sure your camera is ready.');
    } finally {
        if (request === run) {
            capturing = false; $('countdown').textContent = ''; $('flash').style.opacity = 0;
            render();
        }
    }
}
$('start').onclick = () => captureSession(photos.map((_, i) => i));
$('clear').onclick = () => {
    if (busy()) return;
    photos = Array(layout.count).fill(null); clearRecovery(); hint('Ready for a new session.'); render();
};
$('upload').onclick = () => { replaceIndex = null; $('files').multiple = true; $('files').click(); };
$('files').onchange = async event => {
    const files = [...event.target.files];
    if (!files.length || busy()) return;
    importing = true; updateControls();
    let failed = 0;
    const target = replaceIndex;
    try {
        for (const file of files) {
            const index = target ?? photos.findIndex(photo => !photo);
            if (index < 0) break;
            const url = URL.createObjectURL(file);
            try { photos[index] = await makePhoto(await loadImage(url)); }
            catch { failed++; }
            finally { URL.revokeObjectURL(url); }
            if (target !== null) break;
        }
        hint(failed ? 'Some photos could not be opened.' : 'Photos added to your print.');
    } finally {
        importing = false; replaceIndex = null; event.target.value = ''; render();
    }
};

function swapPhotos(a, b) {
    if (busy() || a === b || b < 0 || b >= photos.length) return;
    [photos[a], photos[b]] = [photos[b], photos[a]]; render();
}
function renderPhotos() {
    const container = $('photoControls'); container.replaceChildren();
    photos.forEach((photo, index) => {
        const card = document.createElement('div'); card.className = 'photo-card';
        card.draggable = Boolean(photo) && !busy();
        card.ondragstart = event => { dragPhoto = index; event.dataTransfer.setData('text/plain', String(index)); event.dataTransfer.effectAllowed = 'move'; };
        card.ondragend = () => { dragPhoto = null; };
        card.ondragover = event => { if (dragPhoto !== null) event.preventDefault(); };
        card.ondrop = event => { event.preventDefault(); if (dragPhoto !== null) swapPhotos(dragPhoto, index); dragPhoto = null; };
        const thumb = photo ? new Image() : document.createElement('div');
        if (photo) { thumb.src = photo.src; thumb.alt = 'Photo ' + (index + 1); thumb.style.filter = cssFilter(); thumb.style.objectFit = framingMode() === 'fit' ? 'contain' : 'cover'; thumb.style.background = '#222a25'; }
        else { thumb.className = 'blank'; thumb.textContent = index + 1; }
        const btn = (label, action, disabled = false) => {
            const button = document.createElement('button'); button.textContent = label;
            button.onclick = action; button.disabled = disabled || busy(); return button;
        };
        const retake = btn('Retake', async () => {
            if (!stream && !await enableCamera()) return;
            captureSession([index]);
        });
        const replace = btn('Replace', () => { replaceIndex = index; $('files').multiple = false; $('files').click(); });
        const move = document.createElement('div'); move.className = 'move';
        move.append(btn('←', () => swapPhotos(index, index - 1), index === 0), btn('→', () => swapPhotos(index, index + 1), index === photos.length - 1));
        card.append(thumb, retake, replace, move); container.append(card);
    });
}

/* Pattern tiles, including user's five-petal flower. */
function flower(ctx, x, y, radius, petal, center) {
    ctx.fillStyle = petal;
    for (let i = 0; i < 5; i++) {
        const angle = i * Math.PI * 2 / 5;
        ctx.beginPath(); ctx.arc(x + Math.cos(angle) * radius * .6, y + Math.sin(angle) * radius * .6, radius * .48, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = center; ctx.beginPath(); ctx.arc(x, y, radius * .33, 0, Math.PI * 2); ctx.fill();
}
function patternTile() {
    const tile = document.createElement('canvas'); tile.width = 80; tile.height = 80;
    const ctx = tile.getContext('2d'), pattern = $('pattern').value;
    ctx.fillStyle = ink; ctx.globalAlpha = .24;
    if (pattern === 'dots') { ctx.beginPath(); ctx.arc(40, 40, 10, 0, Math.PI * 2); ctx.fill(); }
    if (pattern === 'stripes') ctx.fillRect(0, 0, 30, 80);
    if (pattern === 'hearts') { ctx.font = '40px Arial'; ctx.textAlign = 'center'; ctx.fillText('♥', 40, 54); }
    if (pattern === 'flower') { ctx.globalAlpha = .72; flower(ctx,40,40,22,ink,'#f4d487'); }
    if (pattern === 'sakura') { ctx.globalAlpha = .85; flower(ctx,22,24,18,'#eaa1ac','#fff3ce'); flower(ctx,65,64,12,'#f3c5ca','#d39ba1'); }
    if (pattern === 'ribbon') { ctx.globalAlpha = .65; ctx.font = '38px Arial'; ctx.textAlign = 'center'; ctx.fillText('🎀',40,53); }
    if (pattern === 'doodle') { ctx.globalAlpha = .5; ctx.font = '28px Arial'; ctx.fillText('✧',15,28); ctx.fillText('♡',49,67); }
    return tile;
}

function currentDate() {
    const d = new Date(), style = $('dateStyle').value;
    if (style === 'none') return '';
    if (style === 'short') return d.toLocaleDateString('en-GB');
    if (style === 'iso') return String(d.getFullYear()) + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    return d.toLocaleDateString('en-GB', { day:'2-digit',month:'short',year:'numeric' }).toUpperCase();
}

function geometry(printLayout) {
    const width = 800, pad = Number($('borderWidth').value), gap = 18;
    const cellW = (width - pad*2 - (printLayout.cols-1)*gap) / printLayout.cols;
    const cellH = cellW / getPrintAspect();
    const rows = Math.ceil(printLayout.count / printLayout.cols);
    const foot = 125;
    return { width, pad, gap, cellW, cellH, rows, height: Math.round(2*pad + rows*cellH + (rows-1)*gap + foot) };
}

/* Pixel fallback makes exports work even where CanvasRenderingContext2D.filter
   is unavailable. The original photo is never modified. */
function fallbackFilter(ctx, x, y, w, h) {
    const data = ctx.getImageData(Math.round(x),Math.round(y),Math.floor(w),Math.floor(h));
    const p = data.data, kind = $('filter').value;
    const brightness = Number($('brightness').value)/100, contrast = Number($('contrast').value)/100;
    const clamp = v => Math.min(255,Math.max(0,v));
    for (let i=0;i<p.length;i+=4) {
        let r=p[i],g=p[i+1],b=p[i+2],avg=.2126*r+.7152*g+.0722*b;
        if (kind==='bw') r=g=b=avg;
        if (kind==='vintage') {
            const nr=.393*r+.769*g+.189*b,ng=.349*r+.686*g+.168*b,nb=.272*r+.534*g+.131*b;
            r=.62*r+.38*nr;g=.62*g+.38*ng;b=.62*b+.38*nb;
        }
        if (kind==='soft'||kind==='pop') {
            const sat=kind==='soft'?.75:1.35, scale=kind==='soft'?1.12:1.05;
            r=(avg+(r-avg)*sat)*scale;g=(avg+(g-avg)*sat)*scale;b=(avg+(b-avg)*sat)*scale;
        }
        p[i]=clamp((r*brightness-128)*contrast+128);
        p[i+1]=clamp((g*brightness-128)*contrast+128);
        p[i+2]=clamp((b*brightness-128)*contrast+128);
    }
    ctx.putImageData(data,Math.round(x),Math.round(y));
}
function paintPrint(target, printLayout = layout, items = photos, includeStickers = true, showSelection = false) {
    const g = geometry(printLayout);
    target.width = g.width; target.height = g.height;
    const ctx = target.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle = frame; ctx.fillRect(0,0,g.width,g.height);
    if ($('pattern').value==='film') {
        ctx.fillStyle='#252724';ctx.fillRect(0,0,g.width,g.height);
        ctx.fillStyle='#f4f0e9';
        const side=Math.min(20,g.pad*.5);
        for(let y=15;y<g.height-20;y+=38) {
            ctx.fillRect(3,y,side,19);ctx.fillRect(g.width-side-3,y,side,19);
        }
    } else {
        ctx.fillStyle = ctx.createPattern(patternTile(),'repeat'); ctx.fillRect(0,0,g.width,g.height);
    }
    for (let i=0;i<printLayout.count;i++) {
        const x=g.pad+(i%printLayout.cols)*(g.cellW+g.gap), y=g.pad+Math.floor(i/printLayout.cols)*(g.cellH+g.gap);
        if (items[i]) {
            ctx.save();
            if ('filter' in ctx) ctx.filter=cssFilter();
            drawFramedPhoto(ctx,items[i].image,x,y,g.cellW,g.cellH);
            ctx.restore();
            if (!('filter' in ctx) && cssFilter()!=='brightness(1) contrast(1)') fallbackFilter(ctx,x,y,g.cellW,g.cellH);
        } else {
            ctx.fillStyle='#dddcd4';ctx.fillRect(x,y,g.cellW,g.cellH);ctx.fillStyle='#92988c';ctx.font='italic 52px Georgia';ctx.textAlign='center';ctx.fillText(String(i+1).padStart(2,'0'),x+g.cellW/2,y+g.cellH/2);
        }
    }
    ctx.fillStyle=$('pattern').value==='film'?'#ffffff':ink;
    ctx.textAlign='center';ctx.font=fonts[$('font').value];ctx.textBaseline='alphabetic';
    const date=currentDate();ctx.fillText($('caption').value,g.width/2,g.height-(date?77:47),g.width-2*g.pad);
    if(date){ctx.font='22px Arial';ctx.fillText(date,g.width/2,g.height-32);}
    if (overlay && includeStickers) ctx.drawImage(overlay,0,0,g.width,g.height);
    if (includeStickers) stickers.forEach((sticker,index)=>{
        const x=sticker.x*g.width,y=sticker.y*g.height;
        ctx.fillStyle=ink;ctx.font=sticker.size+'px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(sticker.text,x,y);
        if (showSelection && index===selectedSticker) {
            ctx.strokeStyle='#a96c59';ctx.lineWidth=3;ctx.setLineDash([8,5]);ctx.strokeRect(x-sticker.size*.65,y-sticker.size*.65,sticker.size*1.3,sticker.size*1.3);ctx.setLineDash([]);
        }
    });
}
function renderPrint() {
    paintPrint(canvas,layout,photos,true,true);
    const displayHeight = Math.min(500, canvas.height / 2.7);
    canvas.style.width = 'min(100%, ' + (canvas.width * displayHeight / canvas.height) + 'px)';
    canvas.style.height = 'auto';
}

['filter','brightness','contrast'].forEach(id => $(id).oninput = () => { applyVideoStyle();renderPhotos();renderPrint(); });
['pattern','borderWidth','caption','font','dateStyle'].forEach(id => $(id).oninput = renderPrint);
$('customFrame').onchange = async event => {
    const file=event.target.files[0];if(!file)return;
    const request=++overlayRequest;
    try {
        const data=await new Promise((resolve,reject)=>{
            const reader=new FileReader();
            reader.onload=()=>resolve(reader.result);
            reader.onerror=reject;
            reader.readAsDataURL(file);
        });
        const loaded=await loadImage(data);
        if(request!==overlayRequest)return;
        overlay=loaded;overlayData=data;$('removeFrame').hidden=false;renderPrint();
    } catch {alert('That PNG could not be opened.');}
};
$('removeFrame').onclick=()=>{overlayRequest++;overlay=null;overlayData=null;$('customFrame').value='';$('removeFrame').hidden=true;renderPrint();};
document.querySelectorAll('[data-sticker]').forEach(button=>button.onclick=()=>{
    if(stickers.length>=30)return;
    stickers.push({text:button.dataset.sticker,x:.5,y:.12,size:65});
    selectSticker(stickers.length-1);renderPrint();
});
function selectSticker(i){
    selectedSticker=i;$('stickerEditor').hidden=i<0;
    if(i>=0)$('stickerSize').value=stickers[i].size;
}
function pointerPosition(event){
    const rect=canvas.getBoundingClientRect();
    return {x:Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width)),y:Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height))};
}
canvas.addEventListener('pointerdown',event=>{
    const p=pointerPosition(event);
    let index=-1;
    for(let i=stickers.length-1;i>=0;i--){
        const s=stickers[i];
        if(Math.abs(p.x-s.x)*canvas.width<s.size*.7&&Math.abs(p.y-s.y)*canvas.height<s.size*.7){index=i;break;}
    }
    selectSticker(index);
    if(index>=0){draggingSticker={index,dx:stickers[index].x-p.x,dy:stickers[index].y-p.y};canvas.setPointerCapture(event.pointerId);}
    renderPrint();
});
canvas.addEventListener('pointermove',event=>{
    if(!draggingSticker)return;const p=pointerPosition(event),s=stickers[draggingSticker.index];
    if(!s)return;
    s.x=Math.max(0,Math.min(1,p.x+draggingSticker.dx));s.y=Math.max(0,Math.min(1,p.y+draggingSticker.dy));renderPrint();
});
canvas.addEventListener('pointerup',()=>{draggingSticker=null;});
canvas.addEventListener('pointercancel',()=>{draggingSticker=null;});
$('stickerSize').oninput=()=>{if(selectedSticker>=0){stickers[selectedSticker].size=Number($('stickerSize').value);renderPrint();}};
$('removeSticker').onclick=()=>{if(selectedSticker>=0){stickers.splice(selectedSticker,1);selectSticker(-1);renderPrint();}};

/* Local-only recovery checkpoint before exporting. Safari may reload a
   page when returning from a blob document or native download viewer. */
const recoveryPointer = 'still-export-recovery:' + location.pathname;
const recoveryFallback = recoveryPointer + ':fallback';
const recoveryLifetime = 24 * 60 * 60 * 1000;
let previewURL = null, previewDialog = null, previewReturnFocus = null;

function openRecoveryDB() {
    return new Promise((resolve,reject) => {
        if (!window.indexedDB) return reject(new Error('Local recovery storage unavailable'));
        const request=indexedDB.open('still-studio-recovery',1);
        let settled=false;
        const timeout=setTimeout(()=>finish(new Error('Local recovery storage timed out')),2500);
        function finish(error,db) {
            if(settled){db?.close();return;}
            settled=true;clearTimeout(timeout);
            if(error)reject(error);else resolve(db);
        }
        request.onupgradeneeded=()=>{
            const db=request.result;
            if(!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions',{keyPath:'id'});
        };
        request.onsuccess=()=>finish(null,request.result);
        request.onerror=()=>finish(request.error || new Error('Local recovery storage error'));
        request.onblocked=()=>finish(new Error('Local recovery storage is blocked'));
    });
}

async function recoveryOperation(mode, action) {
    const db=await openRecoveryDB();
    try {
        return await new Promise((resolve,reject)=>{
            const tx=db.transaction('sessions',mode), store=tx.objectStore('sessions');
            let result;
            const timeout=setTimeout(()=>{try{tx.abort();}catch{}reject(new Error('Local recovery operation timed out'));},4000);
            const request=action(store);
            if(request) request.onsuccess=()=>{result=request.result;};
            tx.oncomplete=()=>{clearTimeout(timeout);resolve(result);};
            tx.onerror=()=>{clearTimeout(timeout);reject(tx.error);};
            tx.onabort=()=>{clearTimeout(timeout);reject(tx.error || new Error('Local recovery cancelled'));};
        });
    } finally { db.close(); }
}

const recoverySettings = ['timer','filter','framing','facing','mirror','sound','brightness','contrast','pattern','borderWidth','caption','font','dateStyle'];

function snapshotSession(id) {
    return {
        id, expiresAt:Date.now()+recoveryLifetime,
        layout:layout.id, orientation, frame, ink,
        photos:photos.map(photo=>photo?.src || null),
        stickers:stickers.map(sticker=>({...sticker})),
        overlayData,
        settings:Object.fromEntries(recoverySettings.map(key=>{
            const el=$(key);return [key,el.type==='checkbox'?el.checked:el.value];
        }))
    };
}

async function saveRecovery() {
    try {
        let id=sessionStorage.getItem(recoveryPointer);
        if(!id) {
            id=typeof crypto.randomUUID==='function'?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2);
            sessionStorage.setItem(recoveryPointer,id);
        }
        const snapshot=snapshotSession(id);
        try {
            // Use IndexedDB rather than localStorage to avoid small data quotas.
            await recoveryOperation('readwrite',store=>store.put(snapshot));
            sessionStorage.removeItem(recoveryFallback);
            // Best-effort cleanup of expired checkpoints.
            recoveryOperation('readwrite',store=>{
                const cursor=store.openCursor();
                cursor.onsuccess=()=>{
                    const row=cursor.result;
                    if(row){if(row.value.expiresAt<Date.now())row.delete();row.continue();}
                };
            }).catch(()=>{});
        } catch {
            // Private browsing can block IndexedDB. Try tab-scoped storage too.
            sessionStorage.setItem(recoveryFallback,JSON.stringify(snapshot));
        }
        return true;
    } catch {
        clearRecovery();
        return false;
    }
}

function clearRecovery() {
    try {
        const id=sessionStorage.getItem(recoveryPointer);
        sessionStorage.removeItem(recoveryPointer);
        sessionStorage.removeItem(recoveryFallback);
        if(id) recoveryOperation('readwrite',store=>store.delete(id)).catch(()=>{});
    } catch {}
}

async function restoreRecovery() {
    let id;
    try { id=sessionStorage.getItem(recoveryPointer); } catch {return;}
    if(!id)return;
    exporting=true;updateControls();$('enter').disabled=true;$('layoutNext').disabled=true;
    let recovered=false;
    try {
        let saved=null;
        const fallback=sessionStorage.getItem(recoveryFallback);
        if(fallback) saved=JSON.parse(fallback);
        if(!saved || saved.id!==id) saved=await recoveryOperation('readonly',store=>store.get(id));
        if(!saved || saved.expiresAt<Date.now()) {clearRecovery();return;}
        const chosen=layouts.find(item=>item.id===saved.layout);
        if(!chosen || !Array.isArray(saved.photos) || saved.photos.length!==chosen.count) {clearRecovery();return;}
        const restored=await Promise.all(saved.photos.map(async src=>{
            if(!src)return null;
            try{return {src,image:await loadImage(src)};}catch{return null;}
        }));
        if(!restored.some(Boolean)){clearRecovery();return;}
        layout=chosen;photos=restored;
        frame=colours.some(c=>c[0]===saved.frame)?saved.frame:colours[0][0];
        ink=colours.find(c=>c[0]===frame)[1];
        stickers=Array.isArray(saved.stickers)?saved.stickers:[];
        selectSticker(-1);
        document.querySelectorAll('.swatch').forEach((button,index)=>{
            const active=colours[index][0]===frame;
            button.classList.toggle('active',active);button.setAttribute('aria-pressed',active);
        });
        for(const key of recoverySettings){
            if(!Object.prototype.hasOwnProperty.call(saved.settings||{},key))continue;
            const el=$(key);
            if(el.type==='checkbox') el.checked=Boolean(saved.settings[key]);
            else el.value=saved.settings[key];
        }
        overlay=overlayData=null;
        if(saved.overlayData){
            try {overlay=await loadImage(saved.overlayData);overlayData=saved.overlayData;}catch{}
        }
        $('removeFrame').hidden=!overlay;
        exporting=false;
        setOrientation(saved.orientation);
        setStep(3);
        recovered=true;
    }catch(error){console.warn('Could not restore local photo session',error);}
    finally{
        exporting=false;$('enter').disabled=false;$('layoutNext').disabled=false;updateControls();
        if(recovered)$('downloadHint').textContent='Your photo session was restored.';
    }
}

function closeExportPreview() {
    if(!previewDialog)return;
    // Keep the blob alive briefly in case Safari opens its native save sheet.
    const oldURL=previewURL;
    previewDialog.remove();previewDialog=null;previewURL=null;
    document.body.classList.remove('export-preview-open');
    document.removeEventListener('keydown',previewKeydown);
    if(oldURL)setTimeout(()=>URL.revokeObjectURL(oldURL),120000);
    previewReturnFocus?.focus();
}
function previewKeydown(event) {
    if(event.key==='Escape'){event.preventDefault();closeExportPreview();return;}
    if(event.key!=='Tab'||!previewDialog)return;
    const focusable=[...previewDialog.querySelectorAll('button:not([hidden]), a[href]')];
    if(!focusable.length)return;
    const first=focusable[0],last=focusable[focusable.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
}

function showExportPreview(blob,name,kind,recovered) {
    closeExportPreview();
    previewReturnFocus=document.activeElement;
    previewURL=URL.createObjectURL(blob);
    const dialog=document.createElement('div');
    dialog.className='export-preview';
    dialog.setAttribute('role','dialog');
    dialog.setAttribute('aria-modal','true');
    dialog.setAttribute('aria-label',kind==='gif'?'Animated GIF preview':'Photo strip preview');
    const panel=document.createElement('section');panel.className='export-preview-panel';
    const header=document.createElement('div');header.className='export-preview-header';
    const title=document.createElement('h2');title.textContent=kind==='gif'?'Your animated GIF':'Your photo strip';
    const close=document.createElement('button');close.type='button';close.className='secondary';close.textContent='Close';close.onclick=closeExportPreview;
    header.append(title,close);
    const image=document.createElement('img');image.src=previewURL;image.alt=kind==='gif'?'Animated slideshow of your photos':'Your completed photo strip';image.className='export-preview-image';
    const actions=document.createElement('div');actions.className='export-preview-actions';
    const save=document.createElement('a');save.className='primary';save.href=previewURL;
    save.download=name;save.target='_blank';save.rel='noopener';save.textContent=kind==='gif'?'Download GIF':'Download PNG';
    actions.append(save);
    try {
        const file=new File([blob],name,{type:blob.type});
        if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
            const share=document.createElement('button');share.type='button';share.className='secondary';share.textContent='Share / Save';
            share.onclick=async()=>{
                try{await navigator.share({files:[file],title:'Still Studio'});}
                catch(error){if(error.name!=='AbortError')note.textContent='Sharing is unavailable. Use Download instead.';}
            };
            actions.append(share);
        }
    }catch{}
    const note=document.createElement('p');note.className='fine';
    note.textContent=recovered?'Close this preview to return to your photos. Your session is saved temporarily on this device.':'Close this preview to keep your photos. Your browser blocked recovery storage, so avoid leaving this page.';
    panel.append(header,image,actions,note);dialog.append(panel);
    dialog.onclick=event=>{if(event.target===dialog)closeExportPreview();};
    previewDialog=dialog;document.body.append(dialog);document.body.classList.add('export-preview-open');
    document.addEventListener('keydown',previewKeydown);close.focus();
}
$('save').onclick=async()=>{
    if(!filled()||busy())return;
    exporting=true;updateControls();
    try{
        const output=document.createElement('canvas');paintPrint(output,layout,photos,true,false);
        const blob=await new Promise(resolve=>output.toBlob(resolve,'image/png'));
        if(!blob)throw Error('Could not create PNG');
        const checkpoint=await saveRecovery();
        exporting=false;setStep(4);showExportPreview(blob,'still-photobooth.png','png',checkpoint);
    }catch(error){$('downloadHint').textContent=error.message;}
    finally{exporting=false;updateControls();}
};
$('gif').onclick=async()=>{
    if(filled()<2||busy())return;
    exporting=true;updateControls();$('downloadHint').textContent='Creating your animated GIF…';
    try{
        await sleep(50);
        const frames=[],previewLayout={count:1,cols:1};
        for(const photo of photos.filter(Boolean)){
            const full=document.createElement('canvas');paintPrint(full,previewLayout,[photo],false,false);
            // Use the full 800px print canvas for a sharper animated photo.
            const ctx=full.getContext('2d');
            frames.push({width:full.width,height:full.height,pixels:ctx.getImageData(0,0,full.width,full.height).data});
        }
        const result=await encodeStillGif(frames,75,(index,total)=>{
            $('downloadHint').textContent='Creating high-quality GIF… '+index+' / '+total;
        });
        const checkpoint=await saveRecovery();
        exporting=false;setStep(4);showExportPreview(result,'still-photobooth.gif','gif',checkpoint);
    }catch(error){$('downloadHint').textContent='Could not create GIF: '+error.message;}
    finally{exporting=false;updateControls();}
};

updateLayoutOptions();applyVideoStyle();setOrientation(orientation);setStep(0);
restoreRecovery();
