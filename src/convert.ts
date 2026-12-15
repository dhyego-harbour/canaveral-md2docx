import { HeadingLevel as DocxHeading, Document, Packer, Paragraph } from 'docx';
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
// It returns `Paragraph` today; a table returns a `Table`, so widen this type and the section `children` with it.
function render(block: Block): Paragraph {
  switch (block.kind) {
    case 'heading':
      return new Paragraph({ text: block.text, heading: HEADINGS[block.level] });
    case 'paragraph':
      return new Paragraph({ text: block.text });
  }
}

export async function convert(markdown: string): Promise<Buffer> {
  const document = new Document({ sections: [{ children: parseMarkdown(markdown).map(render) }] });
  return Packer.toBuffer(document);
}
