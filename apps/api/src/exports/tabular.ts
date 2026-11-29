import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

export type CellValue = string | number | null | undefined;

export interface ExportColumn<T> {
  header: string;
  value: (row: T) => CellValue;
}

/** Spreadsheet apps evaluate cells starting with these characters as formulas. */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function cellText(v: CellValue): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return FORMULA_PREFIX.test(s) ? `'${s}` : s;
}

function csvField(v: CellValue): string {
  const s = cellText(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** UTF-8 with BOM so Excel reads Arabic and Malayalam names correctly. */
export function toCsv<T>(columns: ExportColumn<T>[], rows: T[]): Buffer {
  const lines = [columns.map((c) => csvField(c.header))];
  for (const row of rows) lines.push(columns.map((c) => csvField(c.value(row))));
  return Buffer.from(`\uFEFF${lines.map((l) => l.join(",")).join("\r\n")}\r\n`, "utf8");
}

export async function toXlsx<T>(
  sheetName: string,
  columns: ExportColumn<T>[],
  rows: T[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = columns.map((c) => ({ header: c.header, key: c.header, width: 18 }));
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    const values: Record<string, string | number> = {};
    for (const c of columns) values[c.header] = cellText(c.value(row));
    sheet.addRow(values);
  }
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** Built-in PDF font is Latin-only. Non-Latin text needs an embedded font before PDF is offered for it. */
export async function toPdf<T>(
  title: string,
  columns: ExportColumn<T>[],
  rows: T[],
): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30 });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const colWidth = width / columns.length;
  const rowHeight = 14;
  const drawRow = (values: string[], bold: boolean) => {
    if (doc.y + rowHeight > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const y = doc.y;
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
    values.forEach((v, i) =>
      doc.text(v, left + i * colWidth, y, {
        width: colWidth - 6,
        height: rowHeight,
        ellipsis: true,
        lineBreak: false,
      }),
    );
    doc.y = y + rowHeight;
  };

  doc.font("Helvetica-Bold").fontSize(14).text(title);
  doc.moveDown(0.5);
  drawRow(
    columns.map((c) => c.header),
    true,
  );
  for (const row of rows)
    drawRow(
      columns.map((c) => cellText(c.value(row))),
      false,
    );

  doc.end();
  return done;
}
