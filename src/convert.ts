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

// One function per block kind. A new kind adds a case here and one in `parseMarkdown`.
const BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'auto' };
const BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };

// No named table style: the template may not have one, so borders are set explicitly.
function renderTable(header: string[], rows: string[][]): Table {
  const cell = (text: string, bold: boolean): TableCell =>
    new TableCell({ borders: BORDERS, children: [new Paragraph({ children: [new TextRun({ text, bold })] })] });
  return new Table({
    // OOXML percentage widths are in fiftieths of a percent, so 5000 is 100%.
    width: { size: 5000, type: WidthType.PERCENTAGE },
    borders: { ...BORDERS, insideHorizontal: BORDER, insideVertical: BORDER },
    rows: [
      new TableRow({ tableHeader: true, children: header.map((text) => cell(text, true)) }),
      ...rows.map((row) => new TableRow({ children: row.map((text) => cell(text, false)) })),
    ],
  });
}

function render(block: Block): Paragraph | Table {
  switch (block.kind) {
    case 'heading':
      return new Paragraph({ text: block.text, heading: HEADINGS[block.level] });
    case 'paragraph':
      return new Paragraph({ text: block.text });
    case 'table':
      return renderTable(block.header, block.rows);
  }
}

export async function convert(markdown: string): Promise<Buffer> {
  const document = new Document({ sections: [{ children: parseMarkdown(markdown).map(render) }] });
  return Packer.toBuffer(document);
}
