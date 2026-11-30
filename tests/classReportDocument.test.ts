import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { classReportDocx, classReportHtml, classReportPlainText } from '../src/services/classReportDocument';

test('report preview and Word use the same edited content and preserve the A4 layout', async () => {
  const report = {
    school: 'Trường THCS Xa Dung', place: 'Xa Dung', date: '2026-11-30', period: 'Lớp 6A1 · Tuần 13',
    body: 'I. SĨ SỐ\nĐã đối chiếu A & B.\n<script>alert(1)</script>', teacher: 'Lường Văn Hà',
  };
  const html = classReportHtml(report);
  assert.match(html, /size:A4/);
  assert.match(html, /<h3>I\. SĨ SỐ<\/h3>/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(classReportPlainText(report), /GIÁO VIÊN CHỦ NHIỆM\nLường Văn Hà/);
  const zip = await JSZip.loadAsync(await classReportDocx(report));
  const xml = await zip.file('word/document.xml')!.async('string');
  assert.match(xml, /w:w="11906" w:h="16838"/);
  assert.match(xml, /w:left="1701"/);
  assert.match(xml, /Đã đối chiếu A &amp; B/);
  assert.match(xml, /Lường Văn Hà/);
  assert.match(await zip.file('word/header1.xml')!.async('string'), /w:instr="PAGE"/);
});
