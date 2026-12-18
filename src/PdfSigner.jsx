import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Upload, PenLine, Type, Calendar, Check, Circle, X, Download, Trash2, FileSignature } from 'lucide-react';

// ============================================================
// ANALYTICS
// Page visits are counted by Vercel Web Analytics (see main.jsx).
// Google Analytics is optional and records in-app events (uploads,
// signatures, downloads). Turn it on by setting VITE_GA_ID to your
// Measurement ID ("G-...") in Vercel → Settings → Environment Variables.
// ============================================================
const GA_MEASUREMENT_ID = (import.meta.env && import.meta.env.VITE_GA_ID) || '';

// Helper to send custom events (safe to call anywhere)
const trackEvent = (eventName, params = {}) => {
  if (typeof window !== 'undefined' && window.gtag) {
    window.gtag('event', eventName, params);
  }
};

// ============================================================
// LIBRARY LOADING — each library has backup CDNs. If one host is
// blocked or missing the file, the next one is tried.
// ============================================================
const loadScript = (src) => new Promise((resolve, reject) => {
  const existing = document.querySelector(`script[src="${src}"]`);
  if (existing && existing.dataset.loaded === 'true') { resolve(); return; }
  const script = existing || document.createElement('script');
  script.src = src;
  script.async = true;
  script.onload = () => { script.dataset.loaded = 'true'; resolve(); };
  script.onerror = () => { script.remove(); reject(new Error('Could not load ' + src)); };
  if (!existing) document.head.appendChild(script);
});

const LIBS = {
  PDFLib: [
    'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js',
    'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
    'https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js',
  ],
  pdfjsLib: [
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
    'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js',
  ],
  mammoth: [
    'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.13.1/mammoth.browser.min.js',
    'https://cdn.jsdelivr.net/npm/mammoth@1.13.1/mammoth.browser.min.js',
    'https://unpkg.com/mammoth@1.13.1/mammoth.browser.min.js',
  ],
  html2canvas: [
    'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
    'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
    'https://unpkg.com/html2canvas@1.4.1/dist/html2canvas.min.js',
  ],
};

const libPromises = {};

// Resolves once window[name] exists; tries each URL in order.
const loadLib = (name) => {
  if (window[name]) return Promise.resolve(window[name]);
  if (libPromises[name]) return libPromises[name];
  libPromises[name] = (async () => {
    const errors = [];
    for (const url of LIBS[name]) {
      try {
        await loadScript(url);
        if (window[name]) {
          if (name === 'pdfjsLib') {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = url.replace(/pdf\.min\.js$/, 'pdf.worker.min.js');
          }
          console.log(`[libs] ${name} loaded from ${url}`);
          return window[name];
        }
        errors.push(url + ' (loaded, but did not define ' + name + ')');
      } catch (e) {
        errors.push(e.message);
      }
    }
    delete libPromises[name]; // allow a retry later
    console.error(`[libs] ${name} failed on every CDN:`, errors);
    throw new Error(`Couldn't load ${name}. Your network or browser may be blocking CDN scripts.`);
  })();
  return libPromises[name];
};

// ============================================================
// FIELD SIZING — text boxes size themselves to their text.
// Arial and Helvetica share metrics, so what's measured on screen
// matches the Helvetica the PDF is written with.
// ============================================================
const TEXT_FONT_STACK = 'Helvetica, Arial, sans-serif';
const TEXT_PAD_X = 4;            // horizontal padding inside a text box (display px)
const TEXT_EMPTY_WIDTH = 120;    // width of an empty box, so the placeholder fits
const textFontPx = (boxHeight) => Math.max(8, Math.round(boxHeight * 0.55));
const isTextField = (f) => f.type === 'text' || f.type === 'date';

let measureCtx = null;
const measureTextPx = (text, fontPx) => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = `${fontPx}px ${TEXT_FONT_STACK}`;
  return measureCtx.measureText(text).width;
};

// Width a text box needs for its text at its height, clamped to the page edge
const fitTextWidth = (text, boxHeight, maxWidth = Infinity) => {
  if (!text) return Math.min(TEXT_EMPTY_WIDTH, maxWidth);
  const needed = Math.ceil(measureTextPx(text, textFontPx(boxHeight)) + TEXT_PAD_X * 2 + 4);
  return Math.min(Math.max(needed, 24), maxWidth);
};

// Default sizes when a field is placed (display px)
const DEFAULT_SIZES = {
  signature: { width: 180, height: 60 },
  text: { width: TEXT_EMPTY_WIDTH, height: 30 },
  date: { width: 120, height: 30 },
  check: { width: 28, height: 28 },
  circle: { width: 70, height: 36 },
};

// Stroke width of a check / circle, proportional to its size
const markStroke = (w, h) => Math.max(1.5, Math.min(w, h) * 0.1);

const TOOL_LABELS = {
  signature: 'signatures',
  text: 'text',
  date: 'dates',
  check: 'check marks',
  circle: 'circles',
};

// One-key shortcuts for switching tools (Esc stops placing)
const TOOL_SHORTCUTS = { s: 'signature', t: 'text', d: 'date', c: 'check', o: 'circle' };

// ============================================================
// LANDING PAGE CONTENT — written for people and for search engines
// ============================================================
const HOW_IT_WORKS = [
  {
    title: 'Upload your document',
    body: 'Choose or drop a PDF or Word (.docx) file. It opens right in your browser; nothing is uploaded to a server.',
  },
  {
    title: 'Sign and fill it in',
    body: 'Draw or type your signature, then click to add text, dates, check marks and circles anywhere on the page.',
  },
  {
    title: 'Download the signed PDF',
    body: 'Get your signed document as a PDF in one click, ready to email, upload or print.',
  },
];

const FAQS = [
  {
    q: 'Is it free?',
    a: 'Yes. There is no account to create, no watermark on your document, and no limit on how many files you sign.',
  },
  {
    q: 'Are my files uploaded anywhere?',
    a: 'No. Opening your document, signing it and creating the PDF all happen in your browser, so your file never reaches a server.',
  },
  {
    q: 'Which files can I sign?',
    a: 'PDF files and Word documents (.docx). Word documents are converted to PDF, so the signed copy is always a PDF. Older .doc files need to be saved as .docx first.',
  },
  {
    q: 'Can I sign a Word document without printing it?',
    a: 'Yes. Upload the .docx file, place your signature where it belongs, and download the signed PDF. No printer or scanner needed.',
  },
  {
    q: 'Is an electronic signature legally binding?',
    a: 'In the US, the ESIGN Act and UETA recognize electronic signatures for most everyday agreements. Some documents, such as wills or anything that needs a notary, have extra requirements. This is general information, not legal advice.',
  },
];

const landingH2 = {
  fontFamily: 'Fraunces, Georgia, serif',
  fontSize: 'clamp(28px, 4vw, 36px)',
  fontWeight: 600,
  letterSpacing: '-0.02em',
  margin: '0 0 24px',
  textAlign: 'center',
};

export default function PDFSigner() {
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pdfFile, setPdfFile] = useState(null);
  const [pdfFileName, setPdfFileName] = useState('');
  const [pages, setPages] = useState([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [fields, setFields] = useState([]);
  const [activeTool, setActiveTool] = useState(null);
  const [showSignatureModal, setShowSignatureModal] = useState(false);
  const [savedSignature, setSavedSignature] = useState(null);
  const [signatureTab, setSignatureTab] = useState('draw');
  const [typedSignature, setTypedSignature] = useState('');
  const [typedFont, setTypedFont] = useState('Caveat');
  const [draggedFieldId, setDraggedFieldId] = useState(null);
  const [resizingFieldId, setResizingFieldId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [pdfLibLoaded, setPdfLibLoaded] = useState(false);
  const [pdfJsLoaded, setPdfJsLoaded] = useState(false);
  const [mammothLoaded, setMammothLoaded] = useState(false);
  const [html2canvasLoaded, setHtml2canvasLoaded] = useState(false);
  const [sourceType, setSourceType] = useState(null); // 'pdf' | 'docx'

  const sigCanvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef(null);
  const pagesRef = useRef([]);
  const mainScrollRef = useRef(null);
  useEffect(() => { pagesRef.current = pages; }, [pages]);

  // In-page error banner (alert() is silently blocked in many sandboxed previews)
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const showError = (msg) => { console.error(msg); setErrorMsg(msg); };

  // Start loading every library right away (upload handlers also await them)
  useEffect(() => {
    loadLib('PDFLib').then(() => setPdfLibLoaded(true)).catch(() => {});
    loadLib('pdfjsLib').then(() => setPdfJsLoaded(true)).catch(() => {});
    loadLib('mammoth').then(() => setMammothLoaded(true)).catch(() => {});
    loadLib('html2canvas').then(() => setHtml2canvasLoaded(true)).catch(() => {});

    // Load Google Analytics (only if a real ID has been configured)
    if (/^G-[A-Z0-9]+$/i.test(GA_MEASUREMENT_ID)) {
      loadScript(`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`)
        .then(() => {
          window.dataLayer = window.dataLayer || [];
          window.gtag = function () { window.dataLayer.push(arguments); };
          window.gtag('js', new Date());
          window.gtag('config', GA_MEASUREMENT_ID, {
            page_title: 'PDF Signer',
            page_path: '/',
          });
          trackEvent('app_loaded');
        })
        .catch(() => {
          // GA may be blocked by ad blockers or iframe sandboxing — fail silently
        });
    }
    // Fonts are loaded from index.html so they start downloading before the app runs
  }, []);

  // Handle PDF file upload
  const handleFileUpload = async (e) => {
    const input = e.target;
    const file = input.files && input.files[0];
    // Reset so picking the same file again still fires onChange
    input.value = '';
    if (!file) return;

    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    const isDocx =
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      /\.docx$/i.test(file.name);

    if (!isPdf && !isDocx) {
      showError(/\.doc$/i.test(file.name)
        ? 'Old .doc files aren\'t supported. Open it in Word or Google Docs and save it as .docx or PDF.'
        : 'Please upload a PDF or DOCX file.');
      return;
    }

    setErrorMsg('');
    setIsLoading(true);
    setPdfFileName(file.name);

    try {
      if (isPdf) {
        setStatusMsg('Loading PDF viewer…');
        await Promise.all([loadLib('pdfjsLib'), loadLib('PDFLib')]);
        setStatusMsg('Rendering pages…');
        await loadPdfFile(file);
      } else {
        setStatusMsg('Loading Word converter…');
        await Promise.all([loadLib('mammoth'), loadLib('html2canvas'), loadLib('PDFLib')]);
        setStatusMsg('Converting document…');
        await loadDocxFile(file);
      }
    } catch (err) {
      showError('Couldn\'t open ' + file.name + ': ' + (err && err.message ? err.message : String(err)));
      trackEvent('upload_error', { error: String(err && err.message), type: isPdf ? 'pdf' : 'docx' });
    } finally {
      setStatusMsg('');
      setIsLoading(false);
    }
  };

  // --- PDF loader ---
  const loadPdfFile = async (file) => {
    const arrayBuffer = await file.arrayBuffer();
    const savedBytes = new Uint8Array(arrayBuffer.slice(0));
    setPdfFile(savedBytes);
    setSourceType('pdf');

    const pdfJsBytes = new Uint8Array(arrayBuffer.slice(0));
    const pdf = await window.pdfjsLib.getDocument({ data: pdfJsBytes }).promise;
    setPdfDoc(pdf);
    const renderedPages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: context, viewport }).promise;
      renderedPages.push({
        dataUrl: canvas.toDataURL('image/png'),
        width: viewport.width,
        height: viewport.height,
        originalWidth: page.getViewport({ scale: 1 }).width,
        originalHeight: page.getViewport({ scale: 1 }).height,
      });
    }
    setPages(renderedPages);
    setCurrentPage(0);
    setFields([]);
    trackEvent('pdf_uploaded', {
      page_count: pdf.numPages,
      file_size_kb: Math.round(file.size / 1024),
    });
  };

  // --- DOCX loader: convert to HTML via mammoth, paginate into letter-sized
  // canvases via html2canvas, and treat the resulting images as pages. ---
  const loadDocxFile = async (file) => {
    console.log('[docx] starting conversion, file size:', file.size);
    const arrayBuffer = await file.arrayBuffer();
    setSourceType('docx');

    // Convert DOCX to styled HTML
    console.log('[docx] calling mammoth.convertToHtml...');
    const result = await window.mammoth.convertToHtml(
      { arrayBuffer },
      {
        styleMap: [
          "p[style-name='Title'] => h1.doc-title",
          "p[style-name='Heading 1'] => h1",
          "p[style-name='Heading 2'] => h2",
          "p[style-name='Heading 3'] => h3",
        ],
        convertImage: window.mammoth.images.imgElement((image) =>
          image.read('base64').then((imgData) => ({
            src: 'data:' + image.contentType + ';base64,' + imgData,
          }))
        ),
      }
    );
    console.log('[docx] mammoth done. HTML length:', result.value.length);
    if (result.messages && result.messages.length) {
      console.log('[docx] mammoth messages:', result.messages);
    }
    if (!result.value || result.value.trim().length === 0) {
      throw new Error('The DOCX appears to be empty after conversion.');
    }

    // Letter-size page at ~150 DPI for a crisp render:
    // 8.5 x 11 in → 1275 x 1650 px
    const PAGE_WIDTH_PX = 1275;
    const PAGE_HEIGHT_PX = 1650;
    const SCREEN_SCALE = 0.5; // what we show on screen (640 x 825)

    // Render inside an isolated iframe so the host page's CSS (e.g. Tailwind v4's
    // oklab/oklch colors, which html2canvas can't parse) never touches the document.
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = `position: fixed; left: -20000px; top: 0; width: ${PAGE_WIDTH_PX}px; height: ${PAGE_HEIGHT_PX}px; border: 0; visibility: hidden;`;
    document.body.appendChild(iframe);
    const idoc = iframe.contentDocument;
    idoc.open();
    idoc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      html, body { margin: 0; padding: 0; background: #ffffff; color: #111111; }
      * { border-color: #333333; outline-color: #333333; text-decoration-color: currentColor; }
      .page {
        width: ${PAGE_WIDTH_PX}px; padding: 96px 120px; box-sizing: border-box;
        background: #ffffff; color: #111111;
        font-family: 'Times New Roman', Times, serif; font-size: 22px; line-height: 1.55;
        word-wrap: break-word;
      }
      h1 { font-size: 36px; margin: 0 0 16px; font-weight: 700; }
      h1.doc-title { font-size: 44px; text-align: center; margin: 0 0 24px; }
      h2 { font-size: 30px; margin: 20px 0 12px; font-weight: 700; }
      h3 { font-size: 26px; margin: 18px 0 10px; font-weight: 700; }
      p { margin: 0 0 14px; }
      ul, ol { margin: 0 0 14px; padding-left: 36px; }
      table { border-collapse: collapse; width: 100%; margin: 0 0 14px; }
      th, td { border: 1px solid #333333; padding: 6px 10px; vertical-align: top; }
      img { max-width: 100%; height: auto; }
      a { color: #0a58ca; text-decoration: underline; }
    </style></head><body><div class="page" id="page">${result.value}</div></body></html>`);
    idoc.close();
    const container = idoc.getElementById('page');

    // Wait for embedded images to finish loading, then let layout settle
    await Promise.all(Array.from(idoc.images).map((img) =>
      img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; })
    ));
    await new Promise((r) => setTimeout(r, 100));

    const totalHeight = container.scrollHeight;
    iframe.style.height = `${totalHeight}px`;
    const pageCount = Math.max(1, Math.ceil(totalHeight / PAGE_HEIGHT_PX));
    console.log('[docx] totalHeight:', totalHeight, 'pageCount:', pageCount);

    // Make the frame tall enough to hold every page, then capture one
    // letter-sized slice at a time (keeps each canvas small enough for Safari).
    iframe.style.height = `${pageCount * PAGE_HEIGHT_PX}px`;
    container.style.minHeight = `${pageCount * PAGE_HEIGHT_PX}px`;
    const chunks = [];
    try {
      for (let i = 0; i < pageCount; i++) {
        console.log(`[docx] rasterizing page ${i + 1}/${pageCount}...`);
        const pageCanvas = await window.html2canvas(container, {
          x: 0,
          y: i * PAGE_HEIGHT_PX,
          width: PAGE_WIDTH_PX,
          height: PAGE_HEIGHT_PX,
          windowWidth: PAGE_WIDTH_PX,
          windowHeight: pageCount * PAGE_HEIGHT_PX,
          scrollX: 0,
          scrollY: 0,
          scale: 1,
          backgroundColor: '#ffffff',
          logging: false,
        });
        chunks.push(pageCanvas.toDataURL('image/png'));
      }
    } finally {
      document.body.removeChild(iframe);
    }
    console.log('[docx] rendered', chunks.length, 'page image(s)');

    // A Word document is shown as ONE continuous sheet; page breaks are drawn
    // as dashed lines and only matter when the PDF is written.
    setPages([{
      kind: 'docx',
      chunks,
      width: PAGE_WIDTH_PX * SCREEN_SCALE,
      height: pageCount * PAGE_HEIGHT_PX * SCREEN_SCALE,
      pageHeight: PAGE_HEIGHT_PX * SCREEN_SCALE,
      pageCount,
    }]);
    setCurrentPage(0);
    setFields([]);
    trackEvent('docx_uploaded', {
      page_count: pageCount,
      file_size_kb: Math.round(file.size / 1024),
    });
  };

  // Signature canvas drawing
  const getCanvasPos = (e, canvas) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
  };

  const startDrawing = (e) => {
    e.preventDefault();
    isDrawingRef.current = true;
    const canvas = sigCanvasRef.current;
    const pos = getCanvasPos(e, canvas);
    lastPointRef.current = pos;
  };

  const draw = (e) => {
    if (!isDrawingRef.current) return;
    e.preventDefault();
    const canvas = sigCanvasRef.current;
    const ctx = canvas.getContext('2d');
    const pos = getCanvasPos(e, canvas);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    lastPointRef.current = pos;
  };

  const stopDrawing = () => {
    isDrawingRef.current = false;
  };

  const clearSignatureCanvas = () => {
    const canvas = sigCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const saveSignature = () => {
    if (signatureTab === 'draw') {
      const canvas = sigCanvasRef.current;
      // Check if canvas is empty
      const ctx = canvas.getContext('2d');
      const pixelData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let hasInk = false;
      for (let i = 3; i < pixelData.length; i += 4) {
        if (pixelData[i] !== 0) { hasInk = true; break; }
      }
      if (!hasInk) { showError('Please draw your signature first.'); return; }
      setSavedSignature({ type: 'image', data: canvas.toDataURL('image/png') });
    } else {
      if (!typedSignature.trim()) { showError('Please type your signature.'); return; }
      // Render typed signature to canvas to get image
      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 200;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#111111';
      ctx.font = `64px "${typedFont}", cursive`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(typedSignature, canvas.width / 2, canvas.height / 2);
      setSavedSignature({ type: 'image', data: canvas.toDataURL('image/png'), text: typedSignature, font: typedFont });
    }
    setShowSignatureModal(false);
    setActiveTool('signature'); // ready to place it right away
    trackEvent('signature_created', { method: signatureTab });
  };

  // Add field by clicking on a page
  const handlePageClick = (e, pageIndex) => {
    if (!activeTool) return;
    if (activeTool === 'signature' && !savedSignature) {
      setShowSignatureModal(true);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const page = pages[pageIndex];

    const value = activeTool === 'date'
      ? new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
      : activeTool === 'signature' ? savedSignature : '';
    // Default sizes are tuned for a PDF page shown at 918px wide (8.5in at 1.5x);
    // scale them for smaller sheets (Word documents show at 637px) so new text
    // comes out at ~11pt in the PDF either way.
    const k = Math.min(1, page.width / 918);
    let width = Math.round(DEFAULT_SIZES[activeTool].width * k);
    let height = Math.round(DEFAULT_SIZES[activeTool].height * k);
    if (isTextField({ type: activeTool })) width = fitTextWidth(value, height, page.width);

    // Text boxes start where you click; marks and signatures center on the click
    const centered = activeTool === 'check' || activeTool === 'circle' || activeTool === 'signature';
    const newField = {
      id: Date.now() + Math.random(),
      type: activeTool,
      pageIndex,
      x: Math.max(0, Math.min(page.width - width, centered ? x - width / 2 : x - TEXT_PAD_X)),
      y: Math.max(0, Math.min(page.height - height, y - height / 2)),
      width,
      height,
      value,
      autoEdit: activeTool === 'text', // open the editor right away for text
    };
    setFields((prev) => [...prev, newField]);
    // The tool stays selected so you can keep clicking to add more.
    // Press Esc, or click the tool again, when you're done.
    trackEvent('field_placed', { field_type: activeTool });
  };

  // Drag field
  const handleFieldMouseDown = (e, fieldId, action) => {
    e.stopPropagation();
    e.preventDefault();
    if (action === 'drag') setDraggedFieldId(fieldId);
    if (action === 'resize') setResizingFieldId(fieldId);
  };

  useEffect(() => {
    const handleMove = (e) => {
      if (draggedFieldId !== null) {
        setFields(prev => prev.map(f => {
          if (f.id !== draggedFieldId) return f;
          const page = pagesRef.current[f.pageIndex];
          const maxX = page ? Math.max(0, page.width - f.width) : Infinity;
          const maxY = page ? Math.max(0, page.height - f.height) : Infinity;
          return {
            ...f,
            x: Math.min(maxX, Math.max(0, f.x + e.movementX)),
            y: Math.min(maxY, Math.max(0, f.y + e.movementY)),
          };
        }));
      }
      if (resizingFieldId !== null) {
        setFields(prev => prev.map(f => {
          if (f.id !== resizingFieldId) return f;
          if (isTextField(f)) {
            // Text: the handle sets the text size; the width follows the text
            const height = Math.max(16, Math.min(120, f.height + e.movementY));
            const maxW = pagesRef.current[f.pageIndex] ? pagesRef.current[f.pageIndex].width - f.x : Infinity;
            return { ...f, height, width: fitTextWidth(f.value, height, maxW) };
          }
          const min = f.type === 'check' ? 12 : 20;
          return {
            ...f,
            width: Math.max(min, f.width + e.movementX),
            height: Math.max(min, f.height + e.movementY),
          };
        }));
      }
    };
    const handleUp = () => {
      setDraggedFieldId(null);
      setResizingFieldId(null);
    };
    if (draggedFieldId !== null || resizingFieldId !== null) {
      window.addEventListener('mousemove', handleMove);
      window.addEventListener('mouseup', handleUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [draggedFieldId, resizingFieldId]);

  const deleteField = (id) => setFields((prev) => prev.filter(f => f.id !== id));

  // Pick a tool; picking the active tool again turns it off
  const chooseTool = (tool) => {
    if (tool === 'signature' && !savedSignature) {
      setShowSignatureModal(true);
      return;
    }
    setActiveTool((current) => (current === tool ? null : tool));
  };

  // Keyboard shortcuts: S T D C O pick a tool, Esc stops placing.
  // Ignored while typing in a box or while the signature window is open.
  useEffect(() => {
    if (pages.length === 0) return undefined;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
      if (showSignatureModal) return;
      if (e.key === 'Escape') { setActiveTool(null); return; }
      const tool = TOOL_SHORTCUTS[e.key.toLowerCase()];
      if (tool) { e.preventDefault(); chooseTool(tool); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pages.length, showSignatureModal, savedSignature]);

  const updateFieldValue = (id, value) => {
    setFields((prev) => prev.map(f => f.id === id ? { ...f, value } : f));
  };

  // ---- Scrolling view helpers ----
  const isDocxView = pages[0] && pages[0].kind === 'docx';
  const displayPageCount = isDocxView ? pages[0].pageCount : pages.length;

  // How many fields sit on page idx (Word: fields overlapping that page's slice)
  const fieldsOnPage = (idx) => {
    if (!isDocxView) return fields.filter((f) => f.pageIndex === idx).length;
    const ph = pages[0].pageHeight;
    return fields.filter((f) => f.y < (idx + 1) * ph && f.y + f.height > idx * ph).length;
  };

  const scrollToPage = (idx) => {
    const main = mainScrollRef.current;
    const anchor = main && main.querySelector(`[data-page-anchor="${idx}"]`);
    if (!anchor) return;
    const top = main.scrollTop + anchor.getBoundingClientRect().top - main.getBoundingClientRect().top - 16;
    main.scrollTo({ top, behavior: 'smooth' });
  };

  // Highlight whichever page is in view in the sidebar
  const handleMainScroll = () => {
    const main = mainScrollRef.current;
    if (!main) return;
    const mainTop = main.getBoundingClientRect().top;
    let inView = 0;
    main.querySelectorAll('[data-page-anchor]').forEach((a) => {
      if (a.getBoundingClientRect().top - mainTop <= main.clientHeight * 0.4) inView = Number(a.dataset.pageAnchor);
    });
    setCurrentPage((c) => (c === inView ? c : inView));
  };

  // Called on every keystroke in a text box so it widens to fit the text
  const autoFitField = (id, text) => {
    setFields((prev) => prev.map(f => {
      if (f.id !== id) return f;
      const page = pages[f.pageIndex];
      const width = fitTextWidth(text, f.height, page ? page.width - f.x : Infinity);
      return width === f.width ? f : { ...f, width };
    }));
  };

  // Helper: convert data URL → Uint8Array
  const dataUrlToBytes = (dataUrl) => {
    const base64 = dataUrl.split(',')[1];
    const binary = atob(base64);
    const imgBytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) imgBytes[i] = binary.charCodeAt(i);
    return imgBytes;
  };

  // Generate signed PDF (works for both source types)
  const downloadSignedPdf = async () => {
    if (!pages || pages.length === 0) {
      showError('No document loaded.');
      return;
    }
    setErrorMsg('');
    setIsLoading(true);
    try {
      const { PDFDocument, rgb, StandardFonts, LineCapStyle } = await loadLib('PDFLib');
      const ink = rgb(0.067, 0.067, 0.067);
      let pdfDocLib;
      // Each target: { page, scale (pt per display px), offsetY (display px) }
      const targets = [];

      if (sourceType === 'pdf') {
        // Load the original PDF and draw fields on top
        if (!pdfFile) throw new Error('Original PDF data missing.');
        pdfDocLib = await PDFDocument.load(new Uint8Array(pdfFile));
        pdfDocLib.getPages().forEach((page, i) => {
          if (pages[i]) targets.push({ page, pageIndex: i, scale: page.getWidth() / pages[i].width, offsetY: 0 });
        });
      } else {
        // DOCX source: one continuous sheet, split into US Letter pages (612 x 792 pt)
        pdfDocLib = await PDFDocument.create();
        const doc = pages[0];
        const scale = 612 / doc.width;
        for (let i = 0; i < doc.chunks.length; i++) {
          const bg = await pdfDocLib.embedPng(dataUrlToBytes(doc.chunks[i]));
          const page = pdfDocLib.addPage([612, 792]);
          page.drawImage(bg, { x: 0, y: 0, width: 612, height: 792 });
          targets.push({ page, pageIndex: 0, scale, offsetY: i * doc.pageHeight, sliceHeight: doc.pageHeight });
        }
      }

      const helvetica = await pdfDocLib.embedFont(StandardFonts.Helvetica);
      const sigImages = new Map(); // embed each signature image once

      for (const field of fields) {
        for (const t of targets) {
          if (t.pageIndex !== field.pageIndex) continue;
          // On a Word document, skip pages this field doesn't overlap
          const top = field.y - t.offsetY;
          if (t.sliceHeight && (top + field.height <= 0 || top >= t.sliceHeight)) continue;

          const pageHeight = t.page.getHeight();
          const s = t.scale;
          const x = field.x * s;
          const w = field.width * s;
          const h = field.height * s;
          const yTop = pageHeight - top * s;   // PDF y of the field's top edge
          const yBottom = yTop - h;           // PDF y of the field's bottom edge

          if (field.type === 'signature' && field.value?.data) {
            let img = sigImages.get(field.value.data);
            if (!img) {
              img = await pdfDocLib.embedPng(dataUrlToBytes(field.value.data));
              sigImages.set(field.value.data, img);
            }
            t.page.drawImage(img, { x, y: yBottom, width: w, height: h });
          } else if (isTextField(field) && field.value) {
            const size = textFontPx(field.height) * s;
            t.page.drawText(String(field.value), {
              x: x + TEXT_PAD_X * s,
              // center the capital letters vertically, like the on-screen box
              y: yBottom + (h - size * 0.7) / 2,
              size,
              font: helvetica,
              color: ink,
            });
          } else if (field.type === 'check') {
            const sw = markStroke(field.width, field.height) * s;
            t.page.drawSvgPath(
              `M ${0.14 * w} ${0.55 * h} L ${0.4 * w} ${0.8 * h} L ${0.86 * w} ${0.2 * h}`,
              { x, y: yTop, borderColor: ink, borderWidth: sw, borderLineCap: LineCapStyle.Round }
            );
          } else if (field.type === 'circle') {
            const sw = markStroke(field.width, field.height) * s;
            t.page.drawEllipse({
              x: x + w / 2,
              y: yBottom + h / 2,
              xScale: Math.max(1, w / 2 - sw / 2),
              yScale: Math.max(1, h / 2 - sw / 2),
              borderColor: ink,
              borderWidth: sw,
            });
          }
        }
      }

      const pdfBytes = await pdfDocLib.save();
      const blob = new Blob(
        [pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength)],
        { type: 'application/pdf' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdfFileName.replace(/\.(pdf|docx)$/i, '') + '-signed.pdf';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      // Track successful download with breakdown of field types used
      const fieldCounts = fields.reduce((acc, f) => {
        acc[f.type] = (acc[f.type] || 0) + 1;
        return acc;
      }, {});
      trackEvent('pdf_downloaded', {
        source_type: sourceType,
        total_fields: fields.length,
        signature_count: fieldCounts.signature || 0,
        text_count: fieldCounts.text || 0,
        date_count: fieldCounts.date || 0,
        page_count: displayPageCount,
      });
    } catch (err) {
      console.error('PDF save error:', err);
      showError('Error creating signed PDF: ' + (err.message || err));
      trackEvent('pdf_download_error', { error: String(err.message || err) });
    }
    setIsLoading(false);
  };

  const resetAll = () => {
    setPdfDoc(null);
    setPdfFile(null);
    setPdfFileName('');
    setPages([]);
    setFields([]);
    setCurrentPage(0);
    setActiveTool(null);
    setSourceType(null);
  };

  // ============ UI ============

  // Drag-and-drop onto the upload box uses the same path as the file picker
  const [dragOver, setDragOver] = useState(false);
  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length) handleFileUpload({ target: { files, value: '' } });
  };

  // Landing / upload screen
  if (pages.length === 0) {
    return (
      <>
      <ErrorBanner message={errorMsg} onClose={() => setErrorMsg('')} />
      <div style={{
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #faf8f3 0%, #f0ebe0 100%)',
        fontFamily: 'Inter, system-ui, sans-serif',
        color: '#1a1a1a',
      }}>
        <main>
          {/* Hero + upload */}
          <section style={{
            minHeight: 'min(100vh, 900px)',
            padding: '56px 20px 40px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <div style={{ maxWidth: 640, width: '100%', textAlign: 'center' }}>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 16px',
                background: '#1a1a1a',
                color: '#f5f1e8',
                borderRadius: 999,
                fontSize: 12,
                letterSpacing: '0.15em',
                textTransform: 'uppercase',
                marginBottom: 32,
              }}>
                <FileSignature size={14} aria-hidden="true" /> Free PDF &amp; Word signer
              </div>

              <h1 style={{
                fontFamily: 'Fraunces, Georgia, serif',
                fontSize: 'clamp(48px, 8vw, 84px)',
                lineHeight: 0.95,
                fontWeight: 600,
                color: '#1a1a1a',
                margin: '0 0 24px',
                letterSpacing: '-0.03em',
              }}>
                Sign any document,<br />
                <em style={{ fontStyle: 'italic', color: '#8b6f3f' }}>in seconds.</em>
              </h1>

              <p style={{
                fontSize: 18,
                color: '#5a5550',
                margin: '0 auto 48px',
                lineHeight: 1.5,
                maxWidth: 500,
              }}>
                Sign PDF and Word documents online for free. Add your signature, text, dates and check marks,
                then download a signed PDF. No account, and your file never leaves your browser.
              </p>

              <label
                htmlFor="pdf-upload"
                onDragOver={(e) => { e.preventDefault(); if (!dragOver) setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                style={{
                  display: 'block',
                  border: `2px dashed ${dragOver ? '#8b6f3f' : '#c4b89a'}`,
                  borderRadius: 16,
                  padding: '56px 32px',
                  background: dragOver ? '#fff6e6' : '#fffdf7',
                  cursor: 'pointer',
                  transition: 'all 0.2s',
                  marginBottom: 24,
                }}
              >
                <Upload size={32} color="#8b6f3f" style={{ marginBottom: 12 }} aria-hidden="true" />
                <div style={{ fontSize: 18, fontWeight: 600, color: '#1a1a1a', marginBottom: 6 }}>
                  {isLoading ? (statusMsg || 'Loading…') : dragOver ? 'Drop to open' : 'Click to upload a PDF or DOCX'}
                </div>
                <div style={{ fontSize: 14, color: '#8a857f' }}>
                  or drag and drop here · signed output is always a PDF
                </div>
                <div style={{
                  marginTop: 14,
                  fontSize: 11,
                  color: '#a39888',
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  display: 'flex',
                  gap: 14,
                  justifyContent: 'center',
                  flexWrap: 'wrap',
                }}>
                  <span style={{ opacity: pdfJsLoaded ? 1 : 0.4 }}>
                    {pdfJsLoaded ? '✓' : '○'} PDF
                  </span>
                  <span style={{ opacity: (mammothLoaded && html2canvasLoaded) ? 1 : 0.4 }}>
                    {(mammothLoaded && html2canvasLoaded) ? '✓' : '○'} DOCX
                  </span>
                  <span style={{ opacity: pdfLibLoaded ? 1 : 0.4 }}>
                    {pdfLibLoaded ? '✓' : '○'} Signer
                  </span>
                </div>
                <input
                  id="pdf-upload"
                  type="file"
                  accept="application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pdf,.docx"
                  onChange={handleFileUpload}
                  style={{ display: 'none' }}
                  ref={fileInputRef}
                />
              </label>

              <div style={{
                display: 'flex',
                justifyContent: 'center',
                gap: 32,
                flexWrap: 'wrap',
                fontSize: 13,
                color: '#8a857f',
              }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Check size={14} color="#8b6f3f" aria-hidden="true" /> PDF &amp; Word docs
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Check size={14} color="#8b6f3f" aria-hidden="true" /> Draw or type
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Check size={14} color="#8b6f3f" aria-hidden="true" /> 100% private
                </span>
              </div>
            </div>
          </section>

          {/* How it works */}
          <section aria-labelledby="how-heading" style={{ padding: '24px 20px 72px' }}>
            <div style={{ maxWidth: 920, margin: '0 auto' }}>
              <h2 id="how-heading" style={landingH2}>How to sign a PDF or Word document</h2>
              <ol style={{
                listStyle: 'none',
                padding: 0,
                margin: 0,
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: 16,
              }}>
                {HOW_IT_WORKS.map((step, i) => (
                  <li key={step.title} style={{
                    background: '#fffdf7',
                    border: '1px solid #e5ded0',
                    borderRadius: 14,
                    padding: '22px 22px 20px',
                  }}>
                    <div style={{
                      fontFamily: 'Fraunces, Georgia, serif',
                      fontSize: 15,
                      fontStyle: 'italic',
                      color: '#8b6f3f',
                      marginBottom: 8,
                    }}>
                      Step {i + 1}
                    </div>
                    <h3 style={{ fontSize: 17, fontWeight: 600, margin: '0 0 6px' }}>{step.title}</h3>
                    <p style={{ fontSize: 14, lineHeight: 1.55, color: '#5a5550', margin: 0 }}>{step.body}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* FAQ */}
          <section aria-labelledby="faq-heading" style={{ padding: '0 20px 88px' }}>
            <div style={{ maxWidth: 720, margin: '0 auto' }}>
              <h2 id="faq-heading" style={landingH2}>Questions</h2>
              {FAQS.map((item) => (
                <details key={item.q} style={{
                  borderTop: '1px solid #e0d8c6',
                  padding: '16px 2px',
                }}>
                  <summary style={{ fontSize: 16, fontWeight: 600, cursor: 'pointer' }}>{item.q}</summary>
                  <p style={{ fontSize: 15, lineHeight: 1.6, color: '#5a5550', margin: '10px 0 0' }}>{item.a}</p>
                </details>
              ))}
            </div>
          </section>
        </main>

        <footer style={{
          borderTop: '1px solid #e0d8c6',
          padding: '24px 20px 32px',
          textAlign: 'center',
          fontSize: 13,
          color: '#8a857f',
        }}>
          Free online PDF and Word signer. Your documents are processed in your browser and never uploaded.
        </footer>
      </div>
      </>
    );
  }

  // Editor view
  return (
    <div style={{
      height: '100vh',
      overflow: 'hidden',
      background: '#f5f1e8',
      fontFamily: 'Inter, system-ui, sans-serif',
      display: 'flex',
      flexDirection: 'column',
    }}>
      <ErrorBanner message={errorMsg} onClose={() => setErrorMsg('')} />
      {/* Top bar */}
      <header style={{
        background: '#1a1a1a',
        color: '#f5f1e8',
        padding: '14px 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 12,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <FileSignature size={18} color="#d4a574" />
          <div style={{ minWidth: 0 }}>
            <div style={{
              fontFamily: 'Fraunces, serif',
              fontSize: 18,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: 300,
            }}>
              {pdfFileName}
            </div>
            <div style={{ fontSize: 11, color: '#a39888', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
              {sourceType === 'docx' ? 'DOCX → PDF' : 'PDF'} · {displayPageCount} page{displayPageCount !== 1 ? 's' : ''} · {fields.length} field{fields.length !== 1 ? 's' : ''}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={resetAll}
            style={{
              background: 'transparent',
              color: '#f5f1e8',
              border: '1px solid #3a3a3a',
              padding: '8px 14px',
              borderRadius: 8,
              fontSize: 13,
              cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            New document
          </button>
          <button
            onClick={downloadSignedPdf}
            disabled={isLoading || fields.length === 0}
            style={{
              background: fields.length === 0 ? '#3a3a3a' : '#d4a574',
              color: fields.length === 0 ? '#7a7568' : '#1a1a1a',
              border: 'none',
              padding: '8px 18px',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 600,
              cursor: fields.length === 0 ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Download size={14} />
            {isLoading ? 'Preparing...' : 'Download Signed PDF'}
          </button>
        </div>
      </header>

      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {/* Sidebar */}
        <aside style={{
          width: 220,
          background: '#ffffff',
          borderRight: '1px solid #e5ded0',
          padding: '20px 16px',
          flexShrink: 0,
        }}>
          <div style={{
            fontSize: 11,
            letterSpacing: '0.15em',
            textTransform: 'uppercase',
            color: '#8a857f',
            marginBottom: 12,
            fontWeight: 600,
          }}>
            Tools
          </div>

          <ToolButton
            icon={<PenLine size={16} />}
            label="Signature"
            sublabel={savedSignature ? 'Saved ✓' : 'Set up first'}
            shortcut="S"
            active={activeTool === 'signature'}
            onClick={() => chooseTool('signature')}
          />
          <ToolButton
            icon={<Type size={16} />}
            label="Text"
            sublabel="Add any text"
            shortcut="T"
            active={activeTool === 'text'}
            onClick={() => chooseTool('text')}
          />
          <ToolButton
            icon={<Calendar size={16} />}
            label="Date"
            sublabel="Today's date"
            shortcut="D"
            active={activeTool === 'date'}
            onClick={() => chooseTool('date')}
          />
          <ToolButton
            icon={<Check size={16} />}
            label="Check mark"
            sublabel="Tick a box"
            shortcut="C"
            active={activeTool === 'check'}
            onClick={() => chooseTool('check')}
          />
          <ToolButton
            icon={<Circle size={16} />}
            label="Circle"
            sublabel="Circle an answer"
            shortcut="O"
            active={activeTool === 'circle'}
            onClick={() => chooseTool('circle')}
          />

          {savedSignature && (
            <div style={{ marginTop: 20 }}>
              <div style={{
                fontSize: 11,
                letterSpacing: '0.15em',
                textTransform: 'uppercase',
                color: '#8a857f',
                marginBottom: 8,
                fontWeight: 600,
              }}>
                Your signature
              </div>
              <div style={{
                border: '1px solid #e5ded0',
                borderRadius: 8,
                padding: 8,
                background: '#fafaf7',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: 60,
              }}>
                <img src={savedSignature.data} alt="signature" style={{ maxHeight: 44, maxWidth: '100%' }} />
              </div>
              <button
                onClick={() => { setSavedSignature(null); setShowSignatureModal(true); }}
                style={{
                  width: '100%',
                  marginTop: 6,
                  background: 'transparent',
                  color: '#8b6f3f',
                  border: 'none',
                  padding: '6px',
                  fontSize: 12,
                  cursor: 'pointer',
                  fontWeight: 500,
                }}
              >
                Change signature
              </button>
            </div>
          )}

          {/* Page nav — jumps to a page in the scrolling view */}
          {displayPageCount > 1 && (
            <div style={{ marginTop: 24 }}>
              <div style={{
                fontSize: 11,
                letterSpacing: '0.15em',
                textTransform: 'uppercase',
                color: '#8a857f',
                marginBottom: 8,
                fontWeight: 600,
              }}>
                Pages
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflowY: 'auto' }}>
                {Array.from({ length: displayPageCount }, (_, idx) => (
                  <button
                    key={idx}
                    onClick={() => scrollToPage(idx)}
                    style={{
                      padding: '8px 10px',
                      background: currentPage === idx ? '#1a1a1a' : '#fafaf7',
                      color: currentPage === idx ? '#f5f1e8' : '#1a1a1a',
                      border: '1px solid',
                      borderColor: currentPage === idx ? '#1a1a1a' : '#e5ded0',
                      borderRadius: 6,
                      fontSize: 12,
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontWeight: 500,
                    }}
                  >
                    Page {idx + 1}
                    {fieldsOnPage(idx) > 0 && (
                      <span style={{
                        float: 'right',
                        background: currentPage === idx ? '#d4a574' : '#8b6f3f',
                        color: currentPage === idx ? '#1a1a1a' : '#fff',
                        borderRadius: 999,
                        padding: '0 6px',
                        fontSize: 10,
                      }}>
                        {fieldsOnPage(idx)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Main document area — every page in one scroll */}
        <main
          ref={mainScrollRef}
          onScroll={handleMainScroll}
          style={{ flex: 1, overflow: 'auto', padding: 32, minWidth: 0 }}
        >
          {activeTool && (
            <div style={{
              position: 'sticky',
              top: 0,
              zIndex: 5,
              background: '#d4a574',
              color: '#1a1a1a',
              padding: '10px 16px',
              borderRadius: 8,
              marginBottom: 16,
              fontSize: 13,
              fontWeight: 600,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
            }}>
              <span>
                Adding {TOOL_LABELS[activeTool] || activeTool} · click anywhere to add more
                <span style={{ fontWeight: 400, opacity: 0.75 }}> · Esc when you're done</span>
              </span>
              <button
                onClick={() => setActiveTool(null)}
                style={{
                  background: '#1a1a1a',
                  color: '#f5f1e8',
                  border: 'none',
                  padding: '4px 10px',
                  borderRadius: 4,
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                Done
              </button>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 28, paddingBottom: 48 }}>
            {pages.map((page, pageIndex) => (
              <div
                key={pageIndex}
                data-page-anchor={page.kind === 'docx' ? undefined : pageIndex}
                onClick={(e) => handlePageClick(e, pageIndex)}
                style={{
                  position: 'relative',
                  width: page.width,
                  height: page.height,
                  flexShrink: 0,
                  background: '#fff',
                  boxShadow: '0 10px 40px rgba(26, 26, 26, 0.12)',
                  cursor: activeTool ? 'crosshair' : 'default',
                }}
              >
                {page.kind === 'docx' ? (
                  <>
                    {page.chunks.map((src, i) => (
                      <img
                        key={i}
                        src={src}
                        alt={`Page ${i + 1}`}
                        draggable={false}
                        style={{
                          position: 'absolute', left: 0, top: i * page.pageHeight,
                          width: '100%', height: page.pageHeight, display: 'block', pointerEvents: 'none',
                        }}
                      />
                    ))}
                    {/* invisible anchors so the sidebar can jump to each page */}
                    {Array.from({ length: page.pageCount }, (_, i) => (
                      <div key={`a${i}`} data-page-anchor={i}
                        style={{ position: 'absolute', top: i * page.pageHeight, left: 0, width: 1, height: 1, pointerEvents: 'none' }} />
                    ))}
                    {Array.from({ length: page.pageCount - 1 }, (_, i) => (
                      <PageBreakLine key={`b${i}`} top={(i + 1) * page.pageHeight} nextPage={i + 2} />
                    ))}
                  </>
                ) : (
                  <img
                    src={page.dataUrl}
                    alt={`Page ${pageIndex + 1}`}
                    style={{ width: '100%', height: '100%', display: 'block', pointerEvents: 'none' }}
                    draggable={false}
                  />
                )}
                {fields.filter(f => f.pageIndex === pageIndex).map(field => (
                  <FieldOverlay
                    key={field.id}
                    field={field}
                    onDragStart={(e) => handleFieldMouseDown(e, field.id, 'drag')}
                    onResizeStart={(e) => handleFieldMouseDown(e, field.id, 'resize')}
                    onDelete={() => deleteField(field.id)}
                    onValueChange={(v) => updateFieldValue(field.id, v)}
                    onAutoFit={(text) => autoFitField(field.id, text)}
                  />
                ))}
              </div>
            ))}
          </div>
        </main>
      </div>

      {/* Signature Modal */}
      {showSignatureModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(26, 26, 26, 0.6)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100,
          padding: 20,
        }}>
          <div style={{
            background: '#fffdf7',
            borderRadius: 16,
            padding: 32,
            maxWidth: 560,
            width: '100%',
            boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{
                fontFamily: 'Fraunces, serif',
                fontSize: 28,
                fontWeight: 600,
                margin: 0,
                color: '#1a1a1a',
              }}>
                Create your signature
              </h2>
              <button
                onClick={() => setShowSignatureModal(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 4,
                  color: '#5a5550',
                }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: 4, marginBottom: 16, borderBottom: '1px solid #e5ded0' }}>
              <TabButton active={signatureTab === 'draw'} onClick={() => setSignatureTab('draw')}>
                Draw
              </TabButton>
              <TabButton active={signatureTab === 'type'} onClick={() => setSignatureTab('type')}>
                Type
              </TabButton>
            </div>

            {signatureTab === 'draw' ? (
              <div>
                <canvas
                  ref={sigCanvasRef}
                  width={520}
                  height={200}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={stopDrawing}
                  style={{
                    width: '100%',
                    height: 200,
                    border: '1px solid #e5ded0',
                    borderRadius: 8,
                    background: '#ffffff',
                    cursor: 'crosshair',
                    touchAction: 'none',
                  }}
                />
                <div style={{ fontSize: 12, color: '#8a857f', marginTop: 8, textAlign: 'center' }}>
                  Draw your signature with your mouse or finger
                </div>
              </div>
            ) : (
              <div>
                <input
                  type="text"
                  value={typedSignature}
                  onChange={(e) => setTypedSignature(e.target.value)}
                  placeholder="Type your full name"
                  style={{
                    width: '100%',
                    padding: '12px 14px',
                    fontSize: 15,
                    border: '1px solid #e5ded0',
                    borderRadius: 8,
                    marginBottom: 12,
                    fontFamily: 'inherit',
                    boxSizing: 'border-box',
                    outline: 'none',
                  }}
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {['Caveat', 'Dancing Script', 'Great Vibes', 'Sacramento', 'Homemade Apple'].map(font => (
                    <button
                      key={font}
                      onClick={() => setTypedFont(font)}
                      style={{
                        padding: '16px 12px',
                        border: typedFont === font ? '2px solid #8b6f3f' : '1px solid #e5ded0',
                        borderRadius: 8,
                        background: typedFont === font ? '#fffaf0' : '#ffffff',
                        cursor: 'pointer',
                        fontFamily: `"${font}", cursive`,
                        fontSize: 24,
                        color: '#1a1a1a',
                        textAlign: 'center',
                        minHeight: 60,
                      }}
                    >
                      {typedSignature || 'Signature'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, marginTop: 20, justifyContent: 'space-between' }}>
              {signatureTab === 'draw' ? (
                <button
                  onClick={clearSignatureCanvas}
                  style={{
                    background: 'transparent',
                    color: '#5a5550',
                    border: '1px solid #e5ded0',
                    padding: '10px 18px',
                    borderRadius: 8,
                    fontSize: 13,
                    cursor: 'pointer',
                    fontWeight: 500,
                  }}
                >
                  Clear
                </button>
              ) : <div />}
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  onClick={() => setShowSignatureModal(false)}
                  style={{
                    background: 'transparent',
                    color: '#5a5550',
                    border: '1px solid #e5ded0',
                    padding: '10px 18px',
                    borderRadius: 8,
                    fontSize: 13,
                    cursor: 'pointer',
                    fontWeight: 500,
                  }}
                >
                  Cancel
                </button>
                <button
                  onClick={saveSignature}
                  style={{
                    background: '#1a1a1a',
                    color: '#f5f1e8',
                    border: 'none',
                    padding: '10px 20px',
                    borderRadius: 8,
                    fontSize: 13,
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  Save signature
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ErrorBanner({ message, onClose }) {
  if (!message) return null;
  return (
    <div role="alert" style={{
      position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)',
      zIndex: 200, maxWidth: 560, width: 'calc(100% - 32px)',
      background: '#fff4f2', border: '1px solid #e8b4ab', color: '#7a2318',
      borderRadius: 10, padding: '12px 14px', fontSize: 14, lineHeight: 1.45,
      boxShadow: '0 8px 24px rgba(0,0,0,0.12)', display: 'flex', gap: 10, alignItems: 'flex-start',
      fontFamily: 'Inter, system-ui, sans-serif',
    }}>
      <div style={{ flex: 1 }}>{message}</div>
      <button onClick={onClose} aria-label="Dismiss" style={{
        background: 'transparent', border: 'none', color: '#7a2318', cursor: 'pointer', padding: 2, display: 'flex',
      }}><X size={16} /></button>
    </div>
  );
}

function ToolButton({ icon, label, sublabel, active, onClick, shortcut }) {
  return (
    <button
      onClick={onClick}
      style={{
        width: '100%',
        padding: '12px 12px',
        marginBottom: 6,
        background: active ? '#1a1a1a' : 'transparent',
        color: active ? '#f5f1e8' : '#1a1a1a',
        border: '1px solid',
        borderColor: active ? '#1a1a1a' : '#e5ded0',
        borderRadius: 8,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        textAlign: 'left',
        transition: 'all 0.15s',
      }}
    >
      <div style={{
        background: active ? '#d4a574' : '#fafaf7',
        color: active ? '#1a1a1a' : '#8b6f3f',
        padding: 6,
        borderRadius: 6,
        display: 'flex',
      }}>
        {icon}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{label}</div>
        <div style={{ fontSize: 11, opacity: 0.7 }}>{sublabel}</div>
      </div>
      {shortcut && (
        <kbd
          title={`Shortcut: ${shortcut}`}
          style={{
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 10,
            fontWeight: 600,
            minWidth: 18,
            textAlign: 'center',
            padding: '2px 5px',
            borderRadius: 4,
            border: '1px solid',
            borderColor: active ? '#5a5550' : '#e5ded0',
            color: active ? '#d4a574' : '#8a857f',
            background: active ? 'transparent' : '#fafaf7',
          }}
        >
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

function TabButton({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '10px 18px',
        background: 'transparent',
        border: 'none',
        borderBottom: active ? '2px solid #8b6f3f' : '2px solid transparent',
        color: active ? '#1a1a1a' : '#8a857f',
        cursor: 'pointer',
        fontSize: 14,
        fontWeight: 600,
        marginBottom: -1,
      }}
    >
      {children}
    </button>
  );
}

function PageBreakLine({ top, nextPage }) {
  // Dashed marker showing where the PDF will start a new page
  return (
    <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top, height: 0, pointerEvents: 'none', zIndex: 1 }}>
      <div style={{ borderTop: '2px dashed #c0563f', opacity: 0.75 }} />
      <div style={{
        position: 'absolute', left: '100%', top: -11, marginLeft: 10, whiteSpace: 'nowrap',
        fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', color: '#c0563f',
        background: '#fff4f0', border: '1px solid #efc6bb', borderRadius: 999, padding: '2px 8px',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}>
        Page {nextPage} starts
      </div>
    </div>
  );
}

function MarkGraphic({ type, width, height }) {
  // Check marks and circles stretch with their box; the line stays a fixed weight
  const sw = markStroke(width, height);
  if (type === 'check') {
    return (
      <svg width={width} height={height} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}>
        <polyline
          points={`${0.14 * width},${0.55 * height} ${0.4 * width},${0.8 * height} ${0.86 * width},${0.2 * height}`}
          fill="none" stroke="#111111" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg width={width} height={height} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}>
      <ellipse
        cx={width / 2} cy={height / 2}
        rx={Math.max(1, width / 2 - sw / 2)} ry={Math.max(1, height / 2 - sw / 2)}
        fill="none" stroke="#111111" strokeWidth={sw}
      />
    </svg>
  );
}

function FieldOverlay({ field, onDragStart, onResizeStart, onDelete, onValueChange, onAutoFit }) {
  const [editing, setEditing] = useState(!!field.autoEdit);
  const [localValue, setLocalValue] = useState(field.value || '');
  const isText = isTextField(field);
  const isMark = field.type === 'check' || field.type === 'circle';
  const fontPx = textFontPx(field.height);

  // Keep local value in sync when external value changes
  useEffect(() => {
    setLocalValue(field.value || '');
  }, [field.value]);

  const commitEdit = () => {
    // A text box left empty is removed, so clicking around never leaves clutter
    if (field.type === 'text' && !localValue.trim()) {
      onDelete();
      return;
    }
    onValueChange(localValue);
    onAutoFit && onAutoFit(localValue);
    setEditing(false);
  };

  const textStyle = {
    fontFamily: TEXT_FONT_STACK,
    fontSize: fontPx,
    lineHeight: 1,
    color: '#111111',
    whiteSpace: 'nowrap',
  };

  return (
    <div
      style={{
        position: 'absolute',
        left: field.x,
        top: field.y,
        width: field.width,
        height: field.height,
        // outline (not border) so the box's contents line up exactly with the PDF
        outline: isMark ? '1px dashed rgba(139, 111, 63, 0.55)' : '2px dashed #8b6f3f',
        background: isMark ? 'transparent' : 'rgba(212, 165, 116, 0.1)',
        borderRadius: isMark ? 2 : 4,
        cursor: editing ? 'text' : 'move',
        display: 'flex',
        alignItems: 'center',
        justifyContent: field.type === 'signature' ? 'center' : 'flex-start',
        padding: field.type === 'signature' ? 2 : isText ? `0 ${TEXT_PAD_X}px` : 0,
        boxSizing: 'border-box',
        zIndex: 2,
      }}
      onMouseDown={(e) => !editing && onDragStart(e)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={() => isText && setEditing(true)}
    >
      {field.type === 'signature' && field.value?.data && (
        <img
          src={field.value.data}
          alt="signature"
          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', pointerEvents: 'none' }}
          draggable={false}
        />
      )}
      {isMark && <MarkGraphic type={field.type} width={field.width} height={field.height} />}
      {isText && (
        editing ? (
          <input
            autoFocus
            type="text"
            value={localValue}
            placeholder={field.type === 'date' ? 'Date' : 'Type here...'}
            onChange={(e) => {
              setLocalValue(e.target.value);
              onAutoFit && onAutoFit(e.target.value); // widen the box as you type
            }}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); commitEdit(); }
              if (e.key === 'Escape') {
                if (field.type === 'text' && !(field.value || '').trim()) { onDelete(); return; }
                setLocalValue(field.value || '');
                onAutoFit && onAutoFit(field.value || '');
                setEditing(false);
              }
            }}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              ...textStyle,
              width: '100%',
              height: '100%',
              border: 'none',
              outline: 'none',
              background: 'transparent',
              padding: 0,
              margin: 0,
              minWidth: 0,
            }}
          />
        ) : (
          <div
            style={{
              ...textStyle,
              width: '100%',
              color: field.value ? '#111111' : '#8a857f',
              fontStyle: field.value ? 'normal' : 'italic',
              overflow: 'hidden',
              pointerEvents: 'none',
            }}
          >
            {field.value || (field.type === 'date' ? 'Date' : 'Type here...')}
          </div>
        )
      )}

      {/* Controls */}
      <div style={{
        position: 'absolute',
        top: -28,
        right: 0,
        display: 'flex',
        gap: 2,
      }}>
        {isText && !editing && (
          <button
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); setEditing(true); }}
            style={{
              background: '#1a1a1a',
              color: '#f5f1e8',
              border: 'none',
              borderRadius: 4,
              padding: '2px 6px',
              fontSize: 10,
              cursor: 'pointer',
              display: 'flex',
            }}
            title="Edit text"
          >
            <Type size={11} />
          </button>
        )}
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onDelete(); }}
          style={{
            background: '#c44545',
            color: '#fff',
            border: 'none',
            borderRadius: 4,
            padding: '2px 6px',
            fontSize: 10,
            cursor: 'pointer',
            display: 'flex',
          }}
          title="Delete"
        >
          <Trash2 size={11} />
        </button>
      </div>

      {/* Resize handle — on text boxes it changes the text size */}
      {!editing && (
        <div
          onMouseDown={onResizeStart}
          title={isText ? 'Drag to change text size' : 'Drag to resize'}
          style={{
            position: 'absolute',
            bottom: -6,
            right: -6,
            width: 12,
            height: 12,
            background: '#8b6f3f',
            border: '2px solid #fff',
            borderRadius: '50%',
            cursor: isText ? 'ns-resize' : 'nwse-resize',
          }}
        />
      )}
    </div>
  );
}
