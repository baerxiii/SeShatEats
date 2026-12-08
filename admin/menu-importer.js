(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const csvInput = $("csvInput");
  const status = $("status");
  const errors = $("errors");
  const preview = $("preview");
  const downloadButton = $("downloadButton");
  let validRows = [];

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function currentDefaults() {
    return {
      restaurant: $("restaurant").value,
      sourceUrl: $("sourceUrl").value,
      active: $("defaultActive").checked
    };
  }

  function clearPreview() {
    validRows = [];
    downloadButton.disabled = true;
    preview.innerHTML = "";
    errors.replaceChildren();
    status.textContent = "";
  }

  function showPreview() {
    clearPreview();
    let result;
    try {
      result = window.menuImporter.parseMenuCsv(csvInput.value, currentDefaults());
    } catch (error) {
      status.textContent = error.message;
      return;
    }

    validRows = result.rows;
    result.errors.forEach(message => {
      const item = document.createElement("li");
      item.textContent = message;
      errors.append(item);
    });
    status.textContent = result.errors.length
      ? `${result.rows.length} valid row(s), ${result.errors.length} issue(s). Fix all issues before downloading.`
      : `${result.rows.length} row(s) validated. Review the table before downloading.`;

    if (!result.rows.length) return;
    const columns = ["restaurant", "category", "item_name", "calories", "protein_g", "carbs_g", "fat_g", "serving_size", "source_url", "active"];
    preview.innerHTML = `<table><thead><tr>${columns.map(column => `<th scope="col">${escapeHtml(column)}</th>`).join("")}</tr></thead><tbody>${result.rows.map(row => `<tr>${columns.map(column => `<td>${escapeHtml(row[column])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    downloadButton.disabled = result.errors.length > 0;
  }

  $("csvFile").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      csvInput.value = await file.text();
      clearPreview();
    } catch (error) {
      console.error("Could not read CSV file:", error);
      status.textContent = "Could not read this CSV file.";
    }
  });

  $("pdfFile").addEventListener("change", async event => {
    const file = event.target.files[0];
    const pdfStatus = $("pdfStatus");
    $("pdfText").value = "";
    if (!file) return;
    if (!window.pdfjsLib) {
      pdfStatus.textContent = "PDF reader did not load. Check your connection and try again.";
      return;
    }

    pdfStatus.textContent = "Reading PDF locally…";
    try {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
      const bytes = new Uint8Array(await file.arrayBuffer());
      const document = await window.pdfjsLib.getDocument({ data: bytes }).promise;
      const pages = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const lines = [];
        content.items.forEach(item => {
          if (!item.str || !item.str.trim()) return;
          const y = Math.round(item.transform[5] / 3) * 3;
          let line = lines.find(candidate => Math.abs(candidate.y - y) <= 2);
          if (!line) {
            line = { y, parts: [] };
            lines.push(line);
          }
          line.parts.push({ x: item.transform[4], text: item.str });
        });
        const pageText = lines
          .sort((a, b) => b.y - a.y)
          .map(line => line.parts.sort((a, b) => a.x - b.x).map(part => part.text).join(" ").trim())
          .filter(Boolean)
          .join("\n");
        pages.push(`--- Page ${pageNumber} ---\n${pageText}`);
      }
      $("pdfText").value = pages.join("\n\n");
      pdfStatus.textContent = `${document.numPages} page(s) extracted. Copy the relevant item/nutrition values into the CSV editor, then preview.`;
    } catch (error) {
      console.error("Could not extract PDF text:", error);
      pdfStatus.textContent = "Could not read this PDF. Try a text-based PDF or prepare a CSV instead.";
    }
  });

  $("previewButton").addEventListener("click", showPreview);
  csvInput.addEventListener("input", clearPreview);
  $("restaurant").addEventListener("input", clearPreview);
  $("sourceUrl").addEventListener("input", clearPreview);
  $("defaultActive").addEventListener("change", clearPreview);

  downloadButton.addEventListener("click", () => {
    if (!validRows.length) return;
    const blob = new Blob([window.menuImporter.toCsv(validRows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "restaurant-foods-import.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();
