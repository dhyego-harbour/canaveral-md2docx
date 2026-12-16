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

// One function per block kind. A new kind adds a case here and one in `parseMarkdown`.
// `ruleRun` counts the rules directly before this one. Word merges neighbouring paragraphs with identical borders
// and draws one line under the group, so adjacent rules alternate the border distance to stay separate lines.
function render(block: Block, ruleRun: number): Paragraph | Table {
  switch (block.kind) {
    case 'heading':
      return new Paragraph({ text: block.text, heading: HEADINGS[block.level] });
    case 'paragraph':
      return new Paragraph({ text: block.text });
    case 'rule':
      return new Paragraph({
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'auto', space: 1 + (ruleRun % 2) } },
        spacing: { before: 120, after: 120 },
      });
    case 'code':
      return new Paragraph({
        children: block.lines.map((text, i) => new TextRun({ text, font: 'Courier New', break: i > 0 ? 1 : 0 })),
      });
    case 'table':
      return renderTable(block.header, block.rows);
  }
}

export async function convert(markdown: string): Promise<Buffer> {
  let ruleRun = 0;
  const children = parseMarkdown(markdown).map((block) => {
    const rendered = render(block, ruleRun);
    ruleRun = block.kind === 'rule' ? ruleRun + 1 : 0;
    return rendered;
  });
  const document = new Document({ sections: [{ children }] });
  return Packer.toBuffer(document);
}
