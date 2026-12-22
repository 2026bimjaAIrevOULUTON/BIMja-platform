// Map pictures must name their source wherever they are shown. In the live view that is #mapAttribution, an element over the
// canvas; a picture taken of the view needs the same words drawn into it.
/** The canvas itself without a map in view, else a copy with the source credit along the bottom left. */
export function withCredit(canvas) {
  const el = document.querySelector("#mapAttribution"), text = el && !el.hidden && el.textContent.trim(); if (!text) return canvas;
  const o = document.createElement("canvas"); o.width = canvas.width; o.height = canvas.height; const g = o.getContext("2d"); g.drawImage(canvas, 0, 0);
  const size = Math.max(10, Math.round(o.width / 110)), pad = Math.round(size / 2), lines = [""]; g.font = `${size}px system-ui, sans-serif`;
  for (const word of text.split(/\s+/)) { const longer = `${lines.at(-1)} ${word}`.trim(); if (lines.at(-1) && g.measureText(longer).width > o.width - 4 * pad) lines.push(word); else lines[lines.length - 1] = longer; }
  const step = Math.round(size * 1.35), h = lines.length * step + pad, top = o.height - h;
  g.fillStyle = "#000000a6"; g.fillRect(0, top, Math.max(...lines.map((l) => g.measureText(l).width)) + 2 * pad, h);
  g.fillStyle = "#ffffff"; g.textBaseline = "top"; lines.forEach((l, i) => g.fillText(l, pad, top + pad / 2 + i * step)); return o;
}
