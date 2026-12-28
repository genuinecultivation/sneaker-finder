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

  async function decode(imageData) {
    await script('vendor/zxing-reader.js');
    root.ZXingWASM.prepareZXingModule({ overrides: { locateFile: function (f) { return here + 'vendor/' + f; } } });
    var found = await root.ZXingWASM.readBarcodes(imageData, { formats: FORMATS, tryHarder: true, maxNumberOfSymbols: 6 });
    return found.filter(function (r) { return r.isValid; });
  }
  // One pass over a picture. scale > 1 helps small barcodes. Each code comes
  // back with how many lines of it agreed, where it is, how long, and its tilt.
  async function pass(canvas, scale, clean) {
    var c = scale === 1 && !clean ? canvas : scaled(canvas, scale), d = pixels(c);
    if (clean) flatten(d, Math.round(22 * scale), 99, false);
    return (await decode(d)).map(function (r) {
      var q = r.position, mid = function (a, b) { return { x: (a.x + b.x) / 2 / scale, y: (a.y + b.y) / 2 / scale }; };
      var from = mid(q.topLeft, q.bottomLeft), to = mid(q.topRight, q.bottomRight);
      return { text: r.text, qr: r.format === 'QRCode', lines: r.format === 'QRCode' ? 99 : r.lineCount, x: (from.x + to.x) / 2, y: (from.y + to.y) / 2,
        length: Math.hypot(to.x - from.x, to.y - from.y), angle: Math.atan2(to.y - from.y, to.x - from.x) };
    });
  }
  // A blurry barcode can be misread as a different number that still passes its
  // own check digit. So add up agreement over several passes, and drop anything
  // weak or outvoted by another reading of the same spot.
  async function readCodes(canvas) {
    var seen = {}, passes = [[1, false], [1.5, false], [2, false], [1.5, true], [1, true]];
    for (var n = 0; n < passes.length; n++) {
      if (canvas.width * canvas.height * passes[n][0] * passes[n][0] > 16e6) continue; // phones refuse bigger canvases
      (await pass(canvas, passes[n][0], passes[n][1])).forEach(function (r) {
        var k = r.text.replace(/^0(?=\d{12}$)/, '');
        if (seen[k]) { seen[k].lines += r.lines; } else seen[k] = r;
      });
    }
    var all = Object.keys(seen).map(function (k) { return seen[k]; }).sort(function (a, b) { return b.lines - a.lines; });
    return all.filter(function (r, i) {
      return r.lines >= 6 && !all.slice(0, i).some(function (b) { return !b.qr && !r.qr && Math.hypot(b.x - r.x, b.y - r.y) < b.length / 2; });
    }).sort(function (a, b) { return b.length - a.length; }); // biggest = closest to the camera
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
  // Read the words on a label. parse(text) turns text into fields; done(fields)
  // says when there's enough. The barcode, if there was one, tells us where the
  // label is and which way up; otherwise the whole picture is searched in strips.
  async function readLabel(canvas, code, parse, done) {
    var w = await ocrWorker(), best = {}, spots = [], W = canvas.width, H = canvas.height;
    if (code && !code.qr) {
      // Labels print the barcode level or sideways. Try the one nearest to how the picture was held first.
      [0, 1, -1, 2].map(function (t) { var a = code.angle + t * Math.PI / 2; return Math.atan2(Math.sin(a), Math.cos(a)); })
        .sort(function (a, b) { return Math.abs(a) - Math.abs(b); })
        .forEach(function (a) { spots.push({ x: code.x, y: code.y, w: code.length * 9.6, h: code.length * 2.1, a: a, k: Math.min(3, 380 / code.length) }); });
    } else {
      var k = Math.min(1.5, 1900 / W);
      [.72, .5, .28].forEach(function (y) { spots.push({ x: W / 2, y: H * y, w: W, h: H * .36, a: 0, k: k }); });
      spots.push({ x: W / 2, y: H / 2, w: H, h: W, a: Math.PI / 2, k: k }, { x: W / 2, y: H / 2, w: H, h: W, a: -Math.PI / 2, k: k });
    }
    for (var i = 0; i < spots.length; i++) {
      var c = cut(canvas, spots[i]), t = tilt(c), text = '';
      if (Math.abs(t) > .004) c = cut(canvas, Object.assign({}, spots[i], { a: spots[i].a + t }));
      // Nike uses both dark and light print, often on one label, so read it both ways.
      for (var light of [false, true]) {
        var copy = scaled(c, 1), d = pixels(copy);
        flatten(d, 34, 7, light); keepLetters(d); copy.getContext('2d').putImageData(d, 0, 0);
        text += (await w.recognize(copy)).data.text + '\n';
      }
      var got = parse(text);
      best = Object.assign({}, got, best); // what was read first, nearest to upright, wins
      // Some words came through, so this way up was right and more turning won't help.
      if (done(best) || code && !code.qr && got.name) return best;
    }
    return best;
  }
  // Cut out a turned rectangle, level it, and scale it by k.
  function cut(src, s) {
    var c = document.createElement('canvas');
    c.width = Math.round(s.w * s.k); c.height = Math.round(s.h * s.k);
    var g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#888'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
    g.translate(c.width / 2, c.height / 2); g.scale(s.k, s.k); g.rotate(-s.a); g.translate(-s.x, -s.y); g.drawImage(src, 0, 0);
    return c;
  }
  // Even out shadows and colored backgrounds: compare each dot with the average
  // around it. Leaves dark print on white (light = true flips light print first).
  function flatten(img, r, gain, light) {
    var w = img.width, h = img.height, d = img.data, W = w + 1, g = new Float32Array(w * h), sum = new Float64Array(W * (h + 1)), x, y, i;
    for (y = 0; y < h; y++) for (var row = 0, x0 = 0; x0 < w; x0++) {
      i = (y * w + x0) * 4; row += g[y * w + x0] = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
      sum[(y + 1) * W + x0 + 1] = sum[y * W + x0 + 1] + row;
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var l = Math.max(0, x - r), e = Math.min(w, x + r + 1), t = Math.max(0, y - r), b = Math.min(h, y + r + 1);
      var diff = g[y * w + x] - (sum[b * W + e] - sum[t * W + e] - sum[b * W + l] + sum[t * W + l]) / ((e - l) * (b - t));
      i = (y * w + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, (light ? 200 - diff * gain : 200 + diff * gain)));
    }
  }
  // Wipe everything that can't be a letter: barcode bars, box outlines, specks,
  // big logos. Finds each connected dark blob and checks its shape.
  function keepLetters(img) {
    var w = img.width, h = img.height, d = img.data, n = w * h, seen = new Uint8Array(n), stack = new Int32Array(n), blob = new Int32Array(n);
    for (var start = 0; start < n; start++) {
      if (seen[start] || d[start * 4] > 128) continue;
      var top = 1, size = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      stack[0] = start; seen[start] = 1;
      while (top) {
        var p = stack[--top], x = p % w, y = (p - x) / w;
        blob[size++] = p;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x && !seen[p - 1] && d[p * 4 - 4] <= 128) { seen[p - 1] = 1; stack[top++] = p - 1; }
        if (x < w - 1 && !seen[p + 1] && d[p * 4 + 4] <= 128) { seen[p + 1] = 1; stack[top++] = p + 1; }
        if (y && !seen[p - w] && d[(p - w) * 4] <= 128) { seen[p - w] = 1; stack[top++] = p - w; }
        if (y < h - 1 && !seen[p + w] && d[(p + w) * 4] <= 128) { seen[p + w] = 1; stack[top++] = p + w; }
      }
      var bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (size < 40 || bh < 9 || bh > 6.5 * bw || bw > 9 * bh || bh > 200 || bw > 400 || bw > 60 && size < bw * bh * (bw > 150 ? .22 : .12)) for (var i = 0; i < size; i++) { var q = blob[i] * 4; d[q] = d[q + 1] = d[q + 2] = 255; }
    }
    // Faint smudges left around the wiped blobs.
    for (var k = 0; k < n * 4; k += 4) if (d[k] > 128) d[k] = d[k + 1] = d[k + 2] = 255;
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
  function scaled(src, k) {
    var c = document.createElement('canvas');
    c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
    var g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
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

  // Calls onCodes([code], canvas) once a code is read the same way in two frames.
  async function startCamera(video, onCodes) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser can\'t open the camera here. Use "Photo of label" instead.');
    var stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    var running = true, votes = {}, frames = 0, passes = [[1, false], [1.5, false], [1, true], [1.5, true]];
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
            var turn = passes[frames++ % passes.length];
            (await pass(frame, turn[0], turn[1])).forEach(function (r) {
              votes[r.text] = (votes[r.text] || 0) + 1;
              if (running && (r.qr || votes[r.text] >= 2 && r.lines >= 3)) onCodes([r], frame);
            });
          } catch (e) { if (cam.onError) cam.onError(e); }
        }
        await new Promise(function (r) { setTimeout(r, 120); });
      }
    })();
    return cam;
  }

  root.Scan = { startCamera: startCamera, readLabel: readLabel, readCodes: readCodes, fileToCanvas: fileToCanvas, toCanvas: toCanvas };
})(window);
