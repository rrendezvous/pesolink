'use strict';

// ============================================================
// Hand-written PDF files (no packages), used by PESO's reports (services/pesoReportPdf.js).
// Standard Helvetica fonts (built into every PDF viewer), optional JPEG pictures. No footer: PESO's files have none.
// ============================================================

const { winAnsi, widthOf, pdfString } = require('./nsrpPdf');

const W = 595.2; // A4 portrait, the default page size
const H = 841.92;
const BOLD = 1.07; // Helvetica-Bold is a little wider than Helvetica; wrap with a safety margin

const textWidth = (s, size, bold) => widthOf(winAnsi(s), size) * (bold ? BOLD : 1);

/** Splits text into lines no wider than `width`. Words longer than a line are kept whole. */
function wrap(text, size, width, bold = false) {
  const words = winAnsi(text).split(' ').filter(Boolean);
  const lines = [];
  let cur = '';
  for (let word of words) {
    // A word wider than the column (e.g. a long number) is cut so it stays inside the column
    while (textWidth(word, size, bold) > width && word.length > 1) {
      let n = word.length - 1;
      while (n > 1 && textWidth(word.slice(0, n), size, bold) > width) n -= 1;
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    const next = cur ? `${cur} ${word}` : word;
    if (cur && textWidth(next, size, bold) > width) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

/**
 * pages: arrays of drawing operators (A4 portrait), or { ops, w, h } for another page size.
 * images: pictures (baseline RGB JPEG) every page can draw, e.g. [{ name: 'Im1', data, width, height }].
 */
function writePdf(pages, { title = 'PESO report', images = [] } = {}) {
  const objs = []; // 1-based object bodies
  const add = (body) => { objs.push(body); return objs.length; };
  const catalog = add(null);
  const pagesObj = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const f3 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
  // Pictures (baseline JPEG, RGB): { name: 'Im1', data, width, height }; drawn with `/Im1 Do`.
  const xobjects = images.map((im) => {
    const obj = add(`<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n${im.data.toString('latin1')}\nendstream`);
    return `/${im.name} ${obj} 0 R`;
  });
  const xobjectRes = xobjects.length ? ` /XObject << ${xobjects.join(' ')} >>` : '';
  const kids = [];
  pages.forEach((page) => {
    const ops = Array.isArray(page) ? page : page.ops;
    const pw = page.w || W;
    const ph = page.h || H;
    const content = Buffer.from(ops.join('\n'), 'latin1');
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content.toString('latin1')}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${pw} ${ph}] /Contents ${stream} 0 R /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >>${xobjectRes} >> >>`));
  });
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${pdfString(winAnsi(title))} /Producer ${pdfString('PESO-Link MisOr')} >>`);

  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

module.exports = { wrap, writePdf, textWidth };
