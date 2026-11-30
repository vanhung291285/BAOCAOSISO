export interface ClassReportDocument {
  school: string;
  authority?: string;
  place?: string;
  date: string;
  period: string;
  body: string;
  teacher: string;
}

const title = 'BÁO CÁO';
const subtitle = 'Công tác chủ nhiệm lớp';
const country = 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM';
const motto = 'Độc lập - Tự do - Hạnh phúc';
const recipient = 'Kính gửi: Ban Giám hiệu nhà trường.';
const signature = 'GIÁO VIÊN CHỦ NHIỆM';
const heading = /^(?:[IVX]+)\.\s/;
const escape = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);
const lines = (doc: ClassReportDocument) => doc.body.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const datedLine = (doc: ClassReportDocument) => {
  const [year, month, day] = doc.date.split('-');
  return `${doc.place ? doc.place + ', ' : ''}ngày ${day} tháng ${month} năm ${year}`;
};

export function classReportPlainText(doc: ClassReportDocument) {
  return [doc.authority, doc.school, country, motto, datedLine(doc), '', title, subtitle, doc.period, recipient,
    '', doc.body, '', 'Nơi nhận: Ban Giám hiệu.', signature, doc.teacher].filter(value => value !== undefined).join('\n');
}

export function classReportHtml(doc: ClassReportDocument) {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo công tác chủ nhiệm</title>
  <style>
    @page{size:A4;margin:20mm 20mm 20mm 30mm}
    body{font:13pt/1.25 "Times New Roman",serif;color:#000;margin:0;background:#fff}
    main{padding:20mm 20mm 20mm 30mm;max-width:210mm;box-sizing:border-box;margin:auto}
    header,footer{display:grid;grid-template-columns:39% 61%;gap:0;break-inside:avoid}
    header div,.sign{text-align:center}header{font-size:12pt}
    .motto{font-size:13pt;display:inline-block;border-bottom:1px solid;padding-bottom:3pt}
    h1,h2,.period{text-align:center;margin:0 0 4pt}h1{font-size:14pt}h2{font-size:14pt}
    .date{text-align:right;font-style:italic;margin:10pt 0 16pt}.recipient{text-align:center;margin:10pt 0}
    p{margin:0 0 6pt;text-align:justify;text-indent:1cm}
    h3{font-size:13pt;margin:12pt 0 6pt;break-after:avoid}
    .item{text-indent:0;margin-left:1cm}.sign strong{display:block;margin:18pt 0 36pt}
    footer{margin-top:14pt}.recipient,.period,.date{text-indent:0}
    @media(max-width:650px){main{padding:20px}header{font-size:10pt}.motto{font-size:11pt}}
    @media print{main{padding:0;max-width:none}header{font-size:12pt}.motto{font-size:13pt}}
  </style></head><body><main>
  <header><div>${doc.authority ? escape(doc.authority.toLocaleUpperCase('vi')) + '<br>' : ''}<strong>${escape(doc.school.toLocaleUpperCase('vi'))}</strong></div>
  <div><strong>${country}<br><span class="motto">${motto}</span></strong></div></header>
  <p class="date">${escape(datedLine(doc))}</p>
  <h1>${title}</h1><h2>${subtitle}</h2><p class="period">${escape(doc.period)}</p><p class="recipient">${recipient}</p>
  ${lines(doc).map(line => heading.test(line) ? '<h3>' + escape(line) + '</h3>'
    : `<p${line.startsWith('- ') ? ' class="item"' : ''}>${escape(line)}</p>`).join('')}
  <footer><div><strong>Nơi nhận:</strong><br>- Ban Giám hiệu.</div>
  <div class="sign"><strong>${signature}</strong>${escape(doc.teacher)}</div></footer></main></body></html>`;
}

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const relationshipsNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';

function paragraph(value: string, options: {
  align?: 'left' | 'center' | 'right' | 'both'; bold?: boolean; italic?: boolean;
  size?: number; indent?: boolean; keep?: boolean; before?: number; after?: number; rule?: boolean;
} = {}) {
  return `<w:p><w:pPr>${options.keep ? '<w:keepNext/>' : ''}${options.rule ? '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="2"/></w:pBdr>' : ''}
    <w:spacing w:before="${options.before ?? 0}" w:after="${options.after ?? 120}" w:line="300" w:lineRule="auto"/>
    ${options.indent ? '<w:ind w:firstLine="567"/>' : ''}<w:jc w:val="${options.align ?? 'both'}"/></w:pPr>
    <w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${options.bold ? '<w:b/>' : ''}${options.italic ? '<w:i/>' : ''}
    <w:sz w:val="${(options.size ?? 13) * 2}"/></w:rPr><w:t xml:space="preserve">${escape(value)}</w:t></w:r></w:p>`;
}

function columns(left: string, right: string) {
  return `<w:tbl><w:tblPr><w:tblW w:w="9071" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>
    <w:tblGrid><w:gridCol w:w="3538"/><w:gridCol w:w="5533"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>
    <w:tc><w:tcPr><w:tcW w:w="3538" w:type="dxa"/></w:tcPr>${left}</w:tc>
    <w:tc><w:tcPr><w:tcW w:w="5533" w:type="dxa"/></w:tcPr>${right}</w:tc></w:tr></w:tbl>`;
}

export async function classReportDocx(doc: ClassReportDocument) {
  const { default: JSZip } = await import('jszip');
  const archive = new JSZip();
  const center = { align: 'center', bold: true, keep: true, after: 60 } as const;
  const agency = (doc.authority ? paragraph(doc.authority.toLocaleUpperCase('vi'), { ...center, bold: false, size: 12 }) : '')
    + paragraph(doc.school.toLocaleUpperCase('vi'), { ...center, size: 12 });
  const body = columns(agency, paragraph(country, { ...center, size: 12 }) + paragraph(motto, { ...center, rule: true }))
    + paragraph(datedLine(doc), { align: 'right', italic: true, before: 180, after: 260, keep: true })
    + paragraph(title, { ...center, size: 14 }) + paragraph(subtitle, { ...center, size: 14 })
    + paragraph(doc.period, { ...center, bold: false }) + paragraph(recipient, { align: 'center', keep: true, before: 120 })
    + lines(doc).map(line => heading.test(line) ? paragraph(line, { align: 'left', bold: true, keep: true, before: 180 })
      : paragraph(line, { indent: true })).join('')
    + columns(paragraph('Nơi nhận:', { align: 'left', bold: true, italic: true, keep: true }) +
      paragraph('- Ban Giám hiệu.', { align: 'left' }), paragraph(signature, { ...center, after: 700 }) + paragraph(doc.teacher, center));
  archive.file('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    <Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
    <Override PartName="/word/header2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>`);
  archive.file('_rels/.rels', `<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${relationshipsNamespace}/officeDocument" Target="word/document.xml"/></Relationships>`);
  archive.file('word/_rels/document.xml.rels', `<Relationships xmlns="${packageRelationships}">
    <Relationship Id="rId1" Type="${relationshipsNamespace}/header" Target="header1.xml"/>
    <Relationship Id="rId2" Type="${relationshipsNamespace}/header" Target="header2.xml"/></Relationships>`);
  archive.file('word/header1.xml', `<w:hdr xmlns:w="${wordNamespace}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr="PAGE"><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="26"/></w:rPr><w:t>2</w:t></w:r></w:fldSimple></w:p></w:hdr>`);
  archive.file('word/header2.xml', `<w:hdr xmlns:w="${wordNamespace}"><w:p/></w:hdr>`);
  archive.file('word/document.xml', `<w:document xmlns:w="${wordNamespace}" xmlns:r="${relationshipsNamespace}"><w:body>${body}<w:sectPr>
    <w:headerReference w:type="default" r:id="rId1"/><w:headerReference w:type="first" r:id="rId2"/>
    <w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701" w:header="567" w:footer="567" w:gutter="0"/>
    <w:titlePg/></w:sectPr></w:body></w:document>`);
  return archive.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
