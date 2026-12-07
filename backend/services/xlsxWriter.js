// ============================================================
// A small Excel (.xlsx) writer: no packages. An .xlsx file is a zip of XML files; this writes the few parts
// Excel, LibreOffice and Google Sheets need (workbook, sheets, styles) and zips them with Node's zlib.
// Text is written as inline strings; numbers as numbers; formulas keep a cached value so viewers that do not
// recalculate still show the number.
//   const book = new Workbook(styles);  const sh = book.sheet('Name', { cols: [5, 30], landscape: true });
//   sh.set(1, 1, 'Text', styleIndex); sh.merge(1, 1, 1, 12); sh.formula(5, 2, 'SUM(B3:B4)', 7, styleIndex);
//   const buffer = book.toBuffer();
// ============================================================
const zlib = require('zlib');

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // Characters XML 1.0 does not allow
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, ''); // eslint-disable-line no-control-regex

/** 1 -> "A", 27 -> "AA" */
function colName(c) {
  let s = '';
  for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const ref = (r, c) => `${colName(c)}${r}`;

class Sheet {
  constructor(name, { cols = [], landscape = false, paper = 14, fitWidth = true, margins } = {}) {
    // Sheet names: at most 31 characters, none of : \ / ? * [ ]
    this.name = String(name).replace(/[:\\/?*[\]]/g, ' ').slice(0, 31);
    this.cols = cols;
    this.landscape = landscape;
    this.paper = paper; // 14 = Folio 8.5 x 13 in (PESO's files), 9 = A4, 1 = Letter
    this.fitWidth = fitWidth;
    this.margins = margins || { left: 0.24, right: 0.24, top: 0.3, bottom: 0.3, header: 0.2, footer: 0.2 };
    this.rows = new Map(); // r -> { height, cells: Map(c -> cell) }
    this.merges = [];
    this.images = []; // { data (JPEG Buffer), widthPx, heightPx, xPx, yPx }
  }

  /** Width of columns 1..lastCol in screen pixels (Excel: about 7 px per character + 5). */
  widthPx(lastCol) {
    let px = 0;
    for (let c = 0; c < lastCol; c++) px += Math.trunc((this.cols[c] ?? 8.43) * 7 + 5);
    return px;
  }

  /** A JPEG picture placed at a fixed spot (pixels from the top-left of the sheet). */
  image(data, { widthPx, heightPx, xPx = 0, yPx = 0 }) { this.images.push({ data, widthPx, heightPx, xPx, yPx }); return this; }

  row(r) {
    if (!this.rows.has(r)) this.rows.set(r, { height: null, cells: new Map() });
    return this.rows.get(r);
  }

  height(r, points) { this.row(r).height = points; return this; }

  /** value: string, number, null (empty cell, style only). */
  set(r, c, value, style = 0) { this.row(r).cells.set(c, { value, style }); return this; }

  formula(r, c, f, cached, style = 0) { this.row(r).cells.set(c, { formula: f, value: cached, style }); return this; }

  /** Merges a block; every cell in it gets `style` so borders show on the whole block. */
  merge(r1, c1, r2, c2, style) {
    // Excel refuses a file whose merged blocks overlap ("We found a problem with some content").
    for (const m of this.merges) {
      if (r1 <= m.r2 && m.r1 <= r2 && c1 <= m.c2 && m.c1 <= c2) {
        throw new Error(`Merged cells overlap: ${ref(r1, c1)}:${ref(r2, c2)} and ${m.text}`);
      }
    }
    this.merges.push({ r1, c1, r2, c2, text: `${ref(r1, c1)}:${ref(r2, c2)}` });
    if (style !== undefined) {
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          const cell = this.row(r).cells.get(c);
          if (cell) cell.style = style; else this.set(r, c, null, style);
        }
      }
    }
    return this;
  }

  xml() {
    const out = [];
    out.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
    out.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">');
    out.push(`<sheetPr><pageSetUpPr fitToPage="${this.fitWidth ? 1 : 0}"/></sheetPr>`);
    out.push('<sheetViews><sheetView workbookViewId="0" zoomScale="100"/></sheetViews>');
    out.push('<sheetFormatPr defaultRowHeight="14.4"/>');
    if (this.cols.length) {
      out.push('<cols>');
      this.cols.forEach((w, i) => out.push(`<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`));
      out.push('</cols>');
    }
    out.push('<sheetData>');
    for (const r of [...this.rows.keys()].sort((a, b) => a - b)) {
      const row = this.rows.get(r);
      const ht = row.height ? ` ht="${row.height}" customHeight="1"` : '';
      out.push(`<row r="${r}"${ht}>`);
      for (const c of [...row.cells.keys()].sort((a, b) => a - b)) {
        const cell = row.cells.get(c);
        const s = cell.style ? ` s="${cell.style}"` : '';
        const at = ref(r, c);
        if (cell.formula) {
          out.push(`<c r="${at}"${s}><f>${esc(cell.formula)}</f>${cell.value !== null && cell.value !== undefined ? `<v>${Number(cell.value)}</v>` : ''}</c>`);
        } else if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
          out.push(`<c r="${at}"${s}><v>${cell.value}</v></c>`);
        } else if (cell.value === null || cell.value === undefined || cell.value === '') {
          out.push(`<c r="${at}"${s}/>`);
        } else {
          out.push(`<c r="${at}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(cell.value)}</t></is></c>`);
        }
      }
      out.push('</row>');
    }
    out.push('</sheetData>');
    if (this.merges.length) {
      out.push(`<mergeCells count="${this.merges.length}">`);
      for (const m of this.merges) out.push(`<mergeCell ref="${m.text}"/>`);
      out.push('</mergeCells>');
    }
    out.push('<printOptions horizontalCentered="1"/>');
    const m = this.margins;
    out.push(`<pageMargins left="${m.left}" right="${m.right}" top="${m.top}" bottom="${m.bottom}" header="${m.header}" footer="${m.footer}"/>`);
    out.push(`<pageSetup paperSize="${this.paper}" orientation="${this.landscape ? 'landscape' : 'portrait'}"${this.fitWidth ? ' fitToWidth="1" fitToHeight="0"' : ''}/>`);
    if (this.images.length) out.push('<drawing r:id="rId1"/>');
    out.push('</worksheet>');
    return out.join('');
  }
}

/**
 * styles: { fonts: [xml], fills: [xml] (after the 2 required ones), borders: [xml] (after "none"),
 *           numFmts: [{id, code}], xfs: [{ font, fill, border, numFmt, align: {h, v, wrap} }] }.
 * Style index 0 is Excel's default; xfs[i] becomes index i + 1.
 */
function stylesXml(st) {
  const fonts = ['<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>', ...st.fonts];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', ...(st.fills || [])];
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>', ...(st.borders || [])];
  const numFmts = st.numFmts || [];
  const xf = (x) => {
    const a = x.align || {};
    const align = (a.h || a.v || a.wrap)
      ? `<alignment${a.h ? ` horizontal="${a.h}"` : ''}${a.v ? ` vertical="${a.v}"` : ''}${a.wrap ? ' wrapText="1"' : ''}/>`
      : '';
    return `<xf numFmtId="${x.numFmt || 0}" fontId="${x.font || 0}" fillId="${x.fill || 0}" borderId="${x.border || 0}" xfId="0"`
      + `${x.font ? ' applyFont="1"' : ''}${x.fill ? ' applyFill="1"' : ''}${x.border ? ' applyBorder="1"' : ''}${x.numFmt ? ' applyNumberFormat="1"' : ''}`
      + `${align ? ` applyAlignment="1">${align}</xf>` : '/>'}`;
  };
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + (numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.map((f) => `<numFmt numFmtId="${f.id}" formatCode="${esc(f.code)}"/>`).join('')}</numFmts>` : '')
    + `<fonts count="${fonts.length}">${fonts.join('')}</fonts>`
    + `<fills count="${fills.length}">${fills.join('')}</fills>`
    + `<borders count="${borders.length}">${borders.join('')}</borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${st.xfs.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${st.xfs.map(xf).join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>';
}

const EMU = 9525; // per pixel
function drawingXml(images, firstImage) {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + images.map((im, i) => `<xdr:absoluteAnchor><xdr:pos x="${im.xPx * EMU}" y="${im.yPx * EMU}"/><xdr:ext cx="${im.widthPx * EMU}" cy="${im.heightPx * EMU}"/>`
      + `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="Picture ${firstImage + i}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`
      + `<xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
      + `<xdr:spPr><a:xfrm><a:off x="${im.xPx * EMU}" y="${im.yPx * EMU}"/><a:ext cx="${im.widthPx * EMU}" cy="${im.heightPx * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>`
      + '</xdr:pic><xdr:clientData/></xdr:absoluteAnchor>').join('')
    + '</xdr:wsDr>';
}

class Workbook {
  constructor(styles, { title = '', creator = 'PESO-Link MisOr' } = {}) {
    this.styles = styles;
    this.sheets = [];
    this.title = title;
    this.creator = creator;
  }

  sheet(name, options) { const s = new Sheet(name, options); this.sheets.push(s); return s; }

  files() {
    const n = this.sheets.length;
    const files = [];
    files.push(['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Default Extension="jpeg" ContentType="image/jpeg"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + this.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + this.sheets.map((sh, i) => (sh.images.length ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : '')).join('')
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
      + '</Types>']);
    files.push(['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
      + '</Relationships>']);
    files.push(['docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">'
      + `<dc:title>${esc(this.title)}</dc:title><dc:creator>${esc(this.creator)}</dc:creator></cp:coreProperties>`]);
    files.push(['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<bookViews><workbookView activeTab="0"/></bookViews><sheets>'
      + this.sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
      + '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>']);
    files.push(['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + this.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
      + '</Relationships>']);
    files.push(['xl/styles.xml', stylesXml(this.styles)]);
    this.sheets.forEach((s, i) => files.push([`xl/worksheets/sheet${i + 1}.xml`, s.xml()]));
    // Pictures: sheet -> drawing -> media files
    let media = 0;
    this.sheets.forEach((s, i) => {
      if (!s.images.length) return;
      const rel = (id, type, target) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
      const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
      files.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, `${head}${rel('rId1', 'drawing', `../drawings/drawing${i + 1}.xml`)}</Relationships>`]);
      const first = media + 1;
      const rels = s.images.map((im, k) => {
        media += 1;
        files.push([`xl/media/image${media}.jpeg`, im.data]);
        return rel(`rId${k + 1}`, 'image', `../media/image${media}.jpeg`);
      });
      files.push([`xl/drawings/drawing${i + 1}.xml`, drawingXml(s.images, first)]);
      files.push([`xl/drawings/_rels/drawing${i + 1}.xml.rels`, `${head}${rels.join('')}</Relationships>`]);
    });
    return files;
  }

  toBuffer() { return zip(this.files()); }
}

// ---------- zip (deflate) ----------

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** files: [[path, string or Buffer]] -> zip Buffer. A fixed date (1 Jan 2026) keeps the file the same for the same data. */
function zip(files) {
  const DOS_TIME = 0;
  const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(DOS_TIME, 10); local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, packed);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(DOS_TIME, 12); cen.writeUInt16LE(DOS_DATE, 14);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(packed.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt16LE(0, 30); cen.writeUInt16LE(0, 32);
    cen.writeUInt16LE(0, 34); cen.writeUInt16LE(0, 36); cen.writeUInt32LE(0, 38); cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const cenBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cenBuf.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cenBuf, end]);
}

module.exports = { Workbook, colName, zip, crc32 };
