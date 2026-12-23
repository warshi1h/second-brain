function escapePdfLiteralText(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\x7e]/g, " ");
}

/**
 * Builds a compact, standards-compliant multi-page `%PDF-1.4` binary with a
 * valid byte-offset xref table and searchable Type1 Helvetica text streams.
 */
export function buildMultiPagePdfBytes(
  pages: readonly string[],
): Uint8Array {
  if (pages.length === 0) {
    throw new Error("At least one page is required to build a PDF fixture.");
  }

  // Object allocation:
  // 1: Catalog
  // 2: Pages
  // 3: Helvetica Font
  // 4 + i*2: Page (i)
  // 5 + i*2: Content Stream (i)
  const pageObjNumbers: number[] = [];
  const objects: Array<{ readonly num: number; readonly body: string }> = [];

  for (let i = 0; i < pages.length; i += 1) {
    const pageObjNum = 4 + i * 2;
    const contentObjNum = 5 + i * 2;
    pageObjNumbers.push(pageObjNum);

    const lines = pages[i]!
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const streamOps = [
      "BT",
      "/F1 12 Tf",
      "72 720 Td",
      "18 TL",
      ...lines.map((line) => `(${escapePdfLiteralText(line)}) Tj T*`),
      "ET",
    ].join("\n");

    const streamLength = Buffer.byteLength(streamOps, "latin1");

    objects.push({
      num: pageObjNum,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
    });
    objects.push({
      num: contentObjNum,
      body: `<< /Length ${streamLength} >>\nstream\n${streamOps}\nendstream`,
    });
  }

  const allObjects = [
    { num: 1, body: "<< /Type /Catalog /Pages 2 0 R >>" },
    {
      num: 2,
      body: `<< /Type /Pages /Kids [${pageObjNumbers.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageObjNumbers.length} >>`,
    },
    {
      num: 3,
      body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    },
    ...objects,
  ].sort((a, b) => a.num - b.num);

  const chunks: Buffer[] = [];
  const offsets: number[] = [0];
  let cursor = 0;

  const pushAscii = (text: string) => {
    const buf = Buffer.from(text, "latin1");
    chunks.push(buf);
    cursor += buf.byteLength;
  };

  pushAscii("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  for (const obj of allObjects) {
    offsets[obj.num] = cursor;
    pushAscii(`${obj.num} 0 obj\n${obj.body}\nendobj\n`);
  }

  const xrefOffset = cursor;
  const totalEntries = allObjects.length + 1;
  pushAscii(`xref\n0 ${totalEntries}\n`);
  pushAscii("0000000000 65535 f \n");
  for (let num = 1; num < totalEntries; num += 1) {
    const offsetStr = String(offsets[num] ?? 0).padStart(10, "0");
    pushAscii(`${offsetStr} 00000 n \n`);
  }

  pushAscii(
    `trailer\n<< /Size ${totalEntries} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return new Uint8Array(Buffer.concat(chunks));
}
