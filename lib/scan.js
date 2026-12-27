/*
  Camera + label reading for My Collection. Everything here runs on the phone:
  camera pictures are never uploaded.
*/
(function (root) {
  'use strict';
  var FORMATS = ['UPCA', 'EAN13', 'QRCode'];
  var loaded = {};
  function script(src) {
    return loaded[src] || (loaded[src] = new Promise(function (ok, fail) {
      var s = document.createElement('script');
      s.src = src; s.onload = ok;
      s.onerror = function () { delete loaded[src]; fail(new Error('Could not load the scanner. Check your connection.')); };
      document.head.appendChild(s);
    }));
  }
  var here = new URL('.', document.baseURI).href;

  async function readCodes(imageData) {
    await script('vendor/zxing-reader.js');
    root.ZXingWASM.prepareZXingModule({ overrides: { locateFile: function (f) { return here + 'vendor/' + f; } } });
    var found = await root.ZXingWASM.readBarcodes(imageData, { formats: FORMATS, tryHarder: true, maxNumberOfSymbols: 4 });
    return found.filter(function (r) { return r.isValid; }).map(function (r) {
      var a = r.position.topLeft, b = r.position.topRight;
      return { text: r.text, angle: Math.atan2(b.y - a.y, b.x - a.x) }; // tilt of the code, in radians
    });
  }

  var worker = null;
  function ocrWorker() {
    return worker || (worker = script('vendor/tesseract.min.js').then(function () {
      return root.Tesseract.createWorker('eng', 1, {
        workerPath: here + 'vendor/tesseract-worker.min.js', corePath: here + 'vendor/tesseract-core-simd-lstm.wasm.js',
        langPath: here + 'vendor', workerBlobURL: false
      });
    }).then(async function (w) { await w.setParameters({ tessedit_pageseg_mode: '11' }); return w; }) // 11 = scattered text
      .catch(function (e) { worker = null; throw e; }));
  }
  // The text reader needs straight, upright lines. The barcode says roughly
  // which way is up (some labels print it sideways, so quarter turns are tried
  // too); tilt() finds the last few degrees. Stops once good(text) is happy.
  async function readText(canvas, angle, good) {
    var w = await ocrWorker(), best = '';
    for (var turn of [0, 1, -1, 2]) {
      var upright = rotated(canvas, -((angle || 0) + turn * Math.PI / 2));
      var text = (await w.recognize(rotated(upright, -tilt(upright)))).data.text;
      if (good(text)) return text;
      if (!turn) best = text;
    }
    return best;
  }
  // Lines of print make sharp rows when seen dead level, so try each small
  // angle and keep the one with the sharpest rows. Returns radians.
  function tilt(canvas) {
    var small = toCanvas(canvas, canvas.width, canvas.height, 700), w = small.width, h = small.height, d = pixels(small).data, pts = [];
    for (var y = 1; y < h; y++) for (var x = 0; x < w; x += 2) {
      var i = (y * w + x) * 4, e = Math.abs(d[i + 1] - d[i - w * 4 + 1]);
      if (e > 50) pts.push(x, y, e);
    }
    var best = 0, top = -1;
    for (var deg = -15; deg <= 15; deg += .5) {
      var s = Math.sin(deg * Math.PI / 180), k = Math.cos(deg * Math.PI / 180), rows = new Float64Array(w + h * 2), score = 0;
      for (var n = 0; n < pts.length; n += 3) rows[Math.round(pts[n + 1] * k - pts[n] * s) + w] += pts[n + 2];
      for (var r = 0; r < rows.length; r++) score += rows[r] * rows[r];
      if (score > top) { top = score; best = deg; }
    }
    return best * Math.PI / 180;
  }
  function rotated(src, a) {
    var c = document.createElement('canvas'), s = Math.abs(Math.sin(a)), k = Math.abs(Math.cos(a));
    c.width = Math.round(src.width * k + src.height * s); c.height = Math.round(src.width * s + src.height * k);
    var g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate(a); g.drawImage(src, -src.width / 2, -src.height / 2);
    return c;
  }

  function toCanvas(source, w, h, max) {
    var k = Math.min(1, max / Math.max(w, h));
    var c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, c.width, c.height);
    return c;
  }
  function pixels(c) { return c.getContext('2d').getImageData(0, 0, c.width, c.height); }

  async function fileToCanvas(file, max) {
    var url = URL.createObjectURL(file);
    try {
      var img = new Image();
      img.src = url;
      await img.decode();
      return toCanvas(img, img.naturalWidth, img.naturalHeight, max);
    } catch (e) { throw new Error('That picture could not be opened.'); } finally { URL.revokeObjectURL(url); }
  }

  // Calls onCodes([{ text, angle }], canvas) for each frame with a code in it, until stopped.
  async function startCamera(video, onCodes) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser can\'t open the camera here. Use "Photo of label" instead.');
    var stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    var running = true;
    var cam = {
      stop: function () { running = false; stream.getTracks().forEach(function (t) { t.stop(); }); video.srcObject = null; },
      grab: function () { return toCanvas(video, video.videoWidth, video.videoHeight, 1920); }
    };
    video.srcObject = stream;
    try { await video.play(); } catch (e) { cam.stop(); throw e; }
    (async function loop() {
      while (running) {
        if (video.videoWidth) {
          var frame = cam.grab();
          try {
            var codes = await readCodes(pixels(frame));
            if (running && codes.length) onCodes(codes, frame);
          } catch (e) { if (cam.onError) cam.onError(e); }
        }
        await new Promise(function (r) { setTimeout(r, 120); });
      }
    })();
    return cam;
  }

  root.Scan = { startCamera: startCamera, readText: readText, fileToCanvas: fileToCanvas, toCanvas: toCanvas,
    readCodes: function (canvas) { return readCodes(pixels(canvas)); } };
})(window);
