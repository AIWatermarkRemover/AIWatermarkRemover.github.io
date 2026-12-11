const uploadArea = document.getElementById('uploadArea');
const selectFileBtn = document.getElementById('selectFileBtn');
const fileInput = document.getElementById('fileInput');
const editorContainer = document.getElementById('editorContainer');
const canvas = document.getElementById('imageCanvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

const brushSizeInput = document.getElementById('brushSize');
const brushVal = document.getElementById('brushVal');
const removeBtn = document.getElementById('removeBtn');
const autoCornerBtn = document.getElementById('autoCornerBtn');
const undoBtn = document.getElementById('undoBtn');
const downloadBtn = document.getElementById('downloadBtn');
const newBtn = document.getElementById('newBtn');

// Offscreen canvases for original image & mask
const origCanvas = document.createElement('canvas');
const origCtx = origCanvas.getContext('2d', { willReadFrequently: true });

const maskCanvas = document.createElement('canvas');
const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });

let isDrawing = false;
let brushSize = 24;
let originalImageObj = null;

brushSizeInput.addEventListener('input', (e) => {
    brushSize = parseInt(e.target.value, 10);
    brushVal.textContent = brushSize + 'px';
});

// Click & Keyboard trigger for upload box
selectFileBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.click();
});

uploadArea.addEventListener('click', () => {
    fileInput.click();
});

uploadArea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
    }
});

// Drag & Drop handlers
uploadArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadArea.classList.add('dragover');
});

uploadArea.addEventListener('dragleave', () => {
    uploadArea.classList.remove('dragover');
});

uploadArea.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadArea.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
        loadImage(e.dataTransfer.files[0]);
    }
});

fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) {
        loadImage(e.target.files[0]);
    }
});

function loadImage(file) {
    if (!file.type.startsWith('image/')) {
        alert('Please upload a valid image file (JPG, PNG, or WebP).');
        return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
            originalImageObj = img;
            resetCanvasWithImage(img);
            uploadArea.style.display = 'none';
            editorContainer.style.display = 'flex';
        };
        img.src = event.target.result;
    };
    reader.readAsDataURL(file);
}

function resetCanvasWithImage(img) {
    canvas.width = origCanvas.width = maskCanvas.width = img.width;
    canvas.height = origCanvas.height = maskCanvas.height = img.height;

    origCtx.drawImage(img, 0, 0);
    ctx.drawImage(img, 0, 0);
    maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
}

function getCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;

    return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY
    };
}

function startDraw(e) {
    isDrawing = true;
    draw(e);
}

function endDraw() {
    isDrawing = false;
    maskCtx.beginPath();
}

function draw(e) {
    if (!isDrawing) return;
    e.preventDefault();
    const { x, y } = getCoords(e);

    const dynamicRadius = (brushSize / 2) * (canvas.width / canvas.getBoundingClientRect().width);

    maskCtx.fillStyle = 'rgba(255, 0, 0, 1)';
    maskCtx.beginPath();
    maskCtx.arc(x, y, Math.max(4, dynamicRadius), 0, Math.PI * 2);
    maskCtx.fill();

    renderOverlay();
}

function renderOverlay() {
    ctx.drawImage(origCanvas, 0, 0);
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.drawImage(maskCanvas, 0, 0);
    ctx.restore();
}

canvas.addEventListener('mousedown', startDraw);
canvas.addEventListener('mousemove', draw);
window.addEventListener('mouseup', endDraw);

canvas.addEventListener('touchstart', startDraw, { passive: false });
canvas.addEventListener('touchmove', draw, { passive: false });
window.addEventListener('touchend', endDraw);

// Pixel-Diffusion Inpainting Engine
function runInpainting() {
    const width = canvas.width;
    const height = canvas.height;

    const imgData = origCtx.getImageData(0, 0, width, height);
    const maskData = maskCtx.getImageData(0, 0, width, height);

    const pixels = imgData.data;
    const mask = maskData.data;

    let isMasked = new Uint8Array(width * height);
    let hasMask = false;

    for (let i = 0; i < width * height; i++) {
        if (mask[i * 4 + 3] > 50) {
            isMasked[i] = 1;
            hasMask = true;
        }
    }

    if (!hasMask) {
        alert('Please highlight the watermark area with the brush first!');
        return;
    }

    let remaining = true;
    let maxIterations = 350;

    while (remaining && maxIterations-- > 0) {
        remaining = false;
        const nextMasked = new Uint8Array(isMasked);
        const updates = [];

        for (let y = 1; y < height - 1; y++) {
            for (let x = 1; x < width - 1; x++) {
                const idx = y * width + x;
                if (isMasked[idx] === 1) {
                    let r = 0, g = 0, b = 0, count = 0;

                    for (let dy = -1; dy <= 1; dy++) {
                        for (let dx = -1; dx <= 1; dx++) {
                            if (dx === 0 && dy === 0) continue;
                            const nIdx = (y + dy) * width + (x + dx);
                            if (isMasked[nIdx] === 0) {
                                const pIdx = nIdx * 4;
                                r += pixels[pIdx];
                                g += pixels[pIdx + 1];
                                b += pixels[pIdx + 2];
                                count++;
                            }
                        }
                    }

                    if (count > 0) {
                        updates.push({
                            idx: idx,
                            r: Math.round(r / count),
                            g: Math.round(g / count),
                            b: Math.round(b / count)
                        });
                        nextMasked[idx] = 0;
                    } else {
                        remaining = true;
                    }
                }
            }
        }

        for (let u of updates) {
            const pIdx = u.idx * 4;
            pixels[pIdx] = u.r;
            pixels[pIdx + 1] = u.g;
            pixels[pIdx + 2] = u.b;
        }

        isMasked = nextMasked;
    }

    origCtx.putImageData(imgData, 0, 0);
    ctx.putImageData(imgData, 0, 0);
    maskCtx.clearRect(0, 0, width, height);
}

removeBtn.addEventListener('click', runInpainting);

// 1-Click Auto Corner Watermark Removal
autoCornerBtn.addEventListener('click', () => {
    const w = canvas.width;
    const h = canvas.height;
    const boxSize = Math.max(45, Math.round(Math.min(w, h) * 0.085));
    const margin = Math.max(8, Math.round(Math.min(w, h) * 0.015));

    maskCtx.fillStyle = 'rgba(255, 0, 0, 1)';
    maskCtx.fillRect(w - boxSize - margin, h - boxSize - margin, boxSize + margin, boxSize + margin);
    runInpainting();
});

// Reset to original uploaded image
undoBtn.addEventListener('click', () => {
    if (originalImageObj) {
        resetCanvasWithImage(originalImageObj);
    }
});

// Download processed PNG image
downloadBtn.addEventListener('click', () => {
    const link = document.createElement('a');
    link.download = 'ai-watermark-remover-clean.png';
    link.href = origCanvas.toDataURL('image/png');
    link.click();
});

// Upload new image
newBtn.addEventListener('click', () => {
    fileInput.value = '';
    originalImageObj = null;
    editorContainer.style.display = 'none';
    uploadArea.style.display = 'block';
});
