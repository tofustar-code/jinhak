// 워드(docx)로 내보내기. 글, 글자 크기, 굵기, 색, 표, 그림을 옮깁니다. 구글 문서에서도 열립니다.
import { paraText } from './hwpx.js';
import { pack, zip } from './zip.js';

const esc = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const kids = (n, name) => [...n.children].filter((c) => c.localName === name);
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export async function toDocx(doc) {
  const media = new Map();
  let no = 0;
  const run = (s, l) => `<w:r><w:rPr><w:rFonts w:ascii="맑은 고딕" w:hAnsi="맑은 고딕" w:eastAsia="맑은 고딕"/>${l.bold ? '<w:b/>' : ''}<w:color w:val="${l.color.slice(1)}"/><w:sz w:val="${Math.round(l.size * 2)}"/></w:rPr>${s.split('\n').map((x, i) => `${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(x)}</w:t>`).join('')}</w:r>`;
  async function para(p, width) {
    const l = doc.look(p), s = paraText(p), out = [], pr = `<w:pPr><w:spacing w:after="60" w:line="300" w:lineRule="auto"/><w:jc w:val="${l.align === 'left' ? 'both' : l.align}"/></w:pPr>`;
    if (s) out.push(`<w:p>${pr}${run(s, l)}</w:p>`);
    for (const r of kids(p, 'run')) for (const o of r.children) {
      if (o.localName === 'tbl') out.push(await table(o, width), '<w:p/>');
      else if (o.localName === 'pic') out.push(await picture(o, width, pr));
      else if (!['t', 'secPr', 'ctrl'].includes(o.localName)) for (const sub of o.getElementsByTagNameNS('*', 'subList')) for (const q of kids(sub, 'p')) out.push(await para(q, width));
    }
    return out.join('') || `<w:p>${pr}</w:p>`;
  }
  async function picture(o, width, pr) {
    const id = [...o.getElementsByTagNameNS('*', 'img')][0]?.getAttribute('binaryItemIDRef'), img = id && await doc.image(id), sz = kids(o, 'sz')[0];
    if (!img) return '';
    const name = `image${id.replace(/\W/g, '')}.${img.type.split('/')[1]}`;
    if (!media.has(name)) media.set(name, img.data);
    let w = (+sz?.getAttribute('width') || 30000) / 5, h = (+sz?.getAttribute('height') || 20000) / 5; // 1/20포인트
    if (w > width) { h *= width / w; w = width; }
    const size = `cx="${Math.round(w * 635)}" cy="${Math.round(h * 635)}"`;
    no++;
    return `<w:p>${pr}<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${no}" name="그림 ${no}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${no}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="m_${name}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  }
  async function table(t, width) {
    const cols = +t.getAttribute('colCnt') || 1, cells = kids(t, 'tr').map((tr) => kids(tr, 'tc').map((tc) => { const a = kids(tc, 'cellAddr')[0], s = kids(tc, 'cellSpan')[0], z = kids(tc, 'cellSz')[0]; return { tc, col: +a?.getAttribute('colAddr') || 0, row: +a?.getAttribute('rowAddr') || 0, cs: +s?.getAttribute('colSpan') || 1, rs: +s?.getAttribute('rowSpan') || 1, w: +z?.getAttribute('width') || 0 }; }));
    const grid = Array(cols).fill(0), flat = cells.flat();
    flat.filter((c) => c.cs === 1).forEach((c) => { grid[c.col] = Math.max(grid[c.col], c.w / 5); });
    const sum = grid.reduce((a, b) => a + b, 0), scale = sum ? Math.min(1, width / sum) : 0, ws = grid.map((g) => Math.max(200, Math.round(scale ? (g || 800) * scale : width / cols)));
    const span = (c) => ws.slice(c.col, c.col + c.cs).reduce((a, b) => a + b, 0);
    let out = `<w:tbl><w:tblPr><w:tblW w:w="${ws.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="8B9197"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${ws.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
    for (let r = 0; r < cells.length; r++) {
      out += '<w:tr>';
      for (let c = 0; c < cols;) {
        const x = flat.find((k) => k.col === c && r >= k.row && r < k.row + k.rs);
        if (!x) { out += `<w:tc><w:tcPr><w:tcW w:w="${ws[c]}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`; c++; continue; }
        let inner = '<w:p/>';
        if (x.row === r) { inner = ''; for (const sub of kids(x.tc, 'subList')) for (const p of kids(sub, 'p')) inner += await para(p, Math.max(200, span(x) - 220)); if (!inner.endsWith('</w:p>') && !inner.endsWith('<w:p/>')) inner += '<w:p/>'; }
        out += `<w:tc><w:tcPr><w:tcW w:w="${span(x)}" w:type="dxa"/>${x.cs > 1 ? `<w:gridSpan w:val="${x.cs}"/>` : ''}${x.rs > 1 ? `<w:vMerge${x.row === r ? ' w:val="restart"' : ''}/>` : ''}<w:vAlign w:val="center"/></w:tcPr>${inner}</w:tc>`;
        c += x.cs;
      }
      out += '</w:tr>';
    }
    return `${out}</w:tbl>`;
  }
  let body = '';
  for (const s of doc.sections) for (const p of kids(s.xml.documentElement, 'p')) body += await para(p, 9638);
  const files = new Map(), add = async (n, d) => files.set(n, await pack(d));
  await add('[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${['png', 'jpeg', 'gif', 'bmp'].map((e) => `<Default Extension="${e}" ContentType="image/${e}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  await add('_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`);
  await add('word/document.xml', `${X}<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  await add('word/_rels/document.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[...media.keys()].map((n) => `<Relationship Id="m_${n}" Type="${R}/image" Target="media/${n}"/>`).join('')}</Relationships>`);
  for (const [n, d] of media) files.set(`word/media/${n}`, await pack(d));
  return new Blob([zip(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
