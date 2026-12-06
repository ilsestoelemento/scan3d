export const $ = s => document.querySelector(s);

let toastT;
export function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
}

/** Numero in formato italiano (virgola). */
export const it = (x, d = 1) => Number(x).toFixed(d).replace('.', ',');
/** Numero per testo tecnico (punto, senza zeri inutili). */
export const nr = (x, d = 2) => String(+Number(x).toFixed(d));

/** Salva un file: con "Condividi" di Android se richiesto e disponibile, altrimenti download. */
export async function saveFile(name, mime, data, share) {
  const file = new File([data], name, { type: mime });
  if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Salvato: ' + name);
}

export async function copyText(text, share) {
  if (share && navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); toast('Copiato negli appunti: incollalo a Claude'); }
  catch { await saveFile('misure-per-claude.txt', 'text/plain', text, false); }
}

export const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
