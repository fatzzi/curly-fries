/**
 * Demo mode has no Sakai server, so "downloading" a file produces a small local stand-in: a two-page
 * PDF for PDFs (so the viewer can be tried) and a short text file for everything else.
 */

function pdf(title: string): string {
  const safe = title.replace(/[()\\]/g, '').slice(0, 60);
  const page = (n: number, contents: number) =>
    `${n} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 420 300]/Contents ${contents} 0 R/Resources<</Font<</F1 7 0 R>>>>>>endobj\n`;
  const text = (n: number, body: string) => {
    const s = `BT /F1 18 Tf 30 240 Td (${body}) Tj ET`;
    return `${n} 0 obj<</Length ${s.length}>>stream\n${s}\nendstream\nendobj\n`;
  };
  return (
    '%PDF-1.4\n' +
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
    '2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj\n' +
    page(3, 5) +
    page(4, 6) +
    text(5, `${safe} - page 1`) +
    text(6, 'Curly Fries demo file - page 2') +
    '7 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n' +
    'trailer<</Root 1 0 R/Size 8>>\n%%EOF\n'
  );
}

export function demoFile(name: string, mime: string | null): ArrayBuffer {
  const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(name);
  const text = isPdf ? pdf(name) : `Curly Fries demo file: ${name}\n`;
  return new TextEncoder().encode(text).buffer as ArrayBuffer;
}
