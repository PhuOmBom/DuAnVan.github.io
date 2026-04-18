// ===== DATABASE (IndexedDB) =====
const DB_NAME = 'PresenterDB';
const DB_VERSION = 1;
const STORE_NAME = 'mediaFiles';
let db = null;

function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (e) => {
            db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
        };
        request.onsuccess = (e) => {
            db = e.target.result;
            resolve();
        };
        request.onerror = (e) => {
            console.error("IndexedDB Error", e);
            resolve(); // Continue even if DB fails
        };
    });
}

async function saveMediaToDB(type, id, file, name) {
    if (!db) return;
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put({ id, type, name, data: file });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function deleteMediaFromDB(id) {
    if (!db) return;
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function loadMediaFromDB() {
    if (!db) return [];
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => resolve([]);
    });
}

// ===== STATE =====
const state = {
    videos: [],       // {id, name, url, file, fadeIn, fadeOut, volume, isImage, trimStart, trimEnd}
    bgm: [],          // {id, name, url, file}
    sfx: [],          // {id, name, url, file}
    vfx: [],          // {id, name, url, file}
    currentVideo: -1,
    currentBgm: -1,
    sidebarOpen: true,
    isVideoBlackout: false,
    isBgmBlackout: false,
    keybinds: {
        videoPrev: 'ArrowLeft',
        videoNext: 'ArrowRight',
        toggleSidebar: 'Tab',
        fullscreen: 'KeyF',
        playPause: 'Space',
    }
};

// Default keybinds for BGM/SFX/VFX
const DEFAULT_BGM_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'];
const DEFAULT_SFX_KEYS = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO'];
const DEFAULT_VFX_KEYS = ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period'];

// ===== DOM REFS =====
const $ = s => document.querySelector(s);
const mainVideo = $('#main-video');
const placeholder = $('#video-placeholder');
const bgmAudio = $('#bgm-audio');
const sidebar = $('#sidebar');
const toggleBtn = $('#toggle-sidebar');
const videoInput = $('#video-input');
const bgmInput = $('#bgm-input');
const sfxInput = $('#sfx-input');
const vfxInput = $('#vfx-input');
const videoList = $('#video-list');
const bgmList = $('#bgm-list');
const sfxList = $('#sfx-list');
const vfxList = $('#vfx-list');
const videoCount = $('#video-count');
const bgmCount = $('#bgm-count');
const sfxCount = $('#sfx-count');
const vfxCount = $('#vfx-count');
const bgmKeybinds = $('#bgm-keybinds');
const sfxKeybinds = $('#sfx-keybinds');
const vfxKeybinds = $('#vfx-keybinds');

const bgmVolume = $('#bgm-volume');
const sfxVolume = $('#sfx-volume');
const vfxDuration = $('#vfx-duration');
const vfxContainer = $('#vfx-container');
const modal = $('#keybind-modal');
const modalAction = $('#keybind-modal-action');
const modalKey = $('#keybind-modal-key');
const modalCancel = $('#keybind-cancel');
const resetBtn = $('#reset-keybinds');
const mainImage = $('#main-image');

// Video Editor DOM
const videoEditorModal = $('#video-editor-modal');
const videoEditorFilename = $('#video-editor-filename');
const videoFadeInInp = $('#video-fade-in');
const videoFadeOutInp = $('#video-fade-out');
const videoItemVolume = $('#video-item-volume');
const videoItemVolumeVal = $('#video-item-volume-val');
let videoEditorIndex = -1;

// Video settings persistence
function saveVideoSettings() {
    const settings = state.videos.map(v => ({ id: v.id, fadeIn: v.fadeIn, fadeOut: v.fadeOut, volume: v.volume, trimStart: v.trimStart, trimEnd: v.trimEnd }));
    try { localStorage.setItem('vp_video_settings', JSON.stringify(settings)); } catch (e) { }
}
function loadVideoSettings() {
    try {
        const saved = localStorage.getItem('vp_video_settings');
        return saved ? JSON.parse(saved) : [];
    } catch (e) { return []; }
}
function applyVideoSettings() {
    const settings = loadVideoSettings();
    settings.forEach(s => {
        const v = state.videos.find(v => v.id === s.id);
        if (v) { v.fadeIn = s.fadeIn; v.fadeOut = s.fadeOut; v.volume = s.volume; v.trimStart = s.trimStart; v.trimEnd = s.trimEnd; }
    });
}

// Editor DOM
const editorModal = $('#audio-editor-modal');
const canvas = $('#waveform-canvas');
const ctx = canvas.getContext('2d');
const playhead = $('#playhead');
const trimStartInp = $('#trim-start');
const trimEndInp = $('#trim-end');
const fadeInInp = $('#fade-in');
const fadeOutInp = $('#fade-out');
const fadeInVal = $('#fade-in-val');
const fadeOutVal = $('#fade-out-val');
const editorPlay = $('#editor-play');
const editorStop = $('#editor-stop');
const editorTime = $('#editor-time');

// ===== AUDIO CONTEXT & EDITOR STATE =====
let actx = null;
const editor = {
    mediaType: null,
    mediaIndex: -1,
    buffer: null,
    source: null,
    isPlaying: false,
    startTime: 0,
    startOffset: 0,
    duration: 0,
    trimStart: 0,
    trimEnd: 0,
    animFrame: null
};

// ===== INIT =====
async function init() {
    loadKeybinds();

    // Load Data
    try {
        if (window.PROJECT_DATA) {
            // Load from data.js
            state.videos = window.PROJECT_DATA.videos || [];
            state.bgm = window.PROJECT_DATA.bgm || [];
            state.sfx = window.PROJECT_DATA.sfx || [];
            state.vfx = window.PROJECT_DATA.vfx || [];
            if (window.PROJECT_DATA.keybinds) {
                state.keybinds = window.PROJECT_DATA.keybinds;
            }
            applyVideoSettings();
        } else {
            // Load from IndexedDB
            await initDB();
            const storedMedia = await loadMediaFromDB();
            storedMedia.forEach(item => {
                const url = URL.createObjectURL(item.data);
                const entry = { id: item.id, name: item.name, url, file: item.data };
                if (item.type === 'video') {
                    entry.fadeIn = 0.5;
                    entry.fadeOut = 0.5;
                    entry.volume = 1;
                    entry.trimStart = 0;
                    entry.trimEnd = 0;
                    entry.isImage = item.data.type ? item.data.type.startsWith('image/') : /\.(png|jpg|jpeg|gif|webp|bmp|svg)$/i.test(item.name);
                    state.videos.push(entry);
                }
                else if (item.type === 'bgm') state.bgm.push(entry);
                else if (item.type === 'sfx') state.sfx.push(entry);
                else if (item.type === 'vfx') state.vfx.push(entry);
            });
            applyVideoSettings();
        }

        // Ensure default keybinds for loaded media
        state.bgm.forEach((_, i) => {
            if (!state.keybinds['bgm_' + i]) state.keybinds['bgm_' + i] = DEFAULT_BGM_KEYS[i] || '';
        });
        state.sfx.forEach((_, i) => {
            if (!state.keybinds['sfx_' + i]) state.keybinds['sfx_' + i] = DEFAULT_SFX_KEYS[i] || '';
        });
        state.vfx.forEach((_, i) => {
            if (!state.keybinds['vfx_' + i]) state.keybinds['vfx_' + i] = DEFAULT_VFX_KEYS[i] || '';
        });
    } catch (e) {
        console.error("Failed to load saved media", e);
    }

    toggleSidebar(true);
    bindEvents();
    renderAll();
}

// ===== SIDEBAR =====
function toggleSidebar(open) {
    if (open === undefined) open = !state.sidebarOpen;
    state.sidebarOpen = open;
    sidebar.classList.toggle('open', open);
    toggleBtn.classList.toggle('shifted', open);
    $('#video-stage').classList.toggle('with-sidebar', open);
}

// ===== FILE INPUT =====
async function handleFiles(files, type) {
    const arr = Array.from(files);
    for (let file of arr) {
        const id = type + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const url = URL.createObjectURL(file);
        const entry = { id, name: file.name, url, file };

        await saveMediaToDB(type, id, file, file.name);

        if (type === 'video') {
            entry.fadeIn = 0.5;
            entry.fadeOut = 0.5;
            entry.volume = 1;
            entry.trimStart = 0;
            entry.trimEnd = 0;
            entry.isImage = file.type.startsWith('image/');
            state.videos.push(entry);
            if (state.currentVideo === -1) playVideo(0);
        } else if (type === 'bgm') {
            state.bgm.push(entry);
            const idx = state.bgm.length - 1;
            if (!state.keybinds['bgm_' + idx]) {
                state.keybinds['bgm_' + idx] = DEFAULT_BGM_KEYS[idx] || '';
            }
        } else if (type === 'sfx') {
            state.sfx.push(entry);
            const idx = state.sfx.length - 1;
            if (!state.keybinds['sfx_' + idx]) {
                state.keybinds['sfx_' + idx] = DEFAULT_SFX_KEYS[idx] || '';
            }
        } else if (type === 'vfx') {
            state.vfx.push(entry);
            const idx = state.vfx.length - 1;
            if (!state.keybinds['vfx_' + idx]) {
                state.keybinds['vfx_' + idx] = DEFAULT_VFX_KEYS[idx] || '';
            }
        }
    }
    saveKeybinds();
    renderAll();
}

// ===== VIDEO PLAYBACK =====
let fadeOutTimer = null;

function cancelPendingFade() {
    if (fadeOutTimer) {
        clearTimeout(fadeOutTimer);
        fadeOutTimer = null;
    }
    // Immediately clean up any in-progress fade
    mainVideo.style.transition = 'none';
    mainImage.style.transition = 'none';
    mainVideo.classList.remove('active');
    mainImage.classList.remove('active');
    mainVideo.style.opacity = '0';
    mainImage.style.opacity = '0';
}

function playVideo(index, skipFadeIn) {
    if (state.videos.length === 0) return;
    cancelPendingFade();
    index = ((index % state.videos.length) + state.videos.length) % state.videos.length;
    state.currentVideo = index;
    state.isVideoBlackout = false;
    const item = state.videos[index];
    const fadeInDur = skipFadeIn ? '0s' : ((item.fadeIn || 0.5) + 's');

    placeholder.style.display = 'none';

    if (item.isImage) {
        mainVideo.pause();
        mainVideo.src = '';
        mainImage.src = item.url;
        mainImage.classList.add('active');
        if (skipFadeIn) {
            mainImage.style.opacity = '1';
        } else {
            requestAnimationFrame(() => {
                mainImage.style.transition = `opacity ${fadeInDur} ease-in-out`;
                mainImage.style.opacity = '1';
            });
        }
    } else {
        mainImage.src = '';
        mainVideo.src = item.url;
        mainVideo.volume = item.volume !== undefined ? item.volume : 1;
        mainVideo.classList.add('active');
        if (skipFadeIn) {
            mainVideo.style.opacity = '1';
        } else {
            requestAnimationFrame(() => {
                mainVideo.style.transition = `opacity ${fadeInDur} ease-in-out`;
                mainVideo.style.opacity = '1';
            });
        }
        // Apply trim: seek to trimStart once loaded
        const trimS = item.trimStart || 0;
        if (trimS > 0) {
            mainVideo.addEventListener('loadedmetadata', () => {
                mainVideo.currentTime = trimS;
            }, { once: true });
        }
        mainVideo.play().catch(() => { });
    }
    renderAll();
}


function fadeOutCurrent(callback) {
    const item = state.videos[state.currentVideo];
    const fadeOutDur = (item && item.fadeOut) || 0.5;
    const el = (item && item.isImage) ? mainImage : mainVideo;
    el.style.transition = `opacity ${fadeOutDur}s ease-in-out`;
    el.style.opacity = '0';
    fadeOutTimer = setTimeout(() => {
        fadeOutTimer = null;
        if (!item.isImage) mainVideo.pause();
        mainVideo.classList.remove('active');
        mainImage.classList.remove('active');
        if (callback) callback();
    }, fadeOutDur * 1000);
}

function nextVideo() {
    if (state.videos.length === 0) return;
    if (!state.isVideoBlackout && state.currentVideo !== -1) {
        if (fadeOutTimer) {
            // Already fading out (rapid press) — skip fade, go directly to next
            cancelPendingFade();
            state.isVideoBlackout = false;
            playVideo(state.currentVideo + 1, true);
        } else {
            state.isVideoBlackout = true;
            fadeOutCurrent(() => renderAll());
        }
    } else {
        state.isVideoBlackout = false;
        playVideo(state.currentVideo + 1);
    }
}

function prevVideo() {
    if (state.videos.length === 0) return;
    if (!state.isVideoBlackout && state.currentVideo !== -1) {
        if (fadeOutTimer) {
            cancelPendingFade();
            state.isVideoBlackout = false;
            playVideo(state.currentVideo - 1, true);
        } else {
            state.isVideoBlackout = true;
            fadeOutCurrent(() => renderAll());
        }
    } else {
        state.isVideoBlackout = false;
        playVideo(state.currentVideo - 1);
    }
}

mainVideo.addEventListener('ended', () => {
    if (state.videos.length > 1) {
        state.isVideoBlackout = false;
        playVideo(state.currentVideo + 1);
    }
});

// Enforce trimEnd during playback
mainVideo.addEventListener('timeupdate', () => {
    if (state.currentVideo < 0 || state.currentVideo >= state.videos.length) return;
    const item = state.videos[state.currentVideo];
    if (!item || item.isImage) return;
    const trimEnd = item.trimEnd;
    if (trimEnd && trimEnd > 0 && mainVideo.currentTime >= trimEnd) {
        mainVideo.pause();
        // Treat as ended - auto advance
        if (state.videos.length > 1) {
            state.isVideoBlackout = false;
            playVideo(state.currentVideo + 1);
        }
    }
});

// ===== VIDEO EDITOR =====
const videoPreview = $('#video-preview');
const videoTrimStartInp = $('#video-trim-start');
const videoTrimEndInp = $('#video-trim-end');
const videoProgressBar = $('#video-progress-bar');
const videoProgressFill = $('#video-progress-fill');
const trimMarkerStart = $('#trim-marker-start');
const trimMarkerEnd = $('#trim-marker-end');
const trimRegion = $('#trim-region');
const previewPlay = $('#preview-play');
const previewStop = $('#preview-stop');
const previewTime = $('#preview-time');
const videoTrimSection = $('#video-trim-section');
const videoNameInp = $('#video-name-input');
let previewAnimFrame = null;

function formatTime(s) {
    if (!s || isNaN(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return m + ':' + (sec < 10 ? '0' : '') + sec;
}

function openVideoEditor(index) {
    const item = state.videos[index];
    if (!item) return;
    videoEditorIndex = index;
    videoEditorFilename.textContent = item.name;
    videoNameInp.value = item.name;
    videoFadeInInp.value = item.fadeIn || 0.5;
    videoFadeOutInp.value = item.fadeOut || 0.5;

    if (item.isImage) {
        $('#video-volume-group').style.display = 'none';
        videoTrimSection.style.display = 'none';
    } else {
        $('#video-volume-group').style.display = '';
        videoItemVolume.value = item.volume !== undefined ? item.volume : 1;
        videoItemVolumeVal.textContent = Math.round((item.volume !== undefined ? item.volume : 1) * 100) + '%';
        videoTrimSection.style.display = '';

        // Load preview
        videoPreview.src = item.url;
        videoPreview.currentTime = 0;
        videoPreview.addEventListener('loadedmetadata', onPreviewLoaded, { once: true });
    }
    videoEditorModal.classList.remove('hidden');
}

function onPreviewLoaded() {
    const item = state.videos[videoEditorIndex];
    const dur = videoPreview.duration;

    const ts = item.trimStart || 0;
    const te = (item.trimEnd && item.trimEnd > 0) ? item.trimEnd : dur;

    videoTrimStartInp.value = ts.toFixed(1);
    videoTrimStartInp.max = dur;
    videoTrimEndInp.value = te.toFixed(1);
    videoTrimEndInp.max = dur;

    videoPreview.currentTime = ts;
    updateTrimMarkers(dur, ts, te);
    updatePreviewTime();
}

function updateTrimMarkers(dur, ts, te) {
    if (!dur || dur === 0) return;
    const startPct = (ts / dur) * 100;
    const endPct = (te / dur) * 100;
    trimMarkerStart.style.left = startPct + '%';
    trimMarkerEnd.style.left = endPct + '%';
    trimMarkerEnd.style.right = 'auto';
    trimMarkerEnd.style.transform = 'translateX(-50%)';
    trimMarkerStart.style.transform = 'translateX(-50%)';
    trimRegion.style.left = startPct + '%';
    trimRegion.style.width = (endPct - startPct) + '%';
}

function updatePreviewTime() {
    const ct = videoPreview.currentTime || 0;
    const dur = videoPreview.duration || 0;
    previewTime.textContent = formatTime(ct) + ' / ' + formatTime(dur);
    if (dur > 0) {
        videoProgressFill.style.width = (ct / dur * 100) + '%';
    }
}

function previewTick() {
    updatePreviewTime();
    if (!videoPreview.paused) {
        const te = parseFloat(videoTrimEndInp.value) || videoPreview.duration;
        if (videoPreview.currentTime >= te) {
            videoPreview.pause();
            videoPreview.currentTime = te;
            previewPlay.querySelector('.material-icons-round').textContent = 'play_arrow';
        }
        previewAnimFrame = requestAnimationFrame(previewTick);
    }
}

previewPlay.addEventListener('click', () => {
    if (videoPreview.paused) {
        const ts = parseFloat(videoTrimStartInp.value) || 0;
        const te = parseFloat(videoTrimEndInp.value) || videoPreview.duration;
        if (videoPreview.currentTime < ts || videoPreview.currentTime >= te) {
            videoPreview.currentTime = ts;
        }
        videoPreview.play();
        previewPlay.querySelector('.material-icons-round').textContent = 'pause';
        previewTick();
    } else {
        videoPreview.pause();
        previewPlay.querySelector('.material-icons-round').textContent = 'play_arrow';
        cancelAnimationFrame(previewAnimFrame);
    }
});

previewStop.addEventListener('click', () => {
    videoPreview.pause();
    videoPreview.currentTime = parseFloat(videoTrimStartInp.value) || 0;
    previewPlay.querySelector('.material-icons-round').textContent = 'play_arrow';
    cancelAnimationFrame(previewAnimFrame);
    updatePreviewTime();
});

// Click on progress bar to seek
videoProgressBar.addEventListener('click', (e) => {
    const rect = videoProgressBar.getBoundingClientRect();
    const pct = (e.clientX - rect.left) / rect.width;
    videoPreview.currentTime = pct * videoPreview.duration;
    updatePreviewTime();
});

// Drag trim markers
let draggingTrimMarker = null;
trimMarkerStart.addEventListener('mousedown', (e) => { e.stopPropagation(); draggingTrimMarker = 'start'; });
trimMarkerEnd.addEventListener('mousedown', (e) => { e.stopPropagation(); draggingTrimMarker = 'end'; });
window.addEventListener('mouseup', () => { draggingTrimMarker = null; });
window.addEventListener('mousemove', (e) => {
    if (!draggingTrimMarker || !videoPreview.duration) return;
    const rect = videoProgressBar.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const time = pct * videoPreview.duration;

    if (draggingTrimMarker === 'start') {
        const endVal = parseFloat(videoTrimEndInp.value) || videoPreview.duration;
        if (time >= endVal - 0.1) return;
        videoTrimStartInp.value = time.toFixed(1);
    } else {
        const startVal = parseFloat(videoTrimStartInp.value) || 0;
        if (time <= startVal + 0.1) return;
        videoTrimEndInp.value = time.toFixed(1);
    }
    updateTrimMarkers(videoPreview.duration, parseFloat(videoTrimStartInp.value), parseFloat(videoTrimEndInp.value));
});

videoTrimStartInp.addEventListener('change', () => {
    let val = parseFloat(videoTrimStartInp.value) || 0;
    const endVal = parseFloat(videoTrimEndInp.value) || videoPreview.duration;
    if (val < 0) val = 0;
    if (val >= endVal) val = endVal - 0.1;
    videoTrimStartInp.value = val.toFixed(1);
    videoPreview.currentTime = val;
    updateTrimMarkers(videoPreview.duration, val, endVal);
    updatePreviewTime();
});

videoTrimEndInp.addEventListener('change', () => {
    let val = parseFloat(videoTrimEndInp.value) || videoPreview.duration;
    const startVal = parseFloat(videoTrimStartInp.value) || 0;
    if (val > videoPreview.duration) val = videoPreview.duration;
    if (val <= startVal) val = startVal + 0.1;
    videoTrimEndInp.value = val.toFixed(1);
    updateTrimMarkers(videoPreview.duration, startVal, val);
});

async function saveVideoEditor() {
    const item = state.videos[videoEditorIndex];
    if (!item) return;

    const newName = videoNameInp.value.trim();
    if (newName && newName !== item.name) {
        item.name = newName;
        if (typeof saveMediaToDB === 'function') {
            await saveMediaToDB('video', item.id, item.file, newName);
        }
        renderAll();
    }

    item.fadeIn = parseFloat(videoFadeInInp.value) || 0.5;
    item.fadeOut = parseFloat(videoFadeOutInp.value) || 0.5;
    if (!item.isImage) {
        item.volume = parseFloat(videoItemVolume.value);
        item.trimStart = parseFloat(videoTrimStartInp.value) || 0;
        item.trimEnd = parseFloat(videoTrimEndInp.value) || 0;
        if (state.currentVideo === videoEditorIndex && !state.isVideoBlackout) {
            mainVideo.volume = item.volume;
        }
    }
    saveVideoSettings();
    closeVideoEditor();
}

function closeVideoEditor() {
    videoPreview.pause();
    videoPreview.src = '';
    cancelAnimationFrame(previewAnimFrame);
    previewPlay.querySelector('.material-icons-round').textContent = 'play_arrow';
    videoEditorModal.classList.add('hidden');
}

$('#video-editor-save').addEventListener('click', saveVideoEditor);
$('#video-editor-cancel').addEventListener('click', closeVideoEditor);
videoItemVolume.addEventListener('input', () => {
    videoItemVolumeVal.textContent = Math.round(videoItemVolume.value * 100) + '%';
});

// ===== BGM PLAYBACK =====
function playBgm(index) {
    if (state.bgm.length === 0) return;
    if (index < 0 || index >= state.bgm.length) return;

    // Nếu đang phát nhạc (và ko ở trạng thái blackout) -> Stop & Blackout
    if (!state.isBgmBlackout && !bgmAudio.paused) {
        state.isBgmBlackout = true;
        bgmAudio.pause();
        renderAll();
        return;
    }

    // Nếu đang tắt nhạc hoặc vừa tắt xong -> Phát bài index
    state.isBgmBlackout = false;
    state.currentBgm = index;
    bgmAudio.src = state.bgm[index].url;
    bgmAudio.volume = parseFloat(bgmVolume.value);
    bgmAudio.play().catch(() => { });
    renderAll();
}

bgmVolume.addEventListener('input', () => {
    bgmAudio.volume = parseFloat(bgmVolume.value);
});

// ===== SFX PLAYBACK =====
const sfxPlayers = [];
function playSfx(index) {
    if (index < 0 || index >= state.sfx.length) return;
    const audio = new Audio(state.sfx[index].url);
    audio.volume = parseFloat(sfxVolume.value);
    audio.play().catch(() => { });
    sfxPlayers.push(audio);
    audio.addEventListener('ended', () => {
        const i = sfxPlayers.indexOf(audio);
        if (i !== -1) sfxPlayers.splice(i, 1);
    });
}

// ===== VFX PLAYBACK =====
function playVfx(index) {
    if (index < 0 || index >= state.vfx.length) return;
    const item = state.vfx[index];
    const img = document.createElement('img');
    img.src = item.url;
    img.className = 'vfx-image';
    const duration = parseFloat(vfxDuration.value) || 2;
    img.style.setProperty('--vfx-duration', duration + 's');

    vfxContainer.appendChild(img);

    setTimeout(() => {
        if (img.parentNode) img.remove();
    }, duration * 1000);
}

// ===== RENDER =====
function renderAll() {
    renderMediaList(videoList, state.videos, 'video', state.currentVideo);
    renderMediaList(bgmList, state.bgm, 'bgm', state.currentBgm);
    renderMediaList(sfxList, state.sfx, 'sfx', -1);
    renderMediaList(vfxList, state.vfx, 'vfx', -1);
    videoCount.textContent = state.videos.length;
    bgmCount.textContent = state.bgm.length;
    sfxCount.textContent = state.sfx.length;
    vfxCount.textContent = state.vfx.length;
    renderDynamicKeybinds(bgmKeybinds, state.bgm, 'bgm', 'Nhạc nền');
    renderDynamicKeybinds(sfxKeybinds, state.sfx, 'sfx', 'SFX');
    renderDynamicKeybinds(vfxKeybinds, state.vfx, 'vfx', 'VFX');
    renderStaticKeybinds();
}

function renderMediaList(ul, items, type, activeIdx) {
    ul.innerHTML = '';
    items.forEach((item, i) => {
        const li = document.createElement('li');
        // Highlight logic for active
        const isActive = (type === 'video' && i === activeIdx && !state.isVideoBlackout) ||
            (type === 'bgm' && i === activeIdx && !state.isBgmBlackout);

        li.className = 'media-item' + (isActive ? ' active' : '');
        let iconName = type === 'bgm' ? 'music_note' : type === 'sfx' ? 'graphic_eq' : type === 'vfx' ? 'image' : 'play_circle';
        if (type === 'video' && item.isImage) iconName = 'image';

        const editBtnHtml = (type === 'bgm' || type === 'sfx' || type === 'video')
            ? `<button class="edit-btn" title="${type === 'video' ? 'Chỉnh sửa Video' : 'Chỉnh sửa Audio'}"><span class="material-icons-round" style="font-size:16px;">edit</span></button>`
            : '';

        // Drag handle for video items
        const dragHandleHtml = (type === 'video')
            ? `<span class="drag-handle material-icons-round" title="Kéo để sắp xếp">drag_indicator</span>`
            : '';

        li.innerHTML = `
            ${dragHandleHtml}
            <span class="material-icons-round item-icon">${iconName}</span>
            <span class="item-name" title="${item.name}">${item.name}</span>
            ${editBtnHtml}
            <button class="remove-btn" title="Xóa">
                <span class="material-icons-round">close</span>
            </button>
        `;

        // Drag-and-drop for video reordering
        if (type === 'video') {
            li.draggable = true;
            li.dataset.index = i;
            li.addEventListener('dragstart', (e) => {
                li.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', i.toString());
            });
            li.addEventListener('dragend', () => {
                li.classList.remove('dragging');
                ul.querySelectorAll('.media-item').forEach(el => el.classList.remove('drag-over'));
            });
            li.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
            });
            li.addEventListener('dragenter', (e) => {
                e.preventDefault();
                li.classList.add('drag-over');
            });
            li.addEventListener('dragleave', () => {
                li.classList.remove('drag-over');
            });
            li.addEventListener('drop', (e) => {
                e.preventDefault();
                li.classList.remove('drag-over');
                const fromIdx = parseInt(e.dataTransfer.getData('text/plain'));
                const toIdx = i;
                if (fromIdx === toIdx) return;
                reorderVideos(fromIdx, toIdx);
            });
        }

        li.querySelector('.item-name').addEventListener('click', () => {
            if (type === 'video') playVideo(i);
            else if (type === 'bgm') playBgm(i);
            else if (type === 'sfx') playSfx(i);
            else if (type === 'vfx') playVfx(i);
        });

        if (type === 'bgm' || type === 'sfx') {
            li.querySelector('.edit-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                openAudioEditor(type, i);
            });
        } else if (type === 'video') {
            li.querySelector('.edit-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                openVideoEditor(i);
            });
        }

        li.querySelector('.remove-btn').addEventListener('click', async (e) => {
            e.stopPropagation();
            await removeMedia(type, i);
        });
        ul.appendChild(li);
    });
}

function reorderVideos(fromIdx, toIdx) {
    const movedItem = state.videos.splice(fromIdx, 1)[0];
    state.videos.splice(toIdx, 0, movedItem);

    // Update currentVideo to follow the currently-playing video
    if (state.currentVideo === fromIdx) {
        state.currentVideo = toIdx;
    } else if (fromIdx < state.currentVideo && toIdx >= state.currentVideo) {
        state.currentVideo--;
    } else if (fromIdx > state.currentVideo && toIdx <= state.currentVideo) {
        state.currentVideo++;
    }

    saveVideoSettings();
    renderAll();
}

async function removeMedia(type, index) {
    const listName = type === 'video' ? 'videos' : type;
    const item = state[listName][index];
    await deleteMediaFromDB(item.id);
    URL.revokeObjectURL(item.url);
    state[listName].splice(index, 1);

    if (type === 'video') {
        if (state.videos.length === 0) {
            state.currentVideo = -1;
            state.isVideoBlackout = false;
            mainVideo.classList.remove('active');
            mainImage.classList.remove('active');
            mainImage.src = '';
            placeholder.style.display = '';
            mainVideo.src = '';
        } else if (state.currentVideo >= state.videos.length) {
            playVideo(state.videos.length - 1);
        } else if (state.currentVideo === index) {
            playVideo(Math.min(index, state.videos.length - 1));
        }
    } else if (type === 'bgm') {
        reindexKeybinds('bgm', DEFAULT_BGM_KEYS);
        if (state.bgm.length === 0) {
            state.currentBgm = -1;
            state.isBgmBlackout = false;
            bgmAudio.src = '';
        } else if (state.currentBgm >= state.bgm.length) {
            playBgm(state.bgm.length - 1);
        } else if (state.currentBgm === index) {
            playBgm(Math.min(index, state.bgm.length - 1));
        }
    } else if (type === 'sfx') {
        reindexKeybinds('sfx', DEFAULT_SFX_KEYS);
    } else if (type === 'vfx') {
        reindexKeybinds('vfx', DEFAULT_VFX_KEYS);
    }
    saveKeybinds();
    renderAll();
}

function reindexKeybinds(prefix, defaults) {
    Object.keys(state.keybinds).forEach(k => {
        if (k.startsWith(prefix + '_')) delete state.keybinds[k];
    });
    const list = prefix === 'bgm' ? state.bgm : (prefix === 'sfx' ? state.sfx : state.vfx);
    list.forEach((_, i) => {
        state.keybinds[prefix + '_' + i] = defaults[i] || '';
    });
}

function renderDynamicKeybinds(container, items, prefix, label) {
    container.innerHTML = '';
    items.forEach((item, i) => {
        const action = prefix + '_' + i;
        const key = state.keybinds[action] || '—';
        const row = document.createElement('div');
        row.className = 'keybind-row';
        row.innerHTML = `
            <span>${label} ${i + 1}</span>
            <button class="keybind-btn" data-action="${action}">
                <span class="key-label">${formatKey(key)}</span>
            </button>
        `;
        row.querySelector('.keybind-btn').addEventListener('click', () => startKeybindRecord(action));
        container.appendChild(row);
    });
}

function renderStaticKeybinds() {
    document.querySelectorAll('.keybind-btn[data-action]').forEach(btn => {
        const action = btn.dataset.action;
        if (state.keybinds[action] !== undefined) {
            btn.querySelector('.key-label').textContent = formatKey(state.keybinds[action]);
        }
    });
}

// ===== AUDIO EDITOR =====

function initAudioContext() {
    if (!actx) {
        actx = new (window.AudioContext || window.webkitAudioContext)();
    }
}

async function openAudioEditor(type, index) {
    initAudioContext();
    const item = state[type][index];
    editor.mediaType = type;
    editor.mediaIndex = index;
    $('#editor-filename').textContent = item.name;

    // Reset inputs
    fadeInInp.value = 0; fadeOutInp.value = 0;
    fadeInVal.textContent = '0s'; fadeOutVal.textContent = '0s';

    editorModal.classList.remove('hidden');

    try {
        const response = await fetch(item.url);
        const arrayBuffer = await response.arrayBuffer();
        const audioBuffer = await actx.decodeAudioData(arrayBuffer);

        editor.buffer = audioBuffer;
        editor.duration = audioBuffer.duration;
        editor.trimStart = 0;
        editor.trimEnd = editor.duration;

        trimStartInp.value = 0;
        trimStartInp.max = editor.duration;
        trimEndInp.value = editor.duration.toFixed(1);
        trimEndInp.max = editor.duration;

        drawWaveform(audioBuffer);
        updateTrimUI();
        updateTimeDisplay();
    } catch (e) {
        console.error("Error decoding audio", e);
        alert("Không thể tải file âm thanh này để chỉnh sửa.");
        closeEditor();
    }
}

function closeEditor() {
    stopEditorPlay();
    editorModal.classList.add('hidden');
    editor.buffer = null;
}

function updateTrimUI() {
    const leftPct = (editor.trimStart / editor.duration) * 100;
    const rightPct = ((editor.duration - editor.trimEnd) / editor.duration) * 100;

    $('#trim-left-handle').style.left = leftPct + '%';
    $('#trim-right-handle').style.right = rightPct + '%';

    if (!$('.trim-dim-left')) {
        const dimL = document.createElement('div'); dimL.className = 'trim-dim-left';
        const dimR = document.createElement('div'); dimR.className = 'trim-dim-right';
        $('#trim-overlay').appendChild(dimL);
        $('#trim-overlay').appendChild(dimR);
    }
    $('.trim-dim-left').style.width = leftPct + '%';
    $('.trim-dim-right').style.width = rightPct + '%';
}

function drawWaveform(buffer) {
    canvas.width = canvas.parentElement.clientWidth;
    canvas.height = canvas.parentElement.clientHeight;

    const data = buffer.getChannelData(0);
    const step = Math.ceil(data.length / canvas.width);
    const amp = canvas.height / 2;

    ctx.fillStyle = '#161625';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#7c5cfc';
    for (let i = 0; i < canvas.width; i++) {
        let min = 1.0;
        let max = -1.0;
        for (let j = 0; j < step; j++) {
            const datum = data[(i * step) + j];
            if (datum < min) min = datum;
            if (datum > max) max = datum;
        }
        ctx.fillRect(i, (1 + min) * amp, 1, Math.max(1, (max - min) * amp));
    }
}

// Editor Playback
function toggleEditorPlay() {
    if (editor.isPlaying) stopEditorPlay();
    else startEditorPlay();
}

function startEditorPlay() {
    if (!editor.buffer) return;
    initAudioContext();
    if (actx.state === 'suspended') actx.resume();

    editor.source = actx.createBufferSource();
    editor.source.buffer = editor.buffer;

    const gainNode = actx.createGain();
    const fi = parseFloat(fadeInInp.value);
    const fo = parseFloat(fadeOutInp.value);
    const tStart = editor.trimStart;
    const tEnd = editor.trimEnd;
    const tDuration = tEnd - tStart;

    gainNode.gain.setValueAtTime(0, actx.currentTime);
    gainNode.gain.linearRampToValueAtTime(1, actx.currentTime + fi);
    gainNode.gain.setValueAtTime(1, actx.currentTime + Math.max(0, tDuration - fo));
    gainNode.gain.linearRampToValueAtTime(0, actx.currentTime + tDuration);

    editor.source.connect(gainNode);
    gainNode.connect(actx.destination);

    const offset = editor.startOffset || tStart;
    editor.source.start(0, offset, tEnd - offset);

    editor.startTime = actx.currentTime - (offset - tStart);
    editor.isPlaying = true;
    $('#editor-play .material-icons-round').textContent = 'pause';

    editor.source.onended = () => {
        if (editor.isPlaying) stopEditorPlay();
    };

    updatePlayhead();
}

function stopEditorPlay() {
    if (editor.source) {
        editor.source.onended = null;
        editor.source.stop();
        editor.source.disconnect();
    }
    editor.isPlaying = false;
    editor.startOffset = 0;
    $('#editor-play .material-icons-round').textContent = 'play_arrow';
    cancelAnimationFrame(editor.animFrame);
    playhead.style.left = (editor.trimStart / editor.duration * 100) + '%';
}

function updatePlayhead() {
    if (!editor.isPlaying) return;
    const elapsed = actx.currentTime - editor.startTime;
    const currentAudioTime = editor.trimStart + elapsed;

    if (currentAudioTime >= editor.trimEnd) {
        stopEditorPlay();
        return;
    }

    const pct = (currentAudioTime / editor.duration) * 100;
    playhead.style.left = pct + '%';
    editorTime.textContent = `${currentAudioTime.toFixed(1)}s / ${editor.duration.toFixed(1)}s`;

    editor.animFrame = requestAnimationFrame(updatePlayhead);
}

function updateTimeDisplay() {
    if (!editor.isPlaying) {
        editorTime.textContent = `${editor.trimStart.toFixed(1)}s / ${editor.duration.toFixed(1)}s`;
        playhead.style.left = (editor.trimStart / editor.duration * 100) + '%';
    }
}

// Processing & Saving
async function saveEditedAudio() {
    if (!editor.buffer) return;

    const fi = parseFloat(fadeInInp.value);
    const fo = parseFloat(fadeOutInp.value);
    const tStart = editor.trimStart;
    const tEnd = editor.trimEnd;

    const sampleRate = editor.buffer.sampleRate;
    const channels = editor.buffer.numberOfChannels;

    const newFrames = Math.floor((tEnd - tStart) * sampleRate);
    const offlineCtx = new OfflineAudioContext(channels, newFrames, sampleRate);

    const source = offlineCtx.createBufferSource();
    source.buffer = editor.buffer;

    const gainNode = offlineCtx.createGain();
    gainNode.gain.setValueAtTime(0, 0);
    gainNode.gain.linearRampToValueAtTime(1, fi);
    gainNode.gain.setValueAtTime(1, Math.max(0, (tEnd - tStart) - fo));
    gainNode.gain.linearRampToValueAtTime(0, (tEnd - tStart));

    source.connect(gainNode);
    gainNode.connect(offlineCtx.destination);
    source.start(0, tStart, tEnd - tStart);

    const renderedBuffer = await offlineCtx.startRendering();

    // Convert to WAV Blob
    const wavBlob = bufferToWave(renderedBuffer, renderedBuffer.length);
    const newUrl = URL.createObjectURL(wavBlob);

    const oldItem = state[editor.mediaType][editor.mediaIndex];
    URL.revokeObjectURL(oldItem.url);

    // Update State & DB
    oldItem.url = newUrl;
    oldItem.file = wavBlob;
    await saveMediaToDB(editor.mediaType, oldItem.id, wavBlob, oldItem.name);

    closeEditor();

    // Refresh if currently playing BGM
    if (editor.mediaType === 'bgm' && state.currentBgm === editor.mediaIndex && !state.isBgmBlackout) {
        const wasPlaying = !bgmAudio.paused;
        bgmAudio.src = newUrl;
        if (wasPlaying) bgmAudio.play();
    }
}

function bufferToWave(abuffer, len) {
    let numOfChan = abuffer.numberOfChannels,
        length = len * numOfChan * 2 + 44,
        buffer = new ArrayBuffer(length),
        view = new DataView(buffer),
        channels = [], i, sample,
        offset = 0,
        pos = 0;

    setUint32(0x46464952);                         // "RIFF"
    setUint32(length - 8);                         // file length - 8
    setUint32(0x45564157);                         // "WAVE"
    setUint32(0x20746d66);                         // "fmt " chunk
    setUint32(16);                                 // length = 16
    setUint16(1);                                  // PCM
    setUint16(numOfChan);
    setUint32(abuffer.sampleRate);
    setUint32(abuffer.sampleRate * 2 * numOfChan); // byte rate
    setUint16(numOfChan * 2);                      // block-align
    setUint16(16);                                 // 16-bit

    setUint32(0x61746164);                         // "data" - chunk
    setUint32(length - pos - 4);                   // chunk length

    for (i = 0; i < abuffer.numberOfChannels; i++) channels.push(abuffer.getChannelData(i));

    while (pos < length) {
        for (i = 0; i < numOfChan; i++) {
            sample = Math.max(-1, Math.min(1, channels[i][offset]));
            sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767) | 0;
            view.setInt16(pos, sample, true);
            pos += 2;
        }
        offset++;
    }
    return new Blob([buffer], { type: "audio/wav" });

    function setUint16(data) { view.setUint16(pos, data, true); pos += 2; }
    function setUint32(data) { view.setUint32(pos, data, true); pos += 4; }
}

// Editor Event Bindings
editorPlay.addEventListener('click', toggleEditorPlay);
editorStop.addEventListener('click', stopEditorPlay);
$('#editor-cancel').addEventListener('click', closeEditor);
$('#editor-save').addEventListener('click', saveEditedAudio);

trimStartInp.addEventListener('change', (e) => {
    let val = parseFloat(e.target.value);
    if (val < 0) val = 0;
    if (val >= editor.trimEnd) val = editor.trimEnd - 0.1;
    editor.trimStart = val;
    e.target.value = val.toFixed(1);
    updateTrimUI();
    updateTimeDisplay();
});
trimEndInp.addEventListener('change', (e) => {
    let val = parseFloat(e.target.value);
    if (val > editor.duration) val = editor.duration;
    if (val <= editor.trimStart) val = editor.trimStart + 0.1;
    editor.trimEnd = val;
    e.target.value = val.toFixed(1);
    updateTrimUI();
});
fadeInInp.addEventListener('input', (e) => { fadeInVal.textContent = e.target.value + 's'; });
fadeOutInp.addEventListener('input', (e) => { fadeOutVal.textContent = e.target.value + 's'; });

let isDragging = null;
$('#trim-left-handle').addEventListener('mousedown', () => { isDragging = 'left'; });
$('#trim-right-handle').addEventListener('mousedown', () => { isDragging = 'right'; });
window.addEventListener('mouseup', () => { isDragging = null; });
window.addEventListener('mousemove', (e) => {
    if (!isDragging || !editor.buffer) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const pct = x / rect.width;
    const time = pct * editor.duration;

    if (isDragging === 'left') {
        if (time >= editor.trimEnd - 0.1) return;
        editor.trimStart = time;
        trimStartInp.value = time.toFixed(1);
    } else if (isDragging === 'right') {
        if (time <= editor.trimStart + 0.1) return;
        editor.trimEnd = time;
        trimEndInp.value = time.toFixed(1);
    }
    updateTrimUI();
    updateTimeDisplay();
});

// ===== KEYBIND RECORDING =====
let recordingAction = null;

function startKeybindRecord(action) {
    recordingAction = action;
    modal.classList.remove('hidden');
    modalAction.textContent = action;
    modalKey.textContent = '...';
}

function stopKeybindRecord() {
    recordingAction = null;
    modal.classList.add('hidden');
}

modalCancel.addEventListener('click', stopKeybindRecord);

function formatKey(code) {
    if (!code) return '—';
    return code
        .replace('Key', '')
        .replace('Digit', '')
        .replace('Arrow', '⇦⇨⇧⇩'.charAt(['Left', 'Right', 'Up', 'Down'].indexOf(code.replace('Arrow', '')) || 0) ? '' : '')
        .replace('ArrowLeft', '←')
        .replace('ArrowRight', '→')
        .replace('ArrowUp', '↑')
        .replace('ArrowDown', '↓')
        .replace('Space', '⎵ Space')
        .replace('Tab', '⇥ Tab')
        .replace('Numpad', 'Num ')
        .replace('Backquote', '`')
        .replace('Minus', '-')
        .replace('Equal', '=')
        .replace('BracketLeft', '[')
        .replace('BracketRight', ']')
        .replace('Backslash', '\\')
        .replace('Semicolon', ';')
        .replace('Quote', "'")
        .replace('Comma', ',')
        .replace('Period', '.')
        .replace('Slash', '/');
}

// ===== KEYBIND PERSISTENCE =====
function saveKeybinds() {
    try { localStorage.setItem('vp_keybinds', JSON.stringify(state.keybinds)); } catch (e) { }
}
function loadKeybinds() {
    try {
        const saved = localStorage.getItem('vp_keybinds');
        if (saved) Object.assign(state.keybinds, JSON.parse(saved));
    } catch (e) { }
}

resetBtn.addEventListener('click', () => {
    state.keybinds = {
        videoPrev: 'ArrowLeft', videoNext: 'ArrowRight',
        toggleSidebar: 'Tab', fullscreen: 'KeyF', playPause: 'Space',
    };
    state.bgm.forEach((_, i) => state.keybinds['bgm_' + i] = DEFAULT_BGM_KEYS[i] || '');
    state.sfx.forEach((_, i) => state.keybinds['sfx_' + i] = DEFAULT_SFX_KEYS[i] || '');
    state.vfx.forEach((_, i) => state.keybinds['vfx_' + i] = DEFAULT_VFX_KEYS[i] || '');
    saveKeybinds();
    renderAll();
});

// ===== GLOBAL KEY HANDLER =====
document.addEventListener('keydown', (e) => {
    if (recordingAction) {
        e.preventDefault();
        if (e.code === 'Escape') { stopKeybindRecord(); return; }
        state.keybinds[recordingAction] = e.code;
        modalKey.textContent = formatKey(e.code);
        saveKeybinds();
        setTimeout(stopKeybindRecord, 300);
        renderAll();
        return;
    }

    if (!modal.classList.contains('hidden') || !editorModal.classList.contains('hidden') || !videoEditorModal.classList.contains('hidden')) {
        return;
    }

    const code = e.code;
    const actions = state.keybinds;

    if (code === actions.videoPrev) { e.preventDefault(); prevVideo(); }
    else if (code === actions.videoNext) { e.preventDefault(); nextVideo(); }
    else if (code === actions.toggleSidebar) { e.preventDefault(); toggleSidebar(); }
    else if (code === actions.fullscreen) {
        e.preventDefault();
        if (!document.fullscreenElement) document.documentElement.requestFullscreen();
        else document.exitFullscreen();
    }
    else if (code === actions.playPause) {
        e.preventDefault();
        if (mainVideo.paused) mainVideo.play(); else mainVideo.pause();
    }
    else {
        for (let i = 0; i < state.bgm.length; i++) {
            if (code === actions['bgm_' + i]) { e.preventDefault(); playBgm(i); return; }
        }
        for (let i = 0; i < state.sfx.length; i++) {
            if (code === actions['sfx_' + i]) { e.preventDefault(); playSfx(i); return; }
        }
        for (let i = 0; i < state.vfx.length; i++) {
            if (code === actions['vfx_' + i]) { e.preventDefault(); playVfx(i); return; }
        }
    }
});

// ===== EVENT BINDINGS =====
function bindEvents() {
    toggleBtn.addEventListener('click', () => toggleSidebar());

    videoInput.addEventListener('change', (e) => handleFiles(e.target.files, 'video'));
    bgmInput.addEventListener('change', (e) => handleFiles(e.target.files, 'bgm'));
    sfxInput.addEventListener('change', (e) => handleFiles(e.target.files, 'sfx'));
    vfxInput.addEventListener('change', (e) => handleFiles(e.target.files, 'vfx'));

    $('#video-drop').addEventListener('click', () => videoInput.click());
    $('#bgm-drop').addEventListener('click', () => bgmInput.click());
    $('#sfx-drop').addEventListener('click', () => sfxInput.click());
    $('#vfx-drop').addEventListener('click', () => vfxInput.click());

    ['video-drop', 'bgm-drop', 'sfx-drop', 'vfx-drop'].forEach(id => {
        const el = document.getElementById(id);
        const type = id.split('-')[0];
        el.addEventListener('dragover', (e) => { e.preventDefault(); el.style.borderColor = 'var(--accent)'; });
        el.addEventListener('dragleave', () => { el.style.borderColor = ''; });
        el.addEventListener('drop', (e) => {
            e.preventDefault(); el.style.borderColor = '';
            handleFiles(e.dataTransfer.files, type);
        });
    });

    document.querySelectorAll('.keybind-btn[data-action]').forEach(btn => {
        btn.addEventListener('click', () => startKeybindRecord(btn.dataset.action));
    });
}

init();

// ===== LOCAL EXPORT LOGIC =====
const exportLocalBtn = document.getElementById('export-local-project');
if (window.location.protocol !== 'file:') {
    exportLocalBtn.style.display = 'flex';
    exportLocalBtn.addEventListener('click', async () => {
        exportLocalBtn.innerHTML = '<span class="material-icons-round">sync</span> Đang lưu...';
        exportLocalBtn.disabled = true;
        
        try {
            // Test if server is reachable
            await fetch('/');
            
            // 1. Upload blobs
            const lists = ['videos', 'bgm', 'sfx', 'vfx'];
            for (let listName of lists) {
                for (let item of state[listName]) {
                    if (item.file && item.url.startsWith('blob:')) {
                        const safeName = item.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
                        const res = await fetch('/upload?name=' + encodeURIComponent(item.id + '_' + safeName), {
                            method: 'POST',
                            body: item.file
                        });
                        if (res.ok) {
                            const data = await res.json();
                            item.url = data.url;
                            item.file = null; // Don't serialize Blob
                        }
                    }
                }
            }
            
            // 2. Save state
            const configToSave = {
                videos: state.videos.map(v => ({...v, file: null})),
                bgm: state.bgm.map(v => ({...v, file: null})),
                sfx: state.sfx.map(v => ({...v, file: null})),
                vfx: state.vfx.map(v => ({...v, file: null})),
                keybinds: state.keybinds
            };
            
            const saveRes = await fetch('/save', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(configToSave)
            });
            
            if (saveRes.ok) {
                alert('🎉 Đã lưu toàn bộ dự án vào thư mục gốc! Bạn có thể nén cả thư mục này và gửi cho người khác.');
            } else {
                throw new Error('Lỗi khi lưu config');
            }
        } catch (e) {
            console.error(e);
            alert('Có lỗi xảy ra khi lưu! Bạn đã chạy ứng dụng bằng file server.js chưa?');
        }
        
        exportLocalBtn.innerHTML = '<span class="material-icons-round">save_alt</span> Lưu Dự Án Vào Máy';
        exportLocalBtn.disabled = false;
    });
}