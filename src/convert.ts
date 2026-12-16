import {
  BorderStyle,
  HeadingLevel as DocxHeading,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { parseMarkdown, type Block, type HeadingLevel } from './markdown.ts';

const HEADINGS: Record<HeadingLevel, (typeof DocxHeading)[keyof typeof DocxHeading]> = {
  1: DocxHeading.HEADING_1,
  2: DocxHeading.HEADING_2,
  3: DocxHeading.HEADING_3,
  4: DocxHeading.HEADING_4,
  5: DocxHeading.HEADING_5,
  6: DocxHeading.HEADING_6,
};

// Explicit borders so the table is visible without depending on a named Word style.
const BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'auto' };
const BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };

function renderRow(cells: string[], header: boolean): TableRow {
  return new TableRow({
    tableHeader: header,
    children: cells.map(
      (text) =>
        new TableCell({
          borders: BORDERS,
          children: [new Paragraph({ children: [new TextRun({ text, bold: header })] })],
        }),
    ),
  });
}

// One function per block kind. A new kind adds a case here and one in `parseMarkdown`.
function render(block: Block): Paragraph | Table {
  switch (block.kind) {
    case 'heading':
      return new Paragraph({ text: block.text, heading: HEADINGS[block.level] });
    case 'paragraph':
      return new Paragraph({ text: block.text });
    case 'table':
      return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: { ...BORDERS, insideHorizontal: BORDER, insideVertical: BORDER },
        rows: [renderRow(block.header, true), ...block.rows.map((row) => renderRow(row, false))],
      });
  }
}

export async function convert(markdown: string): Promise<Buffer> {
  const document = new Document({ sections: [{ children: parseMarkdown(markdown).map(render) }] });
  return Packer.toBuffer(document);
}
