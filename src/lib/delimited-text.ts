/** Quoted CSV/TSV, preserving the source line of each non-empty record. */
export function readDelimitedText(text: string, delimiter: "," | "\t", maxRecords: number) {
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;
  let line = 1;
  let startLine = 1;

  function finishCell() {
    cells.push(cell.trim());
    cell = "";
    closedQuote = false;
  }

  function finishRecord() {
    finishCell();
    if (cells.some(Boolean)) records.push({ line: startLine, cells });
    cells = [];
    if (records.length > maxRecords) throw new Error(`最多可导入 ${maxRecords - 1} 条记录`);
  }

  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    const newline = char === "\n" || (char === "\r" && source[index + 1] !== "\n");
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else cell += char;
      if (newline) line++;
    } else if (char === delimiter) finishCell();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index++;
      finishRecord();
      startLine = ++line;
    } else if (char === '"' && !cell.length && !closedQuote) quoted = true;
    else if (char === '"' || (closedQuote && char.trim())) throw new Error("表格引号位置无效");
    else cell += char;
  }
  if (quoted) throw new Error("表格引号未闭合");
  finishRecord();
  return records;
}
