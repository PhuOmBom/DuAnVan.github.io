const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8090;
const MEDIA_DIR = path.join(__dirname, 'media');

// Ensure media directory exists
if (!fs.existsSync(MEDIA_DIR)) {
    fs.mkdirSync(MEDIA_DIR);
}

// MIME types for static server
const MIME_TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.mp4': 'video/mp4',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav'
};

const server = http.createServer((req, res) => {
    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    const url = new URL(req.url, `http://${req.headers.host}`);
    
    // API: Upload Media
    if (req.method === 'POST' && url.pathname === '/upload') {
        const filename = url.searchParams.get('name');
        if (!filename) {
            res.writeHead(400);
            return res.end('Missing filename');
        }
        
        const safeName = filename.replace(/[^a-zA-Z0-9.\-_]/g, '_');
        const filepath = path.join(MEDIA_DIR, safeName);
        
        const writeStream = fs.createWriteStream(filepath);
        req.pipe(writeStream);
        
        req.on('end', () => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ 
                success: true, 
                url: `media/${safeName}` 
            }));
        });
        
        req.on('error', (err) => {
            console.error('Upload Error:', err);
            res.writeHead(500);
            res.end('Server error');
        });
        return;
    }

    // API: Save Config (data.js)
    if (req.method === 'POST' && url.pathname === '/save') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', () => {
            try {
                // Ensure it's valid JSON before writing
                JSON.parse(body);
                const jsContent = `window.PROJECT_DATA = ${body};`;
                fs.writeFileSync(path.join(__dirname, 'data.js'), jsContent, 'utf8');
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true }));
            } catch (e) {
                console.error("Save config error:", e);
                res.writeHead(400);
                res.end('Invalid JSON');
            }
        });
        return;
    }

    // Static File Server
    let filePath = path.join(__dirname, url.pathname === '/' ? 'index.html' : url.pathname);
    
    // Ignore data.js 404s if it doesn't exist yet
    if (!fs.existsSync(filePath)) {
        if (url.pathname === '/data.js') {
            res.writeHead(200, { 'Content-Type': 'application/javascript' });
            return res.end('window.PROJECT_DATA = null;');
        }
        res.writeHead(404);
        return res.end('Not Found');
    }

    const extname = String(path.extname(filePath)).toLowerCase();
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';

    fs.readFile(filePath, (err, content) => {
        if (err) {
            if (err.code === 'ENOENT') {
                res.writeHead(404);
                res.end('Not Found');
            } else {
                res.writeHead(500);
                res.end('Server Error: ' + err.code);
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

server.listen(PORT, () => {
    console.log(`===========================================`);
    console.log(`🚀 Video Presenter Pro Server is running!`);
    console.log(`👉 Open http://localhost:${PORT} in your browser`);
    console.log(`===========================================`);
});
