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

const LINE = { style: BorderStyle.SINGLE, size: 4, color: 'auto' };
const BORDERS = { top: LINE, bottom: LINE, left: LINE, right: LINE };

// Borders are set directly instead of a named table style, which the template may not define.
function renderTable(header: string[], rows: string[][]): Table {
  const row = (cells: string[], isHeader: boolean): TableRow =>
    new TableRow({
      tableHeader: isHeader,
      children: cells.map(
        (text) =>
          new TableCell({
            borders: BORDERS,
            children: [new Paragraph({ children: [new TextRun({ text, bold: isHeader })] })],
          }),
      ),
    });
  return new Table({
    width: { size: '100%', type: WidthType.PERCENTAGE },
    borders: { ...BORDERS, insideHorizontal: LINE, insideVertical: LINE },
    rows: [row(header, true), ...rows.map((r) => row(r, false))],
  });
}

// An empty paragraph whose bottom border spans the text width; the style is fixed on purpose.
function renderBreak(): Paragraph {
  return new Paragraph({
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'auto', space: 1 } },
    spacing: { before: 120, after: 120 },
  });
}

function renderCode(lines: string[]): Paragraph {
  const runs = lines.map((text, i) => new TextRun({ text, font: 'Courier New', break: i > 0 ? 1 : 0 }));
  return new Paragraph({ children: runs });
}

// One function per block kind. A new kind adds a case here and one in `parseMarkdown`.
function render(block: Block): Paragraph | Table {
  switch (block.kind) {
    case 'heading':
      return new Paragraph({ text: block.text, heading: HEADINGS[block.level] });
    case 'paragraph':
      return new Paragraph({ text: block.text });
    case 'table':
      return renderTable(block.header, block.rows);
    case 'code':
      return renderCode(block.lines);
    case 'thematicBreak':
      return renderBreak();
  }
}

export async function convert(markdown: string): Promise<Buffer> {
  const document = new Document({ sections: [{ children: parseMarkdown(markdown).map(render) }] });
  return Packer.toBuffer(document);
}
